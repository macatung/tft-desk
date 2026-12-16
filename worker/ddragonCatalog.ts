import type {
  AugmentAsset,
  CatalogPayload,
  ChampionAsset,
  ItemAsset,
  TraitAsset,
} from './types';

const DDRAGON_BASE = 'https://ddragon.leagueoflegends.com';
const FALLBACK_VERSION = '16.24.1';
const CATALOG_CACHE_URL = 'https://tactician-desk.internal/catalog/ddragon-vi-v2';
const CATALOG_TTL_SEC = 6 * 3600; // 6 hours

interface DDragonChampEntry {
  id: string;
  name: string;
  cost?: number;
  tier?: number;
  image?: { full?: string; icon?: string };
}

interface DDragonItemEntry {
  id: string;
  name: string;
  image?: { full?: string };
}

interface DDragonTraitEntry {
  id: string;
  name: string;
  image?: { full?: string };
}

interface DDragonAugmentEntry {
  id: string;
  name: string;
  description?: string;
  image?: { full?: string };
}

// Curated Set 19 champion trait reference so Team Builder live synergy works immediately for all core units
const SET19_CHAMPION_TRAITS: Record<string, string[]> = {
  jhin: ['Cổ Điển', 'Encore'],
  thresh: ['Cổ Điển', 'Vệ Sĩ'],
  lucian: ['Jazz', 'Xạ Thuật Sư'],
  mel: ['Cổ Điển', 'Pháp Sư'],
  galio: ['Cổ Điển', 'Vệ Sĩ'],
  nasus: ['Cổ Điển', 'Dũng Sĩ'],
  vladimir: ['Cổ Điển', 'Pháp Sư'],
  ksante: ['Heartsteel', 'Vệ Sĩ'],
  ashe: ['Beach Pop', 'Tốc Kích'],
  annie: ['Dũng Sĩ', 'Pháp Sư'],
  zac: ['Beach Pop', 'Dũng Sĩ'],
  yorick: ['Pentakill', 'Dũng Sĩ'],
  syndra: ['Beach Pop', 'Pháp Sư'],
  taric: ['Beach Pop', 'Vệ Sĩ'],
  lulu: ['Hyperpop', 'Pháp Sư'],
  ziggs: ['Hyperpop', 'Pháp Sư'],
  mordekaiser: ['Pentakill', 'Dũng Sĩ'],
  karthus: ['Pentakill', 'Đao Phủ'],
  viego: ['Pentakill', 'Đồ Tể'],
  kayle: ['Pentakill', 'Tốc Kích'],
  olaf: ['Pentakill', 'Dũng Sĩ'],
  gnar: ['Pentakill', 'Đấu Sĩ'],
  akali: ['K/DA', 'True Damage', 'Đao Phủ'],
  ahri: ['K/DA', 'Biên Đạo', 'Pháp Sư'],
  leona: ['K/DA', 'Vệ Sĩ'],
  garen: ['Biên Đạo', 'Vệ Sĩ'],
  neeko: ['K/DA', 'Vệ Sĩ'],
  kaisa: ['K/DA', 'Xạ Thuật Sư'],
  lillia: ['K/DA', 'Dũng Sĩ'],
  seraphine: ['K/DA', 'Pháp Sư'],
  evelynn: ['K/DA', 'Đồ Tể'],
  yone: ['Heartsteel', 'Đồ Tể'],
  kayn: ['Heartsteel', 'Đồ Tể'],
  sett: ['Heartsteel', 'Dũng Sĩ'],
  aphelios: ['Heartsteel', 'Xạ Thuật Sư'],
  ezreal: ['Heartsteel', 'Xạ Thuật Sư'],
  alune: ['Heartsteel', 'Pháp Sư'],
  qiyana: ['True Damage', 'Đồ Tể'],
  senna: ['True Damage', 'Xạ Thuật Sư'],
  ekko: ['True Damage', 'Vệ Sĩ'],
  yasuo: ['True Damage', 'Đồ Tể'],
  kennen: ['True Damage', 'Vệ Sĩ'],
  amumu: ['Vệ Sĩ', 'Đấu Sĩ'],
  katarina: ['Cổ Điển', 'Đồ Tể'],
  samira: ['Cổ Điển', 'Xạ Thuật Sư'],
  jinx: ['Hitmaker', 'Xạ Thuật Sư'],
  xayah: ['Hitmaker', 'Tốc Kích'],
  missfortune: ['8-Bit', 'Xạ Thuật Sư'],
  vayne: ['Xạ Thuật Sư', 'Tốc Kích'],
  renekton: ['Tốc Kích', 'Dũng Sĩ'],
  jax: ['Vệ Sĩ', 'Đấu Sĩ'],
  kobuko: ['Hyperpop', 'Đấu Sĩ'],
  zoe: ['Beach Pop', 'Pháp Sư'],
  smeech: ['Jazz', 'Đồ Tể'],
  tibbers: ['Dũng Sĩ', 'Pháp Sư'],
  tristana: ['Hyperpop', 'Xạ Thuật Sư'],
  alistar: ['Vệ Sĩ', 'Đấu Sĩ'],
  wukong: ['Dũng Sĩ', 'Đấu Sĩ'],
  gwen: ['Ionic Spark', 'Đồ Tể'],
  janna: ['Hitmaker', 'Thuật Sư'],
  leesin: ['Hitmaker', 'Đấu Sĩ'],
  pyke: ['Ngoại Đạo', 'Đồ Tể'],
  taliyah: ['Beach Pop', 'Pháp Sư'],
  teemo: ['Hyperpop', 'Xạ Thuật Sư'],
  baronnashor: ['Baron', 'Đấu Sĩ'],
  rakan: ['Collab', 'Vệ Sĩ'],
  sona: ['Collab', 'Pháp Sư'],
  malzahar: ['Baron', 'Pháp Sư'],
};

