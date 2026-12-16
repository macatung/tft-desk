import type {
  BuilderUnitPlacement,
  CatalogPayload,
  ChampionAsset,
  LiveStageId,
  MyBoardBenchUnit,
  OwnedMetaComp,
  OwnedMetaItem,
} from '../types/api';
import {
  evaluateSet19Unlocks,
  getSet19UnlockRule,
  type Set19UnlockReport,
} from './set19Unlocks.ts';

function getCraftableSlamsLocal(
  selectedComponents: string[],
  items: OwnedMetaItem[]
): OwnedMetaItem[] {
  const counts = new Map<string, number>();
  for (const c of selectedComponents) {
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return items
    .filter((it) => {
      if (!it.isCraftable || it.recipe.length !== 2 || it.isEmblem) return false;
      const [a, b] = it.recipe;
      if (a === b) return (counts.get(a) ?? 0) >= 2;
      return (counts.get(a) ?? 0) >= 1 && (counts.get(b) ?? 0) >= 1;
    })
    .sort((a, b) => a.avgPlace - b.avgPlace);
}

export interface PlusOneSpikeOption {
  champion: ChampionAsset;
  unlockedTraits: string[];
  roleTag: 'Tuyến đầu' | 'Tuyến sau';
  spikeScore: number;
  reason: string;
  isLocked?: boolean;
  unlockShortTag?: string;
}

export interface BoardSlamTargetOption {
  item: OwnedMetaItem;
  targetUnit: BuilderUnitPlacement | null;
  role: 'tank' | 'ad' | 'ap' | 'flex';
  isBisMatch: boolean;
  reason: string;
}

export interface BoardTransitionPath {
  comp: OwnedMetaComp;
  matchScore: number;
  keepUnits: Array<{ name: string; cost: number; apiName: string; fromBench: boolean }>;
  replaceUnits: BuilderUnitPlacement[];
  missingUnits: Array<{ name: string; cost: number; apiName: string }>;
  bisReadyItems: string[];
}

export interface MyBoardAnalysisReport {
  boardStrengthScore: number; // 0..100
  boardGoldValue: number;
  frontlineCount: number;
  backlineCount: number;
  equippedItemCount: number;
  activeTraits: Array<{ name: string; count: number; iconUrl?: string }>;
  boardAlerts: string[];
  bestPlusOneUnits: PlusOneSpikeOption[];
  slamRecommendations: BoardSlamTargetOption[];
  transitionPaths: BoardTransitionPath[];
  unlockReport: Set19UnlockReport;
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

function isTankTraits(traits: string[]): boolean {
  return traits.some((t) => /vệ sĩ|dũng sĩ|đấu sĩ/i.test(t));
}

function isApTraits(traits: string[]): boolean {
  return traits.some((t) => /pháp sư|biên đạo|hyperpop|beach pop/i.test(t));
}

function classifyItemRole(item: OwnedMetaItem): 'tank' | 'ad' | 'ap' | 'flex' {
  const s = `${item.nameVi} ${item.nameEn} ${item.recipe.join(' ')}`.toLowerCase();
  if (/giáp|thú tượng|áo choàng lửa|vương miện hoàng gia|vuốt rồng|dây chuyền|lời thề|nỏ sét|trái tim kiên định|warmog|sunfire|gargoyle|bramble|dragon|spirit/i.test(s)) {
    return 'tank';
  }
  if (/shojin|bùa xanh|mũ phù thủy|găng bảo thạch|nanh nashor|quỷ thư|quyền trượng|blue buff|rabadon|jeweled|morello|nashor/i.test(s)) {
    return 'ap';
  }
  if (/vô cực|cung xanh|cuồng đao|kiếm tử thần|diệt khổng lồ|huyết kiếm|bùa đỏ|móng vuốt|quyền năng|infinity|last whisper|guinsoo|deathblade|bloodthirster|sterak|titan/i.test(s)) {
    return 'ad';
  }
  return 'flex';
}

function starMultiplier(stars: number): number {
  if (stars >= 3) return 9;
  if (stars === 2) return 3;
  return 1;
}

function resolveTraits(
  unitName: string,
  apiName: string | undefined,
  catalog: CatalogPayload | null
): string[] {
  if (!catalog) return [];
  const hit =
    (apiName && (catalog.championIndex[apiName.toLowerCase()] || catalog.championIndex[normKey(apiName)])) ||
    catalog.championIndex[unitName.toLowerCase()] ||
    catalog.championIndex[normKey(unitName)];
  return (hit?.traits ?? []).filter((t) => t !== 'Set 19');
}

export function analyzeMyCurrentBoard(params: {
  board: BuilderUnitPlacement[];
  bench: MyBoardBenchUnit[];
  looseComponents: string[];
  level: number;
  gold: number;
  hp: number;
  stage: LiveStageId;
  streak?: number;
  unlockedKeys?: string[];
  catalog: CatalogPayload | null;
  comps: OwnedMetaComp[];
  items: OwnedMetaItem[];
}): MyBoardAnalysisReport {
  const {
    board,
    bench,
    looseComponents,
    level,
    gold,
    hp,
    stage,
    streak = 0,
    unlockedKeys = [],
    catalog,
    comps,
    items,
  } = params;

  // 1. Live active traits & board composition stats
  const seenBoardKeys = new Set<string>();
  const traitCounts = new Map<string, number>();
  let boardGoldValue = 0;
  let equippedItemCount = 0;
  let frontlineCount = 0;
  let backlineCount = 0;

  for (const u of board) {
    boardGoldValue += Math.max(1, u.cost) * starMultiplier(u.stars);
    equippedItemCount += u.items.length;
    if (u.row <= 1) frontlineCount++;
    else backlineCount++;

    const key = normKey(u.unitName);
    if (!key || seenBoardKeys.has(key)) continue;
    seenBoardKeys.add(key);

    for (const tr of resolveTraits(u.unitName, u.apiName, catalog)) {
      traitCounts.set(tr, (traitCounts.get(tr) ?? 0) + 1);
    }
  }

  const activeTraits = [...traitCounts.entries()]
    .map(([name, count]) => ({
      name,
      count,
      iconUrl: catalog?.traitIndex[name.toLowerCase()]?.iconUrl || catalog?.traitIndex[normKey(name)]?.iconUrl,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));

  // 2. Board alerts (immediate practical warnings)
  const boardAlerts: string[] = [];
  if (board.length < level && board.length > 0) {
    boardAlerts.push(
      `Bạn đang ở Lv${level} nhưng mới xếp ${board.length} tướng trên sân (thiếu ${level - board.length} slot)!`
    );
  }
  if (board.length >= 3 && frontlineCount < 2) {
    boardAlerts.push(
      `Tuyến đầu đang quá mỏng (${frontlineCount} tướng ở Hàng 1–2) — nên bổ sung thêm Vệ Sĩ / Dũng Sĩ chắn sát thương.`
    );
  }
  if (board.length >= 3 && backlineCount === 0) {
    boardAlerts.push('Chưa có chủ lực tầm xa ở Hàng 3–4 — đội hình dễ bị kẹt sát thương khi giao tranh.');
  }
  if (hp <= 25 && gold >= 20) {
    boardAlerts.push(
      `CẢNH BÁO MÁU THẤP (${hp} HP, dư ${gold}G): Xả tiền nâng sao ngay vòng ${stage}, không được chết ôm vàng!`
    );
  }
  // Bench upgrade / pair hints
  const benchNames = new Set(bench.map((b) => normKey(b.unitName)));
  const sharedBenchBoard = board
    .filter((u) => benchNames.has(normKey(u.unitName)) && u.stars < 3)
    .map((u) => u.unitName);
  if (sharedBenchBoard.length > 0) {
    const uniqueShared = [...new Set(sharedBenchBoard)];
    boardAlerts.push(
      `Hàng chờ đang giữ bản chờ nâng sao của: ${uniqueShared.slice(0, 3).join(', ')} — cân nhắc roll nhẹ hoàn thành 2★/3★.`
    );
  }

  // 3. Top 3 Transition Paths (Keep / Replace / Missing diff against D1 Meta Comps)
  const craftableSlams = getCraftableSlamsLocal(looseComponents, items);
  const craftableNameSet = new Set(craftableSlams.map((s) => normKey(s.nameVi)));
  const equippedItemSet = new Set(board.flatMap((u) => u.items.map(normKey)));

  const transitionPaths: BoardTransitionPath[] = comps
    .map((comp) => {
      const compUnitMap = new Map(comp.units.map((u) => [normKey(u.name), u]));
      const keepUnits: BoardTransitionPath['keepUnits'] = [];
      const keptKeys = new Set<string>();

      for (const u of board) {
        const k = normKey(u.unitName);
        if (compUnitMap.has(k) && !keptKeys.has(k)) {
          keptKeys.add(k);
          keepUnits.push({ name: u.unitName, cost: u.cost, apiName: u.apiName, fromBench: false });
        }
      }
      for (const b of bench) {
        const k = normKey(b.unitName);
        if (compUnitMap.has(k) && !keptKeys.has(k)) {
          keptKeys.add(k);
          keepUnits.push({ name: b.unitName, cost: b.cost, apiName: b.apiName, fromBench: true });
        }
      }

      const replaceUnits = board.filter((u) => !compUnitMap.has(normKey(u.unitName)));
      const missingUnits = comp.units
        .filter((u) => !keptKeys.has(normKey(u.name)))
        .map((u) => ({ name: u.name, cost: u.cost, apiName: u.apiName }));

      const bisAll = comp.bisBuilds.flatMap((b) => b.items);
      const bisReadyItems: string[] = [];
      let equippedBisHits = 0;
      for (const itName of bisAll) {
        const k = normKey(itName);
        if (equippedItemSet.has(k)) equippedBisHits++;
        if ((craftableNameSet.has(k) || equippedItemSet.has(k)) && !bisReadyItems.includes(itName)) {
          bisReadyItems.push(itName);
        }
      }

      const unitHitScore = keepUnits.reduce((acc, k) => acc + (k.fromBench ? 11 : 17), 0);
      const itemHitScore = equippedBisHits * 14 + bisReadyItems.length * 9;
      const metaBonus = Math.max(0, (4.6 - comp.avgPlace) * 28);
      const matchScore = Math.max(30, Math.min(99, Math.round(32 + unitHitScore + itemHitScore + metaBonus)));

      return {
        comp,
        matchScore,
        keepUnits,
        replaceUnits,
        missingUnits,
        bisReadyItems,
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore || a.comp.avgPlace - b.comp.avgPlace)
    .slice(0, 3);

  const primaryMetaComp = transitionPaths[0]?.comp ?? comps[0] ?? null;
  const primaryMetaUnitKeys = new Set(
    (primaryMetaComp?.units ?? []).map((u) => normKey(u.name))
  );

  // Set 19 Unlockable Champions (32 locks) evaluation + Pool Dilution Alerts
  const unlockReport = evaluateSet19Unlocks({
    board,
    bench,
    gold,
    level,
    streak,
    stage,
    unlockedKeys,
    targetComp: board.length > 0 ? primaryMetaComp : null,
    catalog,
  });
  for (const warn of unlockReport.dilutionWarnings.slice(0, 2)) {
    boardAlerts.unshift(warn);
  }
  for (const ready of unlockReport.readyAlerts.slice(0, 2)) {
    boardAlerts.push(ready);
  }

  const unlockedKeySet = new Set<string>([
    ...unlockedKeys.map(normKey),
    ...board.map((u) => normKey(u.unitName)),
    ...bench.map((b) => normKey(b.unitName)),
  ]);
  const readyUnlockKeys = new Set<string>(unlockReport.readyWanted.map((x) => x.rule.key));

  // 4. Best +1 Spike Units across all 94 Set 19 champions (unlock-aware!)
  const maxAllowedCost = level <= 4 ? 3 : level <= 6 ? 4 : 5;
  const bestPlusOneUnits: PlusOneSpikeOption[] = (catalog?.champions ?? [])
    .filter((champ) => {
      if (champ.cost > maxAllowedCost) return false;
      const key = normKey(champ.name);
      if (seenBoardKeys.has(key)) return false;
      return (champ.traits ?? []).some((t) => t !== 'Set 19');
    })
    .map((champ) => {
      const traits = (champ.traits ?? []).filter((t) => t !== 'Set 19');
      const unlockedTraits: string[] = [];
      let synergyScore = 0;

      for (const tr of traits) {
        const cur = traitCounts.get(tr) ?? 0;
        const next = cur + 1;
        // Reward hitting classic TFT breakpoints (2, 4, 6) heavily
        if (next === 2 || next === 4 || next === 6) {
          synergyScore += next === 4 ? 32 : next === 6 ? 38 : 24;
          unlockedTraits.push(`${tr} ${cur}→${next}`);
        } else if (cur >= 1) {
          synergyScore += 10;
          unlockedTraits.push(`${tr} ${cur}→${next}`);
        }
      }

      const isFront = isTankTraits(traits);
      const balanceBonus =
        frontlineCount < 2 && isFront
          ? 18
          : backlineCount < 2 && !isFront
            ? 14
            : 4;
      const metaOverlapBonus = primaryMetaUnitKeys.has(normKey(champ.name)) ? 22 : 0;
      const benchReadyBonus = benchNames.has(normKey(champ.name)) ? 18 : 0;
      const costQuality = champ.cost * 3;

      const unlockRule = getSet19UnlockRule(champ.name);
      const isLocked = Boolean(
        unlockRule &&
          !unlockedKeySet.has(unlockRule.key) &&
          !unlockedKeySet.has(normKey(champ.name))
      );
      const isUnlockReady = Boolean(unlockRule && readyUnlockKeys.has(unlockRule.key));
      // Discount still-locked units unless their unlock condition is already READY for next shop!
      const unlockAdjust = isUnlockReady ? 16 : isLocked ? -12 : 0;

      const spikeScore =
        synergyScore + balanceBonus + metaOverlapBonus + benchReadyBonus + costQuality + unlockAdjust;

      const reasons: string[] = [];
      if (isUnlockReady && unlockRule) {
        reasons.push(`Sẵn sàng mở khóa (ra ở ô cuối Shop tới!)`);
      } else if (isLocked && unlockRule) {
        reasons.push(`🔒 Cần mở khóa: ${unlockRule.shortTag}`);
      }
      if (benchReadyBonus > 0) reasons.push('Đang sẵn trên Hàng chờ!');
      if (unlockedTraits.length > 0) reasons.push(`Kích ${unlockedTraits.slice(0, 2).join(' + ')}`);
      if (metaOverlapBonus > 0 && primaryMetaComp) {
        reasons.push(`Thuộc khung ${primaryMetaComp.nameVi}`);
      }
      if (reasons.length === 0) reasons.push(`Bổ sung ${isFront ? 'Tuyến đầu' : 'Sát thương'} ${champ.cost}G`);

      return {
        champion: champ,
        unlockedTraits,
        roleTag: isFront ? ('Tuyến đầu' as const) : ('Tuyến sau' as const),
        spikeScore,
        reason: reasons.join(' · '),
        isLocked: isLocked && !isUnlockReady,
        unlockShortTag: unlockRule?.shortTag,
      };
    })
    .sort((a, b) => b.spikeScore - a.spikeScore || b.champion.cost - a.champion.cost)
    .slice(0, 4);

  // 5. Best Item Slam Targets on YOUR current board
  const primaryBisSet = new Set(
    (primaryMetaComp?.bisBuilds ?? []).flatMap((b) => b.items.map(normKey))
  );

  const openSlotUnits = board.filter((u) => u.items.length < 3);
  const slamRecommendations: BoardSlamTargetOption[] = craftableSlams.slice(0, 4).map((item) => {
    const role = classifyItemRole(item);
    const isBisMatch = primaryBisSet.has(normKey(item.nameVi));

    // Pick best unit currently standing on the player's board to hold this item
    const scoredTargets = openSlotUnits.map((u) => {
      const traits = resolveTraits(u.unitName, u.apiName, catalog);
      const uTank = u.row <= 1 || isTankTraits(traits);
      const uAp = isApTraits(traits);
      let fit = u.cost * 6 + u.stars * 8;
      if (role === 'tank') fit += uTank ? 30 : -15;
      if (role === 'ap') fit += !uTank && uAp ? 30 : !uTank ? 12 : -10;
      if (role === 'ad') fit += !uTank && !uAp ? 30 : !uTank ? 14 : -10;
      if (role === 'flex') fit += u.row >= 2 ? 12 : 10;
      if (u.items.length > 0) fit += 8; // Prefer stacking carry/main tank up to 3 items
      return { u, fit };
    });
    scoredTargets.sort((a, b) => b.fit - a.fit);
    const targetUnit = scoredTargets[0]?.u ?? null;

    const reason = targetUnit
      ? `${isBisMatch ? 'Đồ BiS chuẩn bài · ' : ''}Lắp ngay cho ${targetUnit.unitName} (${targetUnit.stars}★, đang ${targetUnit.items.length}/3 đồ)`
      : board.length === 0
        ? 'Hãy xếp tướng của bạn lên bàn 4×7 để hệ thống chỉ định tướng cầm đồ.'
        : 'Các tướng trên sân đều đã đủ 3 đồ — giữ mảnh cho tướng Carry mới.';

    return {
      item,
      targetUnit,
      role,
      isBisMatch,
      reason,
    };
  });

  // 6. Overall Current Board Strength Score (0..100)
  const activeSynergySum = activeTraits.filter((t) => t.count >= 2).reduce((s, t) => s + t.count, 0);
  const expectedGoldByStage: Record<LiveStageId, number> = {
    '2-1': 8,
    '2-5': 14,
    '3-2': 24,
    '3-5': 32,
    '4-1': 42,
    '4-2': 56,
    '4-5': 66,
    '5-1': 76,
    '5-5': 88,
    '6-1': 96,
  };
  const goldRatio = Math.min(1.2, boardGoldValue / Math.max(8, expectedGoldByStage[stage] ?? 30));
  const balancePts = frontlineCount >= 2 && backlineCount >= 2 ? 16 : frontlineCount >= 1 && backlineCount >= 1 ? 8 : 0;
  const itemPts = Math.min(18, equippedItemCount * 3);
  const boardStrengthScore =
    board.length === 0
      ? 0
      : Math.max(
          22,
          Math.min(98, Math.round(goldRatio * 42 + Math.min(24, activeSynergySum * 3) + balancePts + itemPts))
        );

  return {
    boardStrengthScore,
    boardGoldValue,
    frontlineCount,
    backlineCount,
    equippedItemCount,
    activeTraits,
    boardAlerts,
    bestPlusOneUnits,
    slamRecommendations,
    transitionPaths,
    unlockReport,
  };
}
