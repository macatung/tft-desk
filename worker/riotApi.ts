import { computeClimbBenchmark } from './climbAnalytics';
import type {
  OwnedMetaItem,
  PlayerAnalysisPayload,
  PlayerMatchRecord,
  PlayerRankSummary,
  PlayerStatsSummary,
  RiotPlatformRegion,
  TargetClimbRank,
} from './types';

interface RegionRouting {
  platformHost: string;
  accountRegionalHost: string;
  matchRegionalHost: string;
}

const REGION_MAP: Record<RiotPlatformRegion, RegionRouting> = {
  vn2: {
    platformHost: 'vn2.api.riotgames.com',
    accountRegionalHost: 'asia.api.riotgames.com',
    matchRegionalHost: 'sea.api.riotgames.com',
  },
  sg2: {
    platformHost: 'sg2.api.riotgames.com',
    accountRegionalHost: 'asia.api.riotgames.com',
    matchRegionalHost: 'sea.api.riotgames.com',
  },
  tw2: {
    platformHost: 'tw2.api.riotgames.com',
    accountRegionalHost: 'asia.api.riotgames.com',
    matchRegionalHost: 'sea.api.riotgames.com',
  },
  kr: {
    platformHost: 'kr.api.riotgames.com',
    accountRegionalHost: 'asia.api.riotgames.com',
    matchRegionalHost: 'asia.api.riotgames.com',
  },
  jp1: {
    platformHost: 'jp1.api.riotgames.com',
    accountRegionalHost: 'asia.api.riotgames.com',
    matchRegionalHost: 'asia.api.riotgames.com',
  },
  na1: {
    platformHost: 'na1.api.riotgames.com',
    accountRegionalHost: 'americas.api.riotgames.com',
    matchRegionalHost: 'americas.api.riotgames.com',
  },
  euw1: {
    platformHost: 'euw1.api.riotgames.com',
    accountRegionalHost: 'europe.api.riotgames.com',
    matchRegionalHost: 'europe.api.riotgames.com',
  },
};

export function normalizeRegion(input: string | undefined | null): RiotPlatformRegion {
  const lower = (input || 'vn2').toLowerCase() as RiotPlatformRegion;
  return lower in REGION_MAP ? lower : 'vn2';
}

export function getRegionRouting(region: RiotPlatformRegion): RegionRouting {
  return REGION_MAP[region] ?? REGION_MAP.vn2;
}

async function riotFetchJson<T>(url: string, apiKey: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'X-Riot-Token': apiKey,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 403) {
      throw new Error('Riot API Key đã hết hạn hoặc không hợp lệ (HTTP 401/403).');
    }
    if (res.status === 404) {
      throw new Error('Không tìm thấy người chơi với Riot ID và máy chủ đã chọn (HTTP 404).');
    }
    if (res.status === 429) {
      throw new Error('Riot API đang giới hạn tần suất (HTTP 429). Vui lòng thử lại sau vài giây.');
    }
    throw new Error(`Riot API lỗi HTTP ${res.status}: ${body.slice(0, 160)}`);
  }

  return (await res.json()) as T;
}

export interface RiotAccountResponse {
  puuid: string;
  gameName: string;
  tagLine: string;
}

export interface RiotLeagueEntry {
  queueType: string;
  tier: string;
  rank: string;
  leaguePoints: number;
  wins: number;
  losses: number;
}

export interface RiotRawParticipant {
  puuid: string;
  placement: number;
  level: number;
  gold_left: number;
  last_round: number;
  players_eliminated: number;
  total_damage_to_players: number;
  traits?: Array<{ name: string; num_units: number; style: number; tier_current: number }>;
  units?: Array<{
    character_id: string;
    tier: number;
    rarity: number;
    itemNames?: string[];
  }>;
}

export interface RiotRawMatch {
  metadata: {
    match_id: string;
    participants: string[];
  };
  info: {
    game_datetime: number;
    queue_id: number;
    tft_set_number?: number;
    tft_set_core_name?: string;
    participants: RiotRawParticipant[];
  };
}