export function normalizeAssetKey(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/^da_(?:19_|18_|component_)?/, '')
    .replace(/^tft\d*_?(?:item_|trait_)?/, '')
    .replace(/19$/, '')
    .replace(/[^a-z0-9]/g, '');
}

function inferAugmentRarity(id: string, name: string): 'Silver' | 'Gold' | 'Prismatic' {
  const s = `${id} ${name}`.toLowerCase();
  if (s.includes('iii') || s.includes('prismatic') || s.includes('crown') || s.includes('vương miện') || s.includes('3')) {
    return 'Prismatic';
  }
  if (s.includes('ii') || s.includes('gold') || s.includes('crest') || s.includes('huy hiệu') || s.includes('2')) {
    return 'Gold';
  }
  if (s.includes('i') && !s.includes('ii') && s.endsWith('i')) {
    return 'Silver';
  }
  return 'Gold';
}

function stripMarkup(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function resolveLatestDDragonVersion(): Promise<string> {
  try {
    const res = await fetch(`${DDRAGON_BASE}/api/versions.json`);
    if (!res.ok) return FALLBACK_VERSION;
    const versions = (await res.json()) as string[];
    return versions[0] || FALLBACK_VERSION;
  } catch {
    return FALLBACK_VERSION;
  }
}

export async function fetchRiotDDragonCatalog(): Promise<CatalogPayload> {
  const cache =
    typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  if (cache) {
    try {
      const cached = await cache.match(CATALOG_CACHE_URL);
      if (cached) {
        return (await cached.json()) as CatalogPayload;
      }
    } catch {
      // Fall through to live fetch
    }
  }

  const version = await resolveLatestDDragonVersion();
  const dataPrefix = `${DDRAGON_BASE}/cdn/${version}/data/vi_VN`;
  const imgPrefix = `${DDRAGON_BASE}/cdn/${version}/img`;

  const [champsRes, itemsRes, traitsRes, augsRes] = await Promise.all([
    fetch(`${dataPrefix}/tft-champion.json`),
    fetch(`${dataPrefix}/tft-item.json`),
    fetch(`${dataPrefix}/tft-trait.json`),
    fetch(`${dataPrefix}/tft-augments.json`),
  ]);

  const champsJson = champsRes.ok
    ? ((await champsRes.json()) as { data?: Record<string, DDragonChampEntry> })
    : { data: {} };
  const itemsJson = itemsRes.ok
    ? ((await itemsRes.json()) as { data?: Record<string, DDragonItemEntry> })
    : { data: {} };
  const traitsJson = traitsRes.ok
    ? ((await traitsRes.json()) as { data?: Record<string, DDragonTraitEntry> })
    : { data: {} };
  const augsJson = augsRes.ok
    ? ((await augsRes.json()) as { data?: Record<string, DDragonAugmentEntry> })
    : { data: {} };

  const champions: ChampionAsset[] = [];
  const championIndex: Record<string, ChampionAsset> = {};

  for (const raw of Object.values(champsJson.data ?? {})) {
    if (!raw.id || !raw.name) continue;
    const iconFile = raw.image?.icon || raw.image?.full || `${raw.id}.png`;
    const splashFile = raw.image?.full || iconFile;
    const normName = normalizeAssetKey(raw.name);
    const asset: ChampionAsset = {
      id: raw.id,
      name: raw.name,
      cost: raw.cost ?? raw.tier ?? 1,
      traits: SET19_CHAMPION_TRAITS[normName] ?? ['Set 19'],
      iconUrl: `${imgPrefix}/tft-champion/${iconFile}`,
      splashUrl: `${imgPrefix}/tft-champion/${splashFile}`,
    };
    champions.push(asset);

    for (const k of [raw.id.toLowerCase(), normalizeAssetKey(raw.id), normName]) {
      if (k && !championIndex[k]) {
        championIndex[k] = asset;
      }
    }
  }
  champions.sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name, 'vi'));

  const items: ItemAsset[] = [];
  const itemIndex: Record<string, ItemAsset> = {};

  for (const raw of Object.values(itemsJson.data ?? {})) {
    if (!raw.id || !raw.name) continue;
    const file = raw.image?.full || `${raw.id}.png`;
    const asset: ItemAsset = {
      id: raw.id,
      name: raw.name,
      iconUrl: `${imgPrefix}/tft-item/${file}`,
    };
    items.push(asset);

    const isVariant = /radiant|artifact|support|emblem/i.test(raw.id);
    for (const k of [raw.id.toLowerCase(), normalizeAssetKey(raw.id), normalizeAssetKey(raw.name)]) {
      if (!k) continue;
      if (!itemIndex[k] || !isVariant) {
        itemIndex[k] = asset;
      }
    }
  }

  const legacyItemAliases: Record<string, string> = {
    redemption: 'spiritvisage',
    leviathan: 'nashorstooth',
    unstableconcoction: 'handofjustice',
    redbuff: 'sunfirecape',
    giaplua: 'sunfirecape',
    aochoanglua: 'sunfirecape',
  };
  for (const [alias, target] of Object.entries(legacyItemAliases)) {
    if (!itemIndex[alias] && itemIndex[target]) {
      itemIndex[alias] = itemIndex[target];
    }
  }

  const traits: TraitAsset[] = [];
  const traitIndex: Record<string, TraitAsset> = {};

  for (const raw of Object.values(traitsJson.data ?? {})) {
    if (!raw.id || !raw.name) continue;
    const file = raw.image?.full || `${raw.id}.png`;
    const asset: TraitAsset = {
      id: raw.id,
      name: raw.name,
      iconUrl: `${imgPrefix}/tft-trait/${file}`,
    };
    traits.push(asset);

    for (const k of [raw.id.toLowerCase(), normalizeAssetKey(raw.id), normalizeAssetKey(raw.name)]) {
      if (k && !traitIndex[k]) {
        traitIndex[k] = asset;
      }
    }
  }

  // Official Riot Data Dragon Augments — descriptions & rarity ONLY (NEVER winrates per Riot Policy)
  const augments: AugmentAsset[] = [];
  const seenAugNames = new Set<string>();
  for (const raw of Object.values(augsJson.data ?? {})) {
    if (!raw.id || !raw.name) continue;
    const cleanDesc = stripMarkup(raw.description || '');
    if (!cleanDesc || seenAugNames.has(raw.name)) continue;
    seenAugNames.add(raw.name);
    const file = raw.image?.full || `${raw.id}.png`;
    augments.push({
      id: raw.id,
      name: raw.name,
      description: cleanDesc,
      rarity: inferAugmentRarity(raw.id, raw.name),
      iconUrl: `${imgPrefix}/tft-augment/${file}`,
    });
  }
  augments.sort((a, b) => a.name.localeCompare(b.name, 'vi'));

  const payload: CatalogPayload = {
    ddragonVersion: version,
    champions,
    items,
    traits,
    augments,
    championIndex,
    itemIndex,
    traitIndex,
    fetchedAt: Date.now(),
  };

  if (cache) {
    try {
      const cacheRes = new Response(JSON.stringify(payload), {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': `public, max-age=${CATALOG_TTL_SEC}`,
        },
      });
      await cache.put(CATALOG_CACHE_URL, cacheRes);
    } catch {
      // Ignore cache write errors in local dev
    }
  }

  return payload;
}
