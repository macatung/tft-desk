import {
  cleanRiotIdentifier,
  fetchChallengerEntries,
  fetchTftMatchDetail,
  fetchTftMatchIdsByPuuid,
  normalizeRegion,
  type RiotRawParticipant,
} from './riotApi';
import type { MetaTier, OwnedMetaComp, OwnedMetaItem } from './types';

interface CDragonItem {
  apiName?: string;
  name?: string;
  en_name?: string;
  composition?: string[];
}

interface CDragonPayload {
  items?: CDragonItem[];
}

function assignTier(avgPlace: number): MetaTier {
  if (avgPlace <= 4.18) return 'S';
  if (avgPlace <= 4.35) return 'A';
  if (avgPlace <= 4.52) return 'B';
  if (avgPlace <= 4.72) return 'C';
  return 'D';
}

export async function loadItemNameLookupFromD1(db: D1Database): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const { results } = await db
    .prepare('SELECT api_name, name_vi FROM meta_items')
    .all<{ api_name: string; name_vi: string }>();
  for (const row of results ?? []) {
    map.set(row.api_name, row.name_vi);
  }
  return map;
}

export async function getOwnedMetaFromD1(db: D1Database): Promise<{
  comps: OwnedMetaComp[];
  items: OwnedMetaItem[];
  lastSync: { source: string; createdAt: number; matchesIngested: number } | null;
}> {
  const [compRows, itemRows, syncRow] = await Promise.all([
    db
      .prepare('SELECT * FROM meta_comps ORDER BY avg_place ASC LIMIT 40')
      .all<Record<string, unknown>>(),
    db
      .prepare('SELECT * FROM meta_items ORDER BY avg_place ASC LIMIT 120')
      .all<Record<string, unknown>>(),
    db
      .prepare('SELECT source, created_at, matches_ingested FROM sync_runs ORDER BY created_at DESC LIMIT 1')
      .first<{ source: string; created_at: number; matches_ingested: number }>(),
  ]);

  const comps: OwnedMetaComp[] = (compRows.results ?? []).map((r) => ({
    id: String(r.id),
    tftSet: String(r.tft_set),
    patch: String(r.patch),
    nameVi: String(r.name_vi),
    tier: String(r.tier) as MetaTier,
    playstyle: String(r.playstyle),
    avgPlace: Number(r.avg_place),
    top4Rate: Number(r.top4_rate),
    winRate: Number(r.win_rate),
    gamesCount: Number(r.games_count),
    units: JSON.parse(String(r.units_json || '[]')),
    traits: JSON.parse(String(r.traits_json || '[]')),
    bisBuilds: JSON.parse(String(r.bis_builds_json || '[]')),
    positioning: JSON.parse(String(r.positioning_json || '[]')),
    levelTimings: JSON.parse(String(r.level_timings_json || '[]')),
    earlyBoards: JSON.parse(String(r.early_boards_json || '[]')),
    source: r.source === 'riot_api' ? 'riot_api' : 'seed',
    updatedAt: Number(r.updated_at),
  }));

  const items: OwnedMetaItem[] = (itemRows.results ?? []).map((r) => ({
    apiName: String(r.api_name),
    nameVi: String(r.name_vi),
    nameEn: String(r.name_en),
    tier: String(r.tier) as MetaTier,
    avgPlace: Number(r.avg_place),
    top4Rate: Number(r.top4_rate),
    winRate: Number(r.win_rate),
    gamesCount: Number(r.games_count),
    isEmblem: Number(r.is_emblem) === 1,
    isCraftable: Number(r.is_craftable) === 1,
    recipe: JSON.parse(String(r.recipe_json || '[]')),
    updatedAt: Number(r.updated_at),
  }));

  return {
    comps,
    items,
    lastSync: syncRow
      ? {
          source: syncRow.source,
          createdAt: syncRow.created_at,
          matchesIngested: syncRow.matches_ingested,
        }
      : null,
  };
}

async function fetchCommunityDragonItemDict(): Promise<
  Map<string, { nameVi: string; recipe: string[] }>