export function cleanRiotIdentifier(raw: string): string {
  return raw
    .replace(/^TFT\d*_?(?:Item_|Trait_|Augment_)?/i, '')
    .replace(/^DA_(?:19_|18_|Component_)?/i, '')
    .replace(/19$/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .trim();
}

export async function fetchRiotAccountById(
  gameName: string,
  tagLine: string,
  region: RiotPlatformRegion,
  apiKey: string
): Promise<RiotAccountResponse> {
  const { accountRegionalHost } = getRegionRouting(region);
  const url = `https://${accountRegionalHost}/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(
    gameName
  )}/${encodeURIComponent(tagLine)}`;
  return riotFetchJson<RiotAccountResponse>(url, apiKey);
}

export async function fetchTftRankByPuuid(
  puuid: string,
  region: RiotPlatformRegion,
  apiKey: string
): Promise<RiotLeagueEntry | null> {
  const { platformHost } = getRegionRouting(region);
  const url = `https://${platformHost}/tft/league/v1/by-puuid/${encodeURIComponent(puuid)}`;
  try {
    const entries = await riotFetchJson<RiotLeagueEntry[]>(url, apiKey);
    return entries.find((e) => e.queueType === 'RANKED_TFT') ?? entries[0] ?? null;
  } catch {
    return null;
  }
}

export async function fetchTftMatchIdsByPuuid(
  puuid: string,
  region: RiotPlatformRegion,
  count: number,
  apiKey: string
): Promise<string[]> {
  const { matchRegionalHost } = getRegionRouting(region);
  const clamped = Math.max(1, Math.min(20, count));
  const url = `https://${matchRegionalHost}/tft/match/v1/matches/by-puuid/${encodeURIComponent(
    puuid
  )}/ids?count=${clamped}`;
  return riotFetchJson<string[]>(url, apiKey);
}

export async function fetchTftMatchDetail(
  matchId: string,
  region: RiotPlatformRegion,
  apiKey: string
): Promise<RiotRawMatch> {
  const { matchRegionalHost } = getRegionRouting(region);
  const url = `https://${matchRegionalHost}/tft/match/v1/matches/${encodeURIComponent(matchId)}`;
  return riotFetchJson<RiotRawMatch>(url, apiKey);
}

export async function fetchChallengerEntries(
  region: RiotPlatformRegion,
  apiKey: string
): Promise<Array<{ puuid?: string; summonerId?: string; leaguePoints: number }>> {
  const { platformHost } = getRegionRouting(region);
  const url = `https://${platformHost}/tft/league/v1/challenger?queue=RANKED_TFT`;
  const data = await riotFetchJson<{
    entries?: Array<{ puuid?: string; summonerId?: string; leaguePoints: number }>;
  }>(url, apiKey);
  return (data.entries ?? []).sort((a, b) => b.leaguePoints - a.leaguePoints);
}

export function computePlayerStatsSummary(matches: PlayerMatchRecord[]): PlayerStatsSummary {
  const count = matches.length;
  if (count === 0) {
    return {
      matchesAnalyzed: 0,
      avgPlacement: 0,
      top4Rate: 0,
      winRate: 0,
      avgLevel: 0,
      avgGoldLeft: 0,
      bot4Count: 0,
      bot2Count: 0,
      highGoldBot4Count: 0,
      uniquePrimaryTraits: 0,
      avgItemsCompleted: 0,
      favoriteTraits: [],
      favoriteItems: [],
    };
  }

  let placeSum = 0;
  let top4 = 0;
  let wins = 0;
  let levelSum = 0;
  let goldSum = 0;
  let bot4Count = 0;
  let bot2Count = 0;
  let highGoldBot4Count = 0;
  let totalCompletedItems = 0;

  const primaryTraitsSeen = new Set<string>();
  const traitAgg = new Map<string, { count: number; placeSum: number }>();
  const itemAgg = new Map<string, { count: number; placeSum: number }>();

  for (const m of matches) {
    placeSum += m.placement;
    if (m.placement <= 4) top4++;
    if (m.placement === 1) wins++;
    if (m.placement >= 7) bot2Count++;
    if (m.placement >= 5) {
      bot4Count++;
      if (m.goldLeft >= 20) highGoldBot4Count++;
    }
    levelSum += m.level;
    goldSum += m.goldLeft;

    if (m.traits[0]?.name) {
      primaryTraitsSeen.add(m.traits[0].name);
    }

    for (const tr of m.traits) {
      if (tr.style <= 0) continue;
      const prev = traitAgg.get(tr.name) ?? { count: 0, placeSum: 0 };
      prev.count++;
      prev.placeSum += m.placement;
      traitAgg.set(tr.name, prev);
    }

    const seenItemsInMatch = new Set<string>();
    for (const u of m.units) {
      totalCompletedItems += u.items.length;
      for (const it of u.items) {
        if (seenItemsInMatch.has(it)) continue;
        seenItemsInMatch.add(it);
        const prev = itemAgg.get(it) ?? { count: 0, placeSum: 0 };
        prev.count++;
        prev.placeSum += m.placement;
        itemAgg.set(it, prev);
      }
    }
  }

  const favoriteTraits = [...traitAgg.entries()]
    .map(([name, v]) => ({
      name,
      count: v.count,
      avgPlace: Number((v.placeSum / v.count).toFixed(2)),
    }))
    .sort((a, b) => b.count - a.count || a.avgPlace - b.avgPlace)
    .slice(0, 6);

  const favoriteItems = [...itemAgg.entries()]
    .map(([name, v]) => ({
      name,
      count: v.count,
      avgPlace: Number((v.placeSum / v.count).toFixed(2)),
    }))
    .sort((a, b) => b.count - a.count || a.avgPlace - b.avgPlace)
    .slice(0, 8);

  return {
    matchesAnalyzed: count,
    avgPlacement: Number((placeSum / count).toFixed(2)),
    top4Rate: Number(((top4 / count) * 100).toFixed(1)),
    winRate: Number(((wins / count) * 100).toFixed(1)),
    avgLevel: Number((levelSum / count).toFixed(1)),
    avgGoldLeft: Number((goldSum / count).toFixed(1)),
    bot4Count,
    bot2Count,
    highGoldBot4Count,
    uniquePrimaryTraits: primaryTraitsSeen.size,
    avgItemsCompleted: Number((totalCompletedItems / count).toFixed(1)),
    favoriteTraits,
    favoriteItems,
  };
}

export async function fetchPlayerAnalysisFromRiot(
  gameName: string,
  tagLine: string,
  region: RiotPlatformRegion,
  matchCount: number,
  apiKey: string,
  itemNameLookup: Map<string, string>,
  metaItems: OwnedMetaItem[] = [],
  targetRank: TargetClimbRank = 'MASTER'
): Promise<PlayerAnalysisPayload> {
  const account = await fetchRiotAccountById(gameName, tagLine, region, apiKey);
  const [rankEntry, matchIds] = await Promise.all([
    fetchTftRankByPuuid(account.puuid, region, apiKey),
    fetchTftMatchIdsByPuuid(account.puuid, region, matchCount, apiKey),
  ]);

  const rawMatches = await Promise.all(
    matchIds.slice(0, matchCount).map((id) =>
      fetchTftMatchDetail(id, region, apiKey).catch(() => null)
    )
  );

  const matches: PlayerMatchRecord[] = [];
  for (const rm of rawMatches) {
    if (!rm) continue;
    const p = rm.info.participants.find((part) => part.puuid === account.puuid);
    if (!p) continue;

    matches.push({
      matchId: rm.metadata.match_id,
      playedAt: rm.info.game_datetime,
      placement: p.placement,
      level: p.level,
      goldLeft: p.gold_left,
      lastRound: p.last_round,
      playersEliminated: p.players_eliminated,
      totalDamageToPlayers: p.total_damage_to_players,
      traits: (p.traits ?? [])
        .filter((t) => t.tier_current > 0)
        .sort((a, b) => b.style - a.style || b.num_units - a.num_units)
        .map((t) => ({
          name: cleanRiotIdentifier(t.name),
          numUnits: t.num_units,
          style: t.style,
        })),
      units: (p.units ?? [])
        .sort((a, b) => b.rarity - a.rarity || b.tier - a.tier)
        .map((u) => ({
          name: cleanRiotIdentifier(u.character_id),
          tier: u.tier,
          rarity: u.rarity,
          items: (u.itemNames ?? []).map(
            (it) => itemNameLookup.get(it) || cleanRiotIdentifier(it)
          ),
        })),
    });
  }

  const profile: PlayerRankSummary = {
    riotId: `${account.gameName}#${account.tagLine}`,
    region,
    tier: rankEntry?.tier ?? 'UNRANKED',
    rank: rankEntry?.rank ?? '',
    leaguePoints: rankEntry?.leaguePoints ?? 0,
    wins: rankEntry?.wins ?? 0,
    losses: rankEntry?.losses ?? 0,
  };

  const summary = computePlayerStatsSummary(matches);
  const benchmark = computeClimbBenchmark(summary, matches, metaItems, targetRank);

  return {
    isDemoData: false,
    profile,
    summary,
    benchmark,
    matches,
    cachedAt: Date.now(),
  };
}

export function buildDemoPlayerAnalysis(
  riotIdInput: string,
  region: RiotPlatformRegion,
  metaItems: OwnedMetaItem[] = [],
  targetRank: TargetClimbRank = 'MASTER'
): PlayerAnalysisPayload {
  const cleanId = riotIdInput.includes('#') ? riotIdInput : 'TacticianVN#VN2';
  const now = Date.now();
  const hour = 3600 * 1000;

  const matches: PlayerMatchRecord[] = [
    {
      matchId: 'VN2_DEMO_101',
      playedAt: now - 1 * hour,
      placement: 1,
      level: 9,
      goldLeft: 6,
      lastRound: 38,
      playersEliminated: 3,
      totalDamageToPlayers: 164,
      traits: [
        { name: 'Cổ Điển', numUnits: 4, style: 3 },
        { name: 'Vệ Sĩ', numUnits: 2, style: 2 },
        { name: 'Jazz', numUnits: 2, style: 2 },
      ],
      units: [
        { name: 'Jhin', tier: 2, rarity: 4, items: ['Vô Cực Kiếm', 'Cung Xanh', 'Kiếm Tử Thần'] },
        { name: 'Thresh', tier: 2, rarity: 4, items: ['Thú Tượng Thạch Giáp', 'Vương Miện Hoàng Gia', 'Giáp Tâm Linh'] },
        { name: 'Lucian', tier: 2, rarity: 5, items: ['Ngọn Giáo Shojin'] },
        { name: 'Mel', tier: 2, rarity: 5, items: [] },
        { name: 'Galio', tier: 2, rarity: 4, items: [] },
      ],
    },
    {
      matchId: 'VN2_DEMO_102',
      playedAt: now - 3 * hour,
      placement: 7,
      level: 7,
      goldLeft: 38,
      lastRound: 29,
      playersEliminated: 0,
      totalDamageToPlayers: 62,
      traits: [
        { name: 'K/DA', numUnits: 5, style: 2 },
        { name: 'Pháp Sư', numUnits: 2, style: 1 },
      ],
      units: [
        { name: 'Ahri', tier: 1, rarity: 4, items: ['Bùa Xanh', 'Mũ Phù Thủy Rabadon'] },
        { name: 'Leona', tier: 1, rarity: 4, items: ['Giáp Máu Warmog'] },
        { name: 'Neeko', tier: 2, rarity: 3, items: [] },
        { name: 'Seraphine', tier: 2, rarity: 2, items: [] },
      ],
    },
    {
      matchId: 'VN2_DEMO_103',
      playedAt: now - 5 * hour,
      placement: 2,
      level: 8,
      goldLeft: 4,
      lastRound: 36,
      playersEliminated: 2,
      totalDamageToPlayers: 141,
      traits: [
        { name: 'Dũng Sĩ', numUnits: 4, style: 3 },
        { name: 'Beach Pop', numUnits: 3, style: 2 },
        { name: 'Tốc Kích', numUnits: 2, style: 2 },
      ],
      units: [
        { name: 'Ashe', tier: 3, rarity: 2, items: ['Cuồng Đao Guinsoo', 'Vô Cực Kiếm', 'Cung Xanh'] },
        { name: 'Annie', tier: 3, rarity: 2, items: ['Thú Tượng Thạch Giáp', 'Vương Miện Hoàng Gia', 'Giáp Tâm Linh'] },
        { name: 'Zac', tier: 2, rarity: 4, items: ['Áo Choàng Lửa'] },
        { name: 'Yorick', tier: 2, rarity: 4, items: [] },
      ],
    },
    {
      matchId: 'VN2_DEMO_104',
      playedAt: now - 8 * hour,
      placement: 6,
      level: 8,
      goldLeft: 31,
      lastRound: 31,
      playersEliminated: 1,
      totalDamageToPlayers: 79,
      traits: [
        { name: 'Pentakill', numUnits: 5, style: 2 },
        { name: 'Đồ Tể', numUnits: 2, style: 1 },
      ],
      units: [
        { name: 'Mordekaiser', tier: 1, rarity: 4, items: ['Huyết Kiếm', 'Áo Choàng Lửa'] },
        { name: 'Karthus', tier: 1, rarity: 4, items: ['Ngọn Giáo Shojin'] },
        { name: 'Viego', tier: 2, rarity: 4, items: ['Quyền Năng Khổng Lồ'] },
        { name: 'Kayle', tier: 2, rarity: 3, items: [] },
      ],
    },
    {
      matchId: 'VN2_DEMO_105',
      playedAt: now - 12 * hour,
      placement: 3,
      level: 8,
      goldLeft: 8,
      lastRound: 35,
      playersEliminated: 2,
      totalDamageToPlayers: 128,
      traits: [
        { name: 'Dũng Sĩ', numUnits: 4, style: 3 },
        { name: 'Beach Pop', numUnits: 3, style: 2 },
      ],
      units: [
        { name: 'Ashe', tier: 3, rarity: 2, items: ['Cuồng Đao Guinsoo', 'Kiếm Tử Thần', 'Cung Xanh'] },
        { name: 'Annie', tier: 3, rarity: 2, items: ['Thú Tượng Thạch Giáp', 'Giáp Máu Warmog'] },
        { name: 'Zac', tier: 2, rarity: 4, items: [] },
      ],
    },
    {
      matchId: 'VN2_DEMO_106',
      playedAt: now - 16 * hour,
      placement: 8,
      level: 7,
      goldLeft: 42,
      lastRound: 27,
      playersEliminated: 0,
      totalDamageToPlayers: 48,
      traits: [
        { name: 'Cổ Điển', numUnits: 2, style: 1 },
        { name: 'Heartsteel', numUnits: 3, style: 1 },
      ],
      units: [
        { name: 'Jhin', tier: 1, rarity: 4, items: ['Vô Cực Kiếm'] },
        { name: 'KSante', tier: 2, rarity: 2, items: ['Giáp Máu Warmog'] },
        { name: 'Vladimir', tier: 1, rarity: 3, items: [] },
      ],
    },
    {
      matchId: 'VN2_DEMO_107',
      playedAt: now - 20 * hour,
      placement: 4,
      level: 8,
      goldLeft: 12,
      lastRound: 34,
      playersEliminated: 1,
      totalDamageToPlayers: 112,
      traits: [
        { name: 'Đồ Tể', numUnits: 4, style: 2 },
        { name: 'Pentakill', numUnits: 3, style: 2 },
      ],
      units: [
        { name: 'Viego', tier: 3, rarity: 3, items: ['Huyết Kiếm', 'Quyền Năng Khổng Lồ', 'Móng Vuốt Sterak'] },
        { name: 'Yone', tier: 2, rarity: 3, items: ['Bàn Tay Công Lý'] },
        { name: 'Mordekaiser', tier: 2, rarity: 4, items: ['Thú Tượng Thạch Giáp'] },
      ],
    },
    {
      matchId: 'VN2_DEMO_108',
      playedAt: now - 25 * hour,
      placement: 2,
      level: 9,
      goldLeft: 11,
      lastRound: 37,
      playersEliminated: 3,
      totalDamageToPlayers: 152,
      traits: [
        { name: 'Cổ Điển', numUnits: 4, style: 3 },
        { name: 'Vệ Sĩ', numUnits: 2, style: 2 },
      ],
      units: [
        { name: 'Jhin', tier: 2, rarity: 4, items: ['Vô Cực Kiếm', 'Cung Xanh', 'Cuồng Đao Guinsoo'] },
        { name: 'Thresh', tier: 2, rarity: 4, items: ['Thú Tượng Thạch Giáp', 'Giáp Tâm Linh', 'Vương Miện Hoàng Gia'] },
        { name: 'Lucian', tier: 2, rarity: 5, items: ['Ngọn Giáo Shojin', 'Găng Bảo Thạch'] },
      ],
    },
  ];

  const summary = computePlayerStatsSummary(matches);
  const benchmark = computeClimbBenchmark(summary, matches, metaItems, targetRank);

  return {
    isDemoData: true,
    notice:
      'Đang hiển thị hồ sơ mẫu (chưa cấu hình RIOT_API_KEY trên Worker). Khi thêm Riot API Key, hệ thống sẽ tra cứu trực tiếp lịch sử thật của bất kỳ Riot ID nào.',
    profile: {
      riotId: cleanId,
      region,
      tier: 'DIAMOND',
      rank: 'II',
      leaguePoints: 64,
      wins: 48,
      losses: 37,
    },
    summary,
    benchmark,
    matches,
    cachedAt: now,
  };
}
