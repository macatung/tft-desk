import type {
  BuilderUnitPlacement,
  CatalogPayload,
  LiveStageId,
  MyBoardBenchUnit,
  OwnedMetaComp,
} from '../types/api';

export type UnlockCategory = 'flexible' | 'trait_capstone' | 'chase_7g';

export type UnlockStatus = 'unlocked' | 'ready' | 'near' | 'locked';

export interface Set19UnlockRule {
  key: string; // normalized lowercase key
  name: string;
  cost: number;
  category: UnlockCategory;
  shortTag: string;
  conditionVi: string;
  autoTrackable: boolean;
  aliases?: string[];
}

export interface EvaluatedUnlockItem {
  rule: Set19UnlockRule;
  status: UnlockStatus;
  progressLabel: string;
  isWantedByTargetComp: boolean;
  isDilutionRisk: boolean;
}

export interface Set19UnlockReport {
  totalUnlockables: number;
  unlockedCount: number;
  readyWanted: EvaluatedUnlockItem[];
  readyDilutionRisks: EvaluatedUnlockItem[];
  nearUnlocks: EvaluatedUnlockItem[];
  allItems: EvaluatedUnlockItem[];
  dilutionWarnings: string[];
  readyAlerts: string[];
}

function normKey(input: string): string {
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

/**
 * Complete Set 19: Prismatic Tour (Nhạc Hội Muôn Màu) — 32 Unlockable Champions.
 * Kept modular per-set so future sets (Set 20+) simply swap this registry file.
 */
export const SET19_UNLOCK_RULES: Set19UnlockRule[] = [
  // 1-COST (1)
  {
    key: 'kobuko',
    name: 'Kobuko',
    cost: 1,
    category: 'flexible',
    shortTag: 'Ziggs 2★ + 1 đồ',
    conditionVi: 'Đưa Ziggs 2★ mang ít nhất 1 trang bị lên sân.',
    autoTrackable: true,
  },

  // 2-COST (5)
  {
    key: 'ashe',
    name: 'Ashe',
    cost: 2,
    category: 'flexible',
    shortTag: 'Beach Pop + 2 đồ',
    conditionVi: 'Có 1 tướng Beach Pop mang ít nhất 2 trang bị trên sân.',
    autoTrackable: true,
  },
  {
    key: 'lulu',
    name: 'Lulu',
    cost: 2,
    category: 'flexible',
    shortTag: '10 kỹ năng Hyperpop',
    conditionVi: 'Tướng Hyperpop tung tổng cộng 10 kỹ năng khi tộc Hyperpop đang kích hoạt.',
    autoTrackable: false,
  },
  {
    key: 'samira',
    name: 'Samira',
    cost: 2,
    category: 'flexible',
    shortTag: 'Cổ Điển/Xạ Thuật + 2 đồ',
    conditionVi: 'Lắp 2 trang bị cho 1 tướng Cổ Điển, Ngoại Đạo hoặc Xạ Thuật Sư trên sân.',
    autoTrackable: true,
  },
  {
    key: 'seraphine',
    name: 'Seraphine',
    cost: 2,
    category: 'flexible',
    shortTag: 'Roll 4 lần trước Đi Chợ 2',
    conditionVi: 'Làm mới (roll) cửa hàng 4 lần trước vòng Đi Chợ giai đoạn 2.',
    autoTrackable: false,
  },
  {
    key: 'tristana',
    name: 'Tristana',
    cost: 2,
    category: 'flexible',
    shortTag: '5 hạ gục Hyperpop',
    conditionVi: 'Đạt 5 điểm hạ gục khi tộc/hệ Hyperpop đang kích hoạt.',
    autoTrackable: false,
  },

  // 3-COST (2)
  {
    key: 'evelynn',
    name: 'Evelynn',
    cost: 3,
    category: 'flexible',
    shortTag: '3 tướng K/DA / Ngoại Đạo',
    conditionVi: 'Đưa 3 tướng K/DA hoặc Ngoại Đạo khác nhau lên sân.',
    autoTrackable: true,
  },
  {
    key: 'tibbers',
    name: 'Tibbers',
    cost: 3,
    category: 'flexible',
    shortTag: 'Annie 2★ + 1 đồ',
    conditionVi: 'Có Annie 2★ mang ít nhất 1 trang bị trên sân đấu.',
    autoTrackable: true,
  },

  // 4-COST (9)
  {
    key: 'alune',
    name: 'Alune',
    cost: 4,
    category: 'trait_capstone',
    shortTag: '4 Heartsteel / Phi Thường',
    conditionVi: 'Đưa 4 tướng Heartsteel hoặc Phi Thường khác nhau lên sân.',
    autoTrackable: true,
  },
  {
    key: 'alistar',
    name: 'Alistar',
    cost: 4,
    category: 'flexible',
    shortTag: 'Giáp Lưới lên Thuật/Xạ',
    conditionVi: 'Lắp Giáp Lưới (hoặc đồ ghép từ Giáp Lưới) lên 1 tướng Pháp Sư/Thuật Sư hoặc Xạ Thuật Sư.',
    autoTrackable: true,
  },
  {
    key: 'jinx',
    name: 'Jinx',
    cost: 4,
    category: 'trait_capstone',
    shortTag: 'Hitmaker/Ionic + 3 đồ',
    conditionVi: 'Lắp đủ 3 trang bị cho 1 tướng Hitmaker hoặc Ionic Spark.',
    autoTrackable: true,
  },
  {
    key: 'kayle',
    name: 'Kayle',
    cost: 4,
    category: 'trait_capstone',
    shortTag: '4 Pentakill / Tốc Kích',
    conditionVi: 'Đưa 4 tướng Pentakill hoặc Tốc Kích khác nhau lên sân.',
    autoTrackable: true,
  },
  {
    key: 'thresh',
    name: 'Thresh',
    cost: 4,
    category: 'trait_capstone',
    shortTag: '275s Mê Hoặc Cổ Điển',
    conditionVi: 'Kẻ địch chịu tổng cộng 275 giây hiệu ứng Mê Hoặc từ các tướng Cổ Điển.',
    autoTrackable: false,
  },
  {
    key: 'wukong',
    name: 'Wukong',
    cost: 4,
    category: 'trait_capstone',
    shortTag: '25.000 ST cùng Xayah',
    conditionVi: 'Đồng đội gây tổng cộng 25.000 sát thương khi có Xayah trên sân.',
    autoTrackable: false,
  },
  {
    key: 'vayne',
    name: 'Vayne',
    cost: 4,
    category: 'trait_capstone',
    shortTag: '5 cấp sao Rock/Xạ Thuật',
    conditionVi: 'Đạt tổng 5 cấp sao từ các tướng Rock hoặc Xạ Thuật Sư khác nhau trên sân.',
    autoTrackable: true,
  },
  {
    key: 'yasuo',
    name: 'Yasuo',
    cost: 4,
    category: 'trait_capstone',
    shortTag: '6 cấp sao True Damage/Đồ Tể',
    conditionVi: 'Đạt tổng 6 cấp sao từ các tướng True Damage hoặc Đồ Tể khác nhau trên sân.',
    autoTrackable: true,
  },
  {
    key: 'zac',
    name: 'Zac',
    cost: 4,
    category: 'trait_capstone',
    shortTag: '5 Beach Pop / Dũng Sĩ',
    conditionVi: 'Đưa 5 tướng Beach Pop hoặc Dũng Sĩ khác nhau lên sân.',
    autoTrackable: true,
  },

  // 5-COST (11)
  {
    key: 'akalikda',
    name: 'Akali (K/DA)',
    cost: 5,
    category: 'trait_capstone',
    shortTag: '12 cấp sao K/DA',
    conditionVi: 'Đạt tổng 12 cấp sao từ các tướng K/DA khác nhau (khi chưa mở Akali True Damage).',
    autoTrackable: true,
    aliases: ['akali'],
  },
  {
    key: 'akalitruedamage',
    name: 'Akali (True Damage)',
    cost: 5,
    category: 'trait_capstone',
    shortTag: '320 Hào Nhoáng TD',
    conditionVi: 'Kiếm 320 điểm Hào Nhoáng True Damage (khi chưa mở Akali K/DA).',
    autoTrackable: false,
  },
  {
    key: 'aphelios',
    name: 'Aphelios',
    cost: 5,
    category: 'trait_capstone',
    shortTag: 'Alune / Yone 2★',
    conditionVi: 'Sở hữu Alune 2★ hoặc Yone 2★ trên sân/hàng chờ.',
    autoTrackable: true,
  },
  {
    key: 'gwen',
    name: 'Gwen',
    cost: 5,
    category: 'trait_capstone',
    shortTag: '250 lượt cổ vũ Ionic',
    conditionVi: 'Nhận 250 lượt cổ vũ từ khán giả Ionic Spark trong giao tranh.',
    autoTrackable: false,
  },
  {
    key: 'janna',
    name: 'Janna',
    cost: 5,
    category: 'trait_capstone',
    shortTag: '25G lợi tức cùng Xayah',
    conditionVi: 'Kiếm đủ 25 vàng lợi tức trong khi triển khai Xayah trên sân.',
    autoTrackable: false,
  },
  {
    key: 'leesin',
    name: 'Lee Sin',
    cost: 5,
    category: 'trait_capstone',
    shortTag: '40 ST linh thú cùng Xayah',
    conditionVi: 'Gây tổng 40 sát thương lên máu linh thú đối thủ khi có Xayah trên sân.',
    autoTrackable: false,
  },
  {
    key: 'mordekaiser',
    name: 'Mordekaiser',
    cost: 5,
    category: 'trait_capstone',
    shortTag: '9 cấp sao Pentakill',
    conditionVi: 'Đạt tổng 9 cấp sao từ các tướng Pentakill khác nhau trên sân.',
    autoTrackable: true,
  },
  {
    key: 'pyke',
    name: 'Pyke',
    cost: 5,
    category: 'flexible',
    shortTag: 'Giữ ≥85G cuối vòng',
    conditionVi: 'Giữ từ 85 vàng trở lên khi kết thúc một vòng giao tranh.',
    autoTrackable: true,
  },
  {
    key: 'taliyah',
    name: 'Taliyah',
    cost: 5,
    category: 'trait_capstone',
    shortTag: 'Mỗi mốc giá ở ô Beach Pop',
    conditionVi: 'Đặt đúng 1 tướng ở mỗi mốc giá khởi đầu tại các ô Beach Pop.',
    autoTrackable: false,
  },
  {
    key: 'teemo',
    name: 'Teemo',
    cost: 5,
    category: 'trait_capstone',
    shortTag: '900 Phấn Khích Hyperpop',
    conditionVi: 'Thu thập đủ 900 điểm Phấn Khích của tộc Hyperpop.',
    autoTrackable: false,
  },
  {
    key: 'vladimir',
    name: 'Vladimir',
    cost: 5,
    category: 'flexible',
    shortTag: 'Đúng 1 tướng 2 hàng đầu',
    conditionVi: 'Xếp đúng duy nhất 1 tướng ở 2 hàng trên cùng của bàn đấu (Hàng 1–2).',
    autoTrackable: true,
  },

  // 7-COST CHASE (4)
  {
    key: 'baronnashor',
    name: 'Baron Nashor',
    cost: 7,
    category: 'chase_7g',
    shortTag: '5 Baron + 60k ST Malzahar',
    conditionVi: 'Đủ 5 thành viên nhóm Baron và Malzahar mạnh nhất gây 60.000 sát thương.',
    autoTrackable: false,
    aliases: ['baron'],
  },
  {
    key: 'rakan',
    name: 'Rakan',
    cost: 7,
    category: 'chase_7g',
    shortTag: 'Lv8+ Chuỗi +4 & Thua -3',
    conditionVi: 'Ở Cấp 8+, trải qua chuỗi thắng 4 trận liên tiếp và chuỗi thua 3 trận liên tiếp.',
    autoTrackable: true,
  },
  {
    key: 'smeech',
    name: 'Smeech',
    cost: 7,
    category: 'chase_7g',
    shortTag: 'Kích ≥9 tộc/hệ khác nhau',
    conditionVi: 'Kích hoạt đồng thời từ 9 tộc/hệ không trùng lặp trở lên trên bàn đấu.',
    autoTrackable: true,
  },
  {
    key: 'sona',
    name: 'Sona',
    cost: 7,
    category: 'chase_7g',
    shortTag: '20 lần truyền cảm hứng Collab',
    conditionVi: 'Tướng hệ Collab được truyền cảm hứng 20 lần trong giao tranh người chơi.',
    autoTrackable: false,
  },
];

const UNLOCK_INDEX = new Map<string, Set19UnlockRule>();
for (const r of SET19_UNLOCK_RULES) {
  UNLOCK_INDEX.set(r.key, r);
  UNLOCK_INDEX.set(normKey(r.name), r);
  for (const a of r.aliases ?? []) {
    UNLOCK_INDEX.set(normKey(a), r);
  }
}

export function getSet19UnlockRule(nameOrApiId: string): Set19UnlockRule | null {
  const k = normKey(nameOrApiId);
  if (!k) return null;
  return UNLOCK_INDEX.get(k) ?? null;
}

function resolveTraitsLocal(
  unitName: string,
  apiName: string | undefined,
  catalog: CatalogPayload | null
): string[] {
  if (!catalog) return [];
  const hit =
    (apiName &&
      (catalog.championIndex[apiName.toLowerCase()] || catalog.championIndex[normKey(apiName)])) ||
    catalog.championIndex[unitName.toLowerCase()] ||
    catalog.championIndex[normKey(unitName)];
  return (hit?.traits ?? []).filter((t) => t !== 'Set 19');
}

function hasTraitMatching(traits: string[], re: RegExp): boolean {
  return traits.some((t) => re.test(t));
}

function isArmorItem(itemName: string): boolean {
  return /giáp lưới|thú tượng|áo choàng lửa|áo choàng bóng tối|quyền năng khổng lồ|vương miện hoàng gia|lời thề|áo choàng gai|trái tim kiên định|chain vest|gargoyle|sunfire|bramble|edge of night|titan/i.test(
    itemName
  );
}

export function evaluateSet19Unlocks(params: {
  board: BuilderUnitPlacement[];
  bench: MyBoardBenchUnit[];
  gold: number;
  level: number;
  streak: number;
  stage?: LiveStageId;
  unlockedKeys?: string[];
  targetComp?: OwnedMetaComp | null;
  catalog: CatalogPayload | null;
}): Set19UnlockReport {
  const { board, bench, gold, level, streak, unlockedKeys = [], targetComp, catalog } = params;

  // Build normalized sets for already unlocked / owned units & target comp units
  const unlockedSet = new Set<string>(unlockedKeys.map(normKey));
  for (const u of board) unlockedSet.add(normKey(u.unitName));
  for (const b of bench) unlockedSet.add(normKey(b.unitName));

  const wantedKeys = new Set<string>();
  if (targetComp) {
    for (const u of targetComp.units) {
      const k = normKey(u.name);
      wantedKeys.add(k);
      const r = getSet19UnlockRule(u.name);
      if (r) wantedKeys.add(r.key);
    }
  }

  // Precompute board stats for 0ms condition checks
  const uniqueBoardByKey = new Map<
    string,
    { unit: BuilderUnitPlacement; traits: string[]; maxStars: number }
  >();
  let frontlineRowCount = 0;
  const traitCounts = new Map<string, number>();

  for (const u of board) {
    if (u.row <= 1) frontlineRowCount++;
    const k = normKey(u.unitName);
    const traits = resolveTraitsLocal(u.unitName, u.apiName, catalog);
    const prev = uniqueBoardByKey.get(k);
    if (!prev) {
      uniqueBoardByKey.set(k, { unit: u, traits, maxStars: u.stars });
      for (const tr of traits) traitCounts.set(tr, (traitCounts.get(tr) ?? 0) + 1);
    } else if (u.stars > prev.maxStars) {
      prev.maxStars = u.stars;
      prev.unit = u;
    }
  }

  const countUniqueMatching = (re: RegExp): { count: number; totalStars: number } => {
    let count = 0;
    let totalStars = 0;
    for (const entry of uniqueBoardByKey.values()) {
      if (hasTraitMatching(entry.traits, re)) {
        count++;
        totalStars += entry.maxStars;
      }
    }
    return { count, totalStars };
  };

  const maxItemsOnTrait = (re: RegExp): number => {
    let best = 0;
    for (const u of board) {
      const tr = resolveTraitsLocal(u.unitName, u.apiName, catalog);
      if (hasTraitMatching(tr, re)) best = Math.max(best, u.items.length);
    }
    return best;
  };

  const activeTraitCount = [...traitCounts.values()].filter((c) => c >= 2).length;
  const hasAny2StarWithKey = (key: string) =>
    board.some((u) => normKey(u.unitName) === key && u.stars >= 2) ||
    bench.some((b) => normKey(b.unitName) === key && b.stars >= 2);

  const allItems: EvaluatedUnlockItem[] = SET19_UNLOCK_RULES.map((rule) => {
    const isUnlocked =
      unlockedSet.has(rule.key) ||
      unlockedSet.has(normKey(rule.name)) ||
      (rule.aliases?.some((a) => unlockedSet.has(normKey(a))) ?? false);

    const isWanted =
      wantedKeys.has(rule.key) ||
      wantedKeys.has(normKey(rule.name)) ||
      (rule.aliases?.some((a) => wantedKeys.has(normKey(a))) ?? false);

    if (isUnlocked) {
      return {
        rule,
        status: 'unlocked',
        progressLabel: 'Đã mở khóa trong ván này ✓',
        isWantedByTargetComp: isWanted,
        isDilutionRisk: false,
      };
    }

    let status: UnlockStatus = 'locked';
    let progressLabel = rule.shortTag;

    switch (rule.key) {
      case 'kobuko': {
        const ziggs = board.find((u) => normKey(u.unitName) === 'ziggs');
        if (ziggs && ziggs.stars >= 2 && ziggs.items.length >= 1) {
          status = 'ready';
          progressLabel = 'Đủ Ziggs 2★ + đồ → Ra ở ô cuối Shop tới!';
        } else if (ziggs && (ziggs.stars >= 2 || ziggs.items.length >= 1)) {
          status = 'near';
          progressLabel =
            ziggs.stars >= 2 ? 'Ziggs 2★ thiếu 1 đồ để mở Kobuko' : 'Ziggs 1★ đã có đồ — up 2★ sẽ mở Kobuko';
        }
        break;
      }

      case 'tibbers': {
        const annie = board.find((u) => normKey(u.unitName) === 'annie');
        if (annie && annie.stars >= 2 && annie.items.length >= 1) {
          status = 'ready';
          progressLabel = 'Đủ Annie 2★ + đồ → Ra Tibbers ở ô cuối Shop tới!';
        } else if (annie && (annie.stars >= 2 || annie.items.length >= 1)) {
          status = 'near';
          progressLabel =
            annie.stars >= 2 ? 'Annie 2★ thiếu 1 đồ để mở Tibbers' : 'Annie 1★ đã có đồ — up 2★ sẽ mở Tibbers';
        }
        break;
      }

      case 'ashe': {
        const m = maxItemsOnTrait(/beach pop/i);
        if (m >= 2) {
          status = 'ready';
          progressLabel = 'Beach Pop đủ 2/2 đồ → Mở Ashe ở Shop tới!';
        } else if (m === 1) {
          status = 'near';
          progressLabel = 'Beach Pop đang 1/2 đồ (thêm 1 đồ mở Ashe)';
        }
        break;
      }

      case 'samira': {
        const m = maxItemsOnTrait(/cổ điển|ngoại đạo|xạ thuật sư/i);
        if (m >= 2) {
          status = 'ready';
          progressLabel = 'Cổ Điển/Xạ Thuật đủ 2/2 đồ → Mở Samira!';
        } else if (m === 1) {
          status = 'near';
          progressLabel = 'Cổ Điển/Xạ Thuật đang 1/2 đồ';
        }
        break;
      }

      case 'evelynn': {
        const { count } = countUniqueMatching(/k\/da|ngoại đạo/i);
        if (count >= 3) {
          status = 'ready';
          progressLabel = `Đủ ${count}/3 K/DA — Mở Evelynn ở Shop tới!`;
        } else if (count === 2) {
          status = 'near';
          progressLabel = 'K/DA 2/3 (thêm 1 tướng mở Evelynn)';
        }
        break;
      }

      case 'alune': {
        const { count } = countUniqueMatching(/heartsteel|phi thường/i);
        if (count >= 4) {
          status = 'ready';
          progressLabel = `Đủ ${count}/4 Heartsteel → Mở Alune ở Shop tới!`;
        } else if (count === 3) {
          status = 'near';
          progressLabel = 'Heartsteel 3/4 (thêm 1 tướng mở Alune)';
        }
        break;
      }

      case 'alistar': {
        const match = board.some((u) => {
          const tr = resolveTraitsLocal(u.unitName, u.apiName, catalog);
          return (
            hasTraitMatching(tr, /pháp sư|thuật sư|xạ thuật sư/i) &&
            u.items.some(isArmorItem)
          );
        });
        if (match) {
          status = 'ready';
          progressLabel = 'Đã lắp đồ Giáp Lưới lên Pháp Sư/Xạ Thuật → Mở Alistar!';
        }
        break;
      }

      case 'jinx': {
        const m = maxItemsOnTrait(/hitmaker|ionic/i);
        if (m >= 3) {
          status = 'ready';
          progressLabel = 'Hitmaker/Ionic đủ 3/3 đồ → Mở Jinx!';
        } else if (m === 2) {
          status = 'near';
          progressLabel = 'Hitmaker/Ionic 2/3 đồ (thêm 1 đồ mở Jinx)';
        }
        break;
      }

      case 'kayle': {
        const { count } = countUniqueMatching(/pentakill|tốc kích/i);
        if (count >= 4) {
          status = 'ready';
          progressLabel = `Đủ ${count}/4 Pentakill/Tốc Kích → Mở Kayle ở Shop tới!`;
        } else if (count === 3) {
          status = 'near';
          progressLabel = 'Pentakill/Tốc Kích 3/4 (thêm 1 tướng mở Kayle)';
        }
        break;
      }

      case 'vayne': {
        const { totalStars } = countUniqueMatching(/rock|xạ thuật sư/i);
        if (totalStars >= 5) {
          status = 'ready';
          progressLabel = `Đủ ${totalStars}/5 sao Xạ Thuật Sư → Mở Vayne!`;
        } else if (totalStars >= 3) {
          status = 'near';
          progressLabel = `Xạ Thuật Sư ${totalStars}/5 cấp sao`;
        }
        break;
      }

      case 'yasuo': {
        const { totalStars } = countUniqueMatching(/true damage|đồ tể/i);
        if (totalStars >= 6) {
          status = 'ready';
          progressLabel = `Đủ ${totalStars}/6 sao True Damage/Đồ Tể → Mở Yasuo!`;
        } else if (totalStars >= 4) {
          status = 'near';
          progressLabel = `True Damage/Đồ Tể ${totalStars}/6 cấp sao`;
        }
        break;
      }

      case 'zac': {
        const { count } = countUniqueMatching(/beach pop|dũng sĩ/i);
        if (count >= 5) {
          status = 'ready';
          progressLabel = `Đủ ${count}/5 Beach Pop/Dũng Sĩ → Mở Zac!`;
        } else if (count === 4) {
          status = 'near';
          progressLabel = 'Beach Pop/Dũng Sĩ 4/5 (thêm 1 tướng mở Zac)';
        }
        break;
      }

      case 'akalikda': {
        const { totalStars } = countUniqueMatching(/k\/da/i);
        if (totalStars >= 12) {
          status = 'ready';
          progressLabel = `Đủ ${totalStars}/12 sao K/DA → Mở Akali (K/DA)!`;
        } else if (totalStars >= 8) {
          status = 'near';
          progressLabel = `K/DA ${totalStars}/12 cấp sao`;
        }
        break;
      }

      case 'aphelios': {
        if (hasAny2StarWithKey('alune') || hasAny2StarWithKey('yone')) {
          status = 'ready';
          progressLabel = 'Đủ Alune/Yone 2★ → Mở Aphelios 5G!';
        } else if (
          uniqueBoardByKey.has('alune') ||
          uniqueBoardByKey.has('yone')
        ) {
          status = 'near';
          progressLabel = 'Có Alune/Yone 1★ — up 2★ sẽ mở Aphelios 5G';
        }
        break;
      }

      case 'mordekaiser': {
        const { totalStars } = countUniqueMatching(/pentakill/i);
        if (totalStars >= 9) {
          status = 'ready';
          progressLabel = `Đủ ${totalStars}/9 sao Pentakill → Mở Mordekaiser 5G!`;
        } else if (totalStars >= 6) {
          status = 'near';
          progressLabel = `Pentakill ${totalStars}/9 cấp sao`;
        }
        break;
      }

      case 'pyke': {
        if (gold >= 85) {
          status = 'ready';
          progressLabel = `Đang giữ ${gold}G (≥85G) → Mở Pyke 5G cuối vòng!`;
        } else if (gold >= 65) {
          status = 'near';
          progressLabel = `Vàng ${gold}/85G để mở Pyke 5G`;
        }
        break;
      }

      case 'vladimir': {
        if (board.length >= 3 && frontlineRowCount === 1) {
          status = 'ready';
          progressLabel = 'Đang xếp đúng 1 tướng ở Hàng 1–2 → Mở Vladimir 5G!';
        }
        break;
      }

      case 'rakan': {
        if (level >= 8 && (streak >= 4 || streak <= -3)) {
          status = 'near';
          progressLabel = `Lv${level} · Chuỗi ${streak > 0 ? `+${streak}` : streak} (cần đủ cả thắng +4 & thua -3 ở Lv8+)`;
        }
        break;
      }

      case 'smeech': {
        if (activeTraitCount >= 9) {
          status = 'ready';
          progressLabel = `Kích ${activeTraitCount}/9 tộc/hệ → Mở Smeech 7G!`;
        } else if (activeTraitCount >= 7) {
          status = 'near';
          progressLabel = `Đang kích ${activeTraitCount}/9 tộc/hệ`;
        }
        break;
      }

      default:
        break;
    }

    // Pool dilution warning: triggering an unlock you do NOT want!
    // Accidental board-shape unlocks like Vladimir (1 solo frontline) or Alistar (armor on caster)
    // are always dilution risks unless the player's target comp actually wants them.
    const isAccidentalTrapUnlock = rule.key === 'vladimir' || rule.key === 'alistar';
    const isDilutionRisk =
      status === 'ready' &&
      !isWanted &&
      (isAccidentalTrapUnlock ||
        (Boolean(targetComp) && (rule.cost >= 3 || rule.key === 'samira' || rule.key === 'ashe')));

    return {
      rule,
      status,
      progressLabel,
      isWantedByTargetComp: isWanted,
      isDilutionRisk,
    };
  });

  const readyWanted = allItems.filter((i) => i.status === 'ready' && !i.isDilutionRisk);
  const readyDilutionRisks = allItems.filter((i) => i.status === 'ready' && i.isDilutionRisk);
  const nearUnlocks = allItems
    .filter((i) => i.status === 'near')
    .sort((a, b) => Number(b.isWantedByTargetComp) - Number(a.isWantedByTargetComp) || b.rule.cost - a.rule.cost);

  const dilutionWarnings = readyDilutionRisks.map(
    (d) =>
      `Cảnh báo Loãng bể ${d.rule.cost}G: Sân hiện tại đang kích mở khóa ${d.rule.name} (${d.rule.shortTag}) dù không nằm trong khung ${targetComp?.nameVi || 'bài mục tiêu'}!`
  );

  const readyAlerts = readyWanted.map(
    (w) =>
      `Đủ điều kiện mở khóa ${w.rule.name} (${w.rule.cost}G) — chắc chắn ra ở ô cuối cửa hàng kế tiếp!`
  );

  return {
    totalUnlockables: SET19_UNLOCK_RULES.length,
    unlockedCount: allItems.filter((i) => i.status === 'unlocked').length,
    readyWanted,
    readyDilutionRisks,
    nearUnlocks,
    allItems,
    dilutionWarnings,
    readyAlerts,
  };
}