> {
  const dict = new Map<string, { nameVi: string; recipe: string[] }>();
  try {
    const res = await fetch('https://raw.communitydragon.org/latest/cdragon/tft/vi_vn.json');
    if (!res.ok) return dict;
    const payload = (await res.json()) as CDragonPayload;
    const rawNames = new Map<string, string>();
    for (const it of payload.items ?? []) {
      if (it.apiName && it.name) {
        rawNames.set(it.apiName, it.name);
      }
    }
    for (const it of payload.items ?? []) {
      if (!it.apiName || !it.name) continue;
      const recipe = (it.composition ?? []).map(
        (c) => rawNames.get(c) || cleanRiotIdentifier(c)
      );
      dict.set(it.apiName, { nameVi: it.name, recipe });
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'communitydragon fetch failed',
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }
  return dict;
}

/**
 * Self-owned Riot API + CommunityDragon pipeline (100% Riot Policy Compliant):
 * 1. Pulls recent Ranked TFT Challenger matches via official Riot API.
 * 2. Stores normalized participant summaries in D1 `riot_matches_raw` (no Augment winrates).
 * 3. Recomputes our own Tier List (`meta_comps`) and Item stats (`meta_items`) in D1.
 */
export async function runRiotMetaSync(env: Env): Promise<{
  ok: boolean;
  matchesIngested: number;
  compsComputed: number;
  message: string;
}> {
  const runId = crypto.randomUUID();
  const now = Date.now();
  const riotKey = (env.RIOT_API_KEY || '').trim();
  const region = normalizeRegion(env.RIOT_DEFAULT_REGION);

  if (!riotKey) {
    const message =
      'Chưa cấu hình RIOT_API_KEY. Đang sử dụng dữ liệu khởi tạo mẫu trong D1 — hãy chạy `wrangler secret put RIOT_API_KEY` để tự thu thập trận Thách Đấu từ Riot API.';
    await env.DB.prepare(
      'INSERT INTO sync_runs (id, source, matches_ingested, comps_computed, status, message, created_at) VALUES (?, ?, 0, 0, ?, ?, ?)'
    )
      .bind(runId, 'skipped_no_key', 'skipped', message, now)
      .run();
    return { ok: false, matchesIngested: 0, compsComputed: 0, message };
  }

  try {
    const cdragonDict = await fetchCommunityDragonItemDict();
    const challengers = await fetchChallengerEntries(region, riotKey);
    const puuids = challengers
      .map((e) => e.puuid)
      .filter((p): p is string => Boolean(p))
      .slice(0, 10);

    // Collect deduplicated match IDs while respecting Riot dev/production rate limits
    const candidateMatchIds = new Set<string>();
    for (const puuid of puuids) {
      if (candidateMatchIds.size >= 40) break;
      const ids = await fetchTftMatchIdsByPuuid(puuid, region, 6, riotKey).catch(() => []);
      for (const id of ids) candidateMatchIds.add(id);
    }

    let matchesIngested = 0;
    for (const matchId of candidateMatchIds) {
      if (matchesIngested >= 24) break;
      const exists = await env.DB.prepare(
        'SELECT 1 as ok FROM riot_matches_raw WHERE match_id = ?'
      )
        .bind(matchId)
        .first<{ ok: number }>();
      if (exists) continue;

      const match = await fetchTftMatchDetail(matchId, region, riotKey).catch(() => null);
      if (!match || match.info.queue_id !== 1100) continue;

      // Strip augment stats strictly per Riot Games TFT Policy
      const sanitizedParticipants = match.info.participants.map((p) => ({
        placement: p.placement,
        level: p.level,
        gold_left: p.gold_left,
        traits: (p.traits ?? []).filter((t) => t.tier_current > 0),
        units: (p.units ?? []).map((u) => ({
          character_id: u.character_id,
          tier: u.tier,
          rarity: u.rarity,
          itemNames: u.itemNames ?? [],
        })),
      }));

      await env.DB.prepare(
        'INSERT OR IGNORE INTO riot_matches_raw (match_id, region, tft_set, game_datetime, queue_id, participants_json, ingested_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
        .bind(
          match.metadata.match_id,
          region,
          match.info.tft_set_core_name || `TFTSet${match.info.tft_set_number ?? 19}`,
          match.info.game_datetime,
          match.info.queue_id,
          JSON.stringify(sanitizedParticipants),
          now
        )
        .run();

      matchesIngested++;
    }

    // Recompute our own Meta Comps & Items from recent stored matches in D1
    const sevenDaysAgo = now - 7 * 24 * 3600 * 1000;
    const recentRows = await env.DB.prepare(
      'SELECT tft_set, participants_json FROM riot_matches_raw WHERE game_datetime >= ? ORDER BY game_datetime DESC LIMIT 500'
    )
      .bind(sevenDaysAgo)
      .all<{ tft_set: string; participants_json: string }>();

    interface ClusterBucket {
      key: string;
      primaryTrait: string;
      primaryCarry: string;
      placements: number[];
      levels: number[];
      unitFreq: Map<string, { count: number; cost: number; star3: number }>;
      traitFreq: Map<string, { count: number; maxLvl: number }>;
      buildFreq: Map<string, { unit: string; items: string[]; placements: number[] }>;
    }

    const clusters = new Map<string, ClusterBucket>();
    const itemBuckets = new Map<string, { placements: number[] }>();
    const unitBuckets = new Map<
      string,
      {
        apiName: string;
        nameVi: string;
        cost: number;
        placements: number[];
        itemFreq: Map<string, number>;
      }
    >();
    let totalParticipants = 0;
    let latestSet = 'TFTSet19';

    for (const row of recentRows.results ?? []) {
      latestSet = row.tft_set || latestSet;
      const participants = JSON.parse(row.participants_json || '[]') as RiotRawParticipant[];

      for (const p of participants) {
        totalParticipants++;
        const activeTraits = (p.traits ?? [])
          .filter((t) => t.tier_current > 0)
          .sort((a, b) => b.style - a.style || b.num_units - a.num_units);
        const units = p.units ?? [];
        if (activeTraits.length === 0 || units.length < 4) continue;

        const carryUnit = [...units].sort(
          (a, b) =>
            (b.itemNames?.length ?? 0) - (a.itemNames?.length ?? 0) ||
            b.rarity - a.rarity ||
            b.tier - a.tier
        )[0];

        const primaryTrait = cleanRiotIdentifier(activeTraits[0].name);
        const primaryCarry = carryUnit ? cleanRiotIdentifier(carryUnit.character_id) : 'Flex';
        const clusterKey = `${primaryTrait}::${primaryCarry}`;

        let bucket = clusters.get(clusterKey);
        if (!bucket) {
          bucket = {
            key: clusterKey,
            primaryTrait,
            primaryCarry,
            placements: [],
            levels: [],
            unitFreq: new Map(),
            traitFreq: new Map(),
            buildFreq: new Map(),
          };
          clusters.set(clusterKey, bucket);
        }

        bucket.placements.push(p.placement);
        bucket.levels.push(p.level);

        for (const tr of activeTraits.slice(0, 4)) {
          const tName = cleanRiotIdentifier(tr.name);
          const prev = bucket.traitFreq.get(tName) ?? { count: 0, maxLvl: 0 };
          prev.count++;
          prev.maxLvl = Math.max(prev.maxLvl, tr.num_units);
          bucket.traitFreq.set(tName, prev);
        }

        for (const u of units) {
          const uName = cleanRiotIdentifier(u.character_id);
          const uPrev = bucket.unitFreq.get(uName) ?? {
            count: 0,
            cost: Math.min(5, Math.max(1, u.rarity + 1)),
            star3: 0,
          };
          uPrev.count++;
          if (u.tier >= 3) uPrev.star3++;
          bucket.unitFreq.set(uName, uPrev);

          const rawItems = u.itemNames ?? [];
          const ub = unitBuckets.get(u.character_id) ?? {
            apiName: u.character_id,
            nameVi: uName,
            cost: Math.min(5, Math.max(1, u.rarity + 1)),
            placements: [],
            itemFreq: new Map<string, number>(),
          };
          ub.placements.push(p.placement);
          for (const itApi of rawItems) {
            const locName = cdragonDict.get(itApi)?.nameVi || cleanRiotIdentifier(itApi);
            ub.itemFreq.set(locName, (ub.itemFreq.get(locName) ?? 0) + 1);
            const ib = itemBuckets.get(itApi) ?? { placements: [] };
            ib.placements.push(p.placement);
            itemBuckets.set(itApi, ib);
          }
          unitBuckets.set(u.character_id, ub);

          if (rawItems.length >= 2) {
            const localizedItems = rawItems
              .slice(0, 3)
              .map((api) => cdragonDict.get(api)?.nameVi || cleanRiotIdentifier(api))
              .sort();
            const bKey = `${uName}|${localizedItems.join('+')}`;
            const bPrev = bucket.buildFreq.get(bKey) ?? {
              unit: uName,
              items: localizedItems,
              placements: [],
            };
            bPrev.placements.push(p.placement);
            bucket.buildFreq.set(bKey, bPrev);
          }
        }
      }
    }

    // Write computed Meta Comps (only replace seed once we have enough real Riot matches)
    const qualifiedBuckets = [...clusters.values()]
      .filter((b) => b.placements.length >= 4)
      .sort((a, b) => b.placements.length - a.placements.length)
      .slice(0, 24);

    let compsComputed = 0;
    if (qualifiedBuckets.length >= 3) {
      await env.DB.prepare("DELETE FROM meta_comps WHERE source = 'riot_api'").run();

      for (const b of qualifiedBuckets) {
        const n = b.placements.length;
        const avgPlace = Number(
          (b.placements.reduce((acc, v) => acc + v, 0) / n).toFixed(2)
        );
        const top4Rate = Number(
          ((b.placements.filter((v) => v <= 4).length / n) * 100).toFixed(1)
        );
        const winRate = Number(
          ((b.placements.filter((v) => v === 1).length / n) * 100).toFixed(1)
        );
        const avgLvl = b.levels.reduce((acc, v) => acc + v, 0) / n;
        const playstyle = avgLvl >= 8.4 ? 'Fast 9' : avgLvl >= 7.7 ? 'Fast 8' : 'Reroll';

        const topUnits = [...b.unitFreq.entries()]
          .sort((x, y) => y[1].count - x[1].count)
          .slice(0, 8)
          .map(([name, info]) => ({
            apiName: name,
            name,
            cost: info.cost,
            starPriority: info.star3 / Math.max(1, info.count) >= 0.35,
          }));

        const topTraits = [...b.traitFreq.entries()]
          .sort((x, y) => y[1].count - x[1].count)
          .slice(0, 4)
          .map(([name, info]) => ({ name, level: info.maxLvl }));

        const bisBuilds = [...b.buildFreq.values()]
          .filter((bf) => bf.placements.length >= 2)
          .sort((x, y) => y.placements.length - x.placements.length)
          .slice(0, 3)
          .map((bf) => {
            const bAvg = Number(
              (bf.placements.reduce((s, v) => s + v, 0) / bf.placements.length).toFixed(2)
            );
            return {
              unitName: bf.unit,
              items: bf.items,
              avg: bAvg,
              placeChange: Number((bAvg - avgPlace).toFixed(2)),
            };
          });

        // Default clean frontline/backline template based on unit cost/role
        const positioning = topUnits.map((u, idx) => ({
          unitName: u.name,
          cost: u.cost,
          row: idx < 4 ? 0 : 3,
          col: idx < 4 ? Math.min(6, idx + 2) : idx === 4 ? 6 : Math.min(5, idx - 5),
        }));

        const compId = `riot-${b.key.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        await env.DB.prepare(
          `INSERT OR REPLACE INTO meta_comps (
            id, tft_set, patch, name_vi, tier, playstyle, avg_place, top4_rate, win_rate, games_count,
            units_json, traits_json, bis_builds_json, positioning_json, level_timings_json, early_boards_json, source, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'riot_api', ?)`
        )
          .bind(
            compId,
            latestSet,
            'Live Riot API',
            `${b.primaryTrait} ${b.primaryCarry}`,
            assignTier(avgPlace),
            playstyle,
            avgPlace,
            top4Rate,
            winRate,
            n,
            JSON.stringify(topUnits),
            JSON.stringify(topTraits),
            JSON.stringify(bisBuilds),
            JSON.stringify(positioning),
            JSON.stringify([
              { level: 5, stageRound: '2-5' },
              { level: 6, stageRound: '3-2' },
              { level: 7, stageRound: '3-6' },
              { level: 8, stageRound: '4-2' },
            ]),
            JSON.stringify([]),
            now
          )
          .run();

        compsComputed++;
      }
    }

    // Update item stats from real Riot matches
    for (const [apiName, ib] of itemBuckets.entries()) {
      if (ib.placements.length < 5) continue;
      const n = ib.placements.length;
      const avgPlace = Number((ib.placements.reduce((s, v) => s + v, 0) / n).toFixed(2));
      const top4Rate = Number(((ib.placements.filter((v) => v <= 4).length / n) * 100).toFixed(1));
      const winRate = Number(((ib.placements.filter((v) => v === 1).length / n) * 100).toFixed(1));
      const dictInfo = cdragonDict.get(apiName);
      const nameVi = dictInfo?.nameVi || cleanRiotIdentifier(apiName);
      const recipe = dictInfo?.recipe ?? [];
      const isEmblem = apiName.toLowerCase().includes('emblem') ? 1 : 0;
      const isCraftable = recipe.length === 2 ? 1 : 0;

      await env.DB.prepare(
        `INSERT OR REPLACE INTO meta_items (
          api_name, name_vi, name_en, tier, avg_place, top4_rate, win_rate, games_count, is_emblem, is_craftable, recipe_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          apiName,
          nameVi,
          cleanRiotIdentifier(apiName),
          assignTier(avgPlace),
          avgPlace,
          top4Rate,
          winRate,
          n,
          isEmblem,
          isCraftable,
          JSON.stringify(recipe),
          now
        )
        .run();
    }

    // Update unit stats from real Riot matches
    const denom = Math.max(1, totalParticipants);
    for (const ub of unitBuckets.values()) {
      if (ub.placements.length < 4) continue;
      const n = ub.placements.length;
      const avgPlace = Number((ub.placements.reduce((s, v) => s + v, 0) / n).toFixed(2));
      const top4Rate = Number(((ub.placements.filter((v) => v <= 4).length / n) * 100).toFixed(1));
      const winRate = Number(((ub.placements.filter((v) => v === 1).length / n) * 100).toFixed(1));
      const pickRate = Number(((n / denom) * 100).toFixed(1));
      const topItems = [...ub.itemFreq.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([itName]) => itName);

      await env.DB.prepare(
        `INSERT OR REPLACE INTO meta_units (
          api_name, name_vi, cost, traits_json, avg_place, top4_rate, win_rate, pick_rate, games_count, top_items_json, updated_at
        ) VALUES (?, ?, ?, COALESCE((SELECT traits_json FROM meta_units WHERE api_name = ?), '[]'), ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          ub.apiName,
          ub.nameVi,
          ub.cost,
          ub.apiName,
          avgPlace,
          top4Rate,
          winRate,
          pickRate,
          n,
          JSON.stringify(topItems),
          now
        )
        .run();
    }

    const message = `Đã thu thập ${matchesIngested} trận Thách Đấu mới (${region.toUpperCase()}) và tổng hợp ${compsComputed} đội hình Meta từ Riot API.`;
    await env.DB.prepare(
      'INSERT INTO sync_runs (id, source, matches_ingested, comps_computed, status, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
      .bind(runId, `riot_api:${region}`, matchesIngested, compsComputed, 'ok', message, now)
      .run();

    console.log(JSON.stringify({ message: 'riot_meta_sync_ok', matchesIngested, compsComputed, region }));
    return { ok: true, matchesIngested, compsComputed, message };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ message: 'riot_meta_sync_error', error: errMsg }));
    await env.DB.prepare(
      'INSERT INTO sync_runs (id, source, matches_ingested, comps_computed, status, message, created_at) VALUES (?, ?, 0, 0, ?, ?, ?)'
    )
      .bind(runId, `riot_api:${region}`, 'error', errMsg, now)
      .run();
    return { ok: false, matchesIngested: 0, compsComputed: 0, message: errMsg };
  }
}
