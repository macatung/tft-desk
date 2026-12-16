import type {
  BuilderUnitPlacement,
  CatalogPayload,
  ChampionAsset,
  LiveStageId,
  MyBoardBenchUnit,
  OwnedMetaComp,
  OwnedMetaItem,
  RewardWeightsConfig,
  RewardWeightsProfile,
} from '../types/api';
import { evaluateSet19Unlocks } from './set19Unlocks.ts';

export type RewardActionType =
  | 'HOLD'
  | 'BUY_SHOP_2STAR'
  | 'BUY_2STAR_SELL_BENCH'
  | 'BUY_PAIR'
  | 'PUSH_LEVEL';

export interface RewardBreakdown {
  combatEv: number;
  econEv: number;
  streakEv: number;
  hpEv: number;
  flexEv: number;
  unlockEv: number;
}

export interface RewardActionCandidate {
  id: string;
  actionType: RewardActionType;
  verdict: 'BUY' | 'HOLD' | 'LEVEL';
  title: string;
  subtitle: string;
  totalEv: number; // Gold-equivalent Expected Value vs HOLD (0.00G)
  breakdown: RewardBreakdown;
  goldCost: number;
  goldAfter: number;
  interestBefore: number;
  interestAfter: number;
  winProbBefore: number; // 0..100
  winProbAfter: number; // 0..100
  targetChampion?: ChampionAsset;
  copiesToBuy?: number;
  replaceBoardUnit?: BuilderUnitPlacement | null;
  sellBenchUnits?: MyBoardBenchUnit[];
  traitsGained: string[];
  traitsLost: string[];
  notes: string[];
}

export interface RewardEvaluationReport {
  patchVersion: string;
  weightsSource: RewardWeightsProfile['source'];
  calibratedUnits: number;
  baselinePower: number;
  baselineWinProb: number;
  bestAction: RewardActionCandidate;
  candidates: RewardActionCandidate[];
  compactSummary: string;
}

export const FALLBACK_REWARD_WEIGHTS: RewardWeightsConfig = {
  combatScale: 1.45,
  econCompoundEarly: 2.15,
  econCompoundMid: 1.45,
  econCompoundLate: 0.7,
  winStreakProtect: 3.2,
  lossStreakBreakPenalty: 3.8,
  hpValueHigh: 0.18,
  hpValueMid: 0.38,
  hpValueLow: 0.9,
  metaSynergyBonus: 0.85,
  itemHolderBonus: 1.15,
  benchLockPenalty: 0.22,
  bayesianPriorM: 30,
};

const STAGE_EXPECTED_POWER: Record<LiveStageId, number> = {
  '2-1': 4.3,
  '2-5': 6.8,
  '3-2': 10.6,
  '3-5': 13.0,
  '4-1': 16.5,
  '4-2': 19.6,
  '4-5': 22.8,
  '5-1': 26.2,
  '5-5': 29.8,
  '6-1': 33.2,
};

const STAGE_AVG_DAMAGE: Record<LiveStageId, number> = {
  '2-1': 5,
  '2-5': 7,
  '3-2': 9,
  '3-5': 10,
  '4-1': 12,
  '4-2': 14,
  '4-5': 15,
  '5-1': 17,
  '5-5': 19,
  '6-1': 21,
};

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

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function interestAt(gold: number): number {
  return Math.floor(Math.max(0, Math.min(50, gold)) / 10);
}

function isFrontlineTraits(traits: string[]): boolean {
  return traits.some((t) => /vệ sĩ|dũng sĩ|đấu sĩ|đồ tể|tank|bruiser|guardian|sentinel/i.test(t));
}

function isEconTrait(traitName: string): boolean {
  return /heartsteel|fortune|underground|piltover|tài lộc|vận may/i.test(traitName);
}

function baseCostPower(cost: number): number {
  if (cost <= 1) return 1.0;
  if (cost === 2) return 1.35;
  if (cost === 3) return 1.78;
  if (cost === 4) return 2.45;
  return 3.25;
}

function starMultiplier(stars: number): number {
  if (stars >= 3) return 3.6;
  if (stars === 2) return 2.25;
  return 1.0;
}

function unitSellValue(cost: number, stars: number): number {
  const c = Math.max(1, cost);
  if (stars <= 1) return c;
  if (stars === 2) return c === 1 ? 3 : c * 3 - 1;
  return c === 1 ? 9 : c * 9 - 1;
}

function resolveChampionTraits(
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

function resolveCatalogChampion(
  nameOrId: string,
  catalog: CatalogPayload | null
): ChampionAsset | null {
  if (!catalog) return null;
  return (
    catalog.championIndex[nameOrId.toLowerCase()] ||
    catalog.championIndex[normKey(nameOrId)] ||
    catalog.champions.find((c) => normKey(c.name) === normKey(nameOrId)) ||
    null
  );
}

interface BoardSnapshotEval {
  combatPower: number;
  econTraitGoldPerRound: number;
  traitCounts: Map<string, number>;
  frontlineCount: number;
  backlineCount: number;
}

function evaluateBoardSnapshot(
  board: BuilderUnitPlacement[],
  catalog: CatalogPayload | null,
  unitPowerModifiers: Record<string, number>
): BoardSnapshotEval {
  let combatPower = 0;
  let frontlineCount = 0;
  let backlineCount = 0;
  const seenKeys = new Set<string>();
  const traitCounts = new Map<string, number>();

  for (const u of board) {
    const key = normKey(u.unitName);
    const mod = unitPowerModifiers[key] ?? unitPowerModifiers[normKey(u.apiName || '')] ?? 0;
    const uPower = (baseCostPower(u.cost) + mod) * starMultiplier(u.stars);
    const itemPower = u.items.length * (0.52 + (u.stars >= 2 ? 0.14 : 0));
    combatPower += uPower + itemPower;

    const traits = resolveChampionTraits(u.unitName, u.apiName, catalog);
    const isFront = u.row <= 1 || isFrontlineTraits(traits);
    if (isFront) frontlineCount++;
    else backlineCount++;

    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);

    for (const tr of traits) {
      traitCounts.set(tr, (traitCounts.get(tr) ?? 0) + 1);
    }
  }

  let econTraitGoldPerRound = 0;
  for (const [tr, count] of traitCounts.entries()) {
    if (isEconTrait(tr) && count >= 3) {
      econTraitGoldPerRound += count >= 5 ? 3.4 : 2.1;
    }
    if (count >= 6) combatPower += 2.45;
    else if (count >= 4) combatPower += 1.35 + (count === 5 ? 0.25 : 0);
    else if (count >= 2) combatPower += 0.48 + (count === 3 ? 0.16 : 0);
  }

  // Frontline / backline stability penalties for mid/early skirmishes
  if (board.length >= 3) {
    if (frontlineCount < 2) combatPower -= 0.6;
    if (backlineCount === 0) combatPower -= 0.45;
  }

  return {
    combatPower: round2(combatPower),
    econTraitGoldPerRound,
    traitCounts,
    frontlineCount,
    backlineCount,
  };
}

function estimateWinProb(boardPower: number, stage: LiveStageId): number {
  const expected = STAGE_EXPECTED_POWER[stage] ?? 10;
  const p = 1 / (1 + Math.exp(-0.72 * (boardPower - expected)));
  return Math.max(0.05, Math.min(0.95, p));
}

function getCompoundFactor(stage: LiveStageId, w: RewardWeightsConfig): number {
  if (stage === '2-1' || stage === '2-5') return w.econCompoundEarly;
  if (stage === '3-2' || stage === '3-5') return w.econCompoundMid;
  return w.econCompoundLate;
}

function getHpWeight(hp: number, w: RewardWeightsConfig): number {
  if (hp <= 30) return w.hpValueLow;
  if (hp <= 60) return w.hpValueMid;
  return w.hpValueHigh;
}

function diffTraitBreakpoints(
  before: Map<string, number>,
  after: Map<string, number>
): { traitsGained: string[]; traitsLost: string[] } {
  const traitsGained: string[] = [];
  const traitsLost: string[] = [];
  const all = new Set([...before.keys(), ...after.keys()]);
  const tierOf = (n: number) => (n >= 6 ? 6 : n >= 4 ? 4 : n >= 2 ? 2 : 0);

  for (const tr of all) {
    const b = before.get(tr) ?? 0;
    const a = after.get(tr) ?? 0;
    if (tierOf(a) > tierOf(b)) {
      traitsGained.push(`${tr} (${a})`);
    } else if (tierOf(a) < tierOf(b)) {
      traitsLost.push(`${tr} (${b}→${a})`);
    }
  }
  return { traitsGained, traitsLost };
}

function computeStreakAndHpEv(params: {
  stage: LiveStageId;
  hp: number;
  streak: number;
  pWinBefore: number;
  pWinAfter: number;
  weights: RewardWeightsConfig;
}): { streakEv: number; hpEv: number } {
  const { stage, hp, streak, pWinBefore, pWinAfter, weights } = params;
  const deltaPWin = pWinAfter - pWinBefore;
  const isEarly = stage === '2-1' || stage === '2-5';
  const isMid = stage === '3-2' || stage === '3-5';

  let streakEv = 0;
  if (streak >= 2) {
    // Win streak: protecting +2G/+3G streak + tempo is very high EV
    const streakBoost = streak >= 4 ? 1.25 : 1.0;
    const stageMult = isEarly || isMid ? 1.15 : 0.8;
    streakEv = deltaPWin * weights.winStreakProtect * streakBoost * stageMult;
    if (deltaPWin >= 0.12) streakEv += 1.05;
  } else if (streak <= -2 && (isEarly || stage === '3-2')) {
    // Loss streak in Stage 2 / early Stage 3: accidentally winning 1 round ruins economy!
    const earlyMult = isEarly ? 1.45 : 0.9;
    const breakDanger = Math.max(0, deltaPWin);
    streakEv = -breakDanger * weights.lossStreakBreakPenalty * earlyMult;
    if (isEarly && breakDanger >= 0.1 && pWinAfter >= 0.35) {
      streakEv -= 2.25;
    }
  } else {
    // Neutral / alternating streak: mild value to start building a win streak
    streakEv = deltaPWin * (isEarly ? 0.8 : 0.55);
  }

  const stageDmg = STAGE_AVG_DAMAGE[stage] ?? 9;
  const hpWeight = getHpWeight(hp, weights);
  // Intentional Stage 2 loss streak at healthy HP discounts small HP savings
  const hpDiscount = streak <= -2 && isEarly && hp >= 65 ? 0.25 : 1.0;
  const hpEv = deltaPWin * stageDmg * hpWeight * hpDiscount;

  return {
    streakEv: round2(streakEv),
    hpEv: round2(hpEv),
  };
}

function hasCraftableSlam(looseComponents: string[], items: OwnedMetaItem[]): boolean {
  if (looseComponents.length < 2) return false;
  const counts = new Map<string, number>();
  for (const c of looseComponents) counts.set(c, (counts.get(c) ?? 0) + 1);
  return items.some((it) => {
    if (!it.isCraftable || it.recipe.length !== 2 || it.isEmblem) return false;
    const [a, b] = it.recipe;
    return a === b ? (counts.get(a) ?? 0) >= 2 : (counts.get(a) ?? 0) >= 1 && (counts.get(b) ?? 0) >= 1;
  });
}

function findMinimalBenchSellToRestoreInterest(
  bench: MyBoardBenchUnit[],
  excludeUnitKey: string,
  goldAfterBuy: number,
  targetInterestFloor: number
): MyBoardBenchUnit[] | null {
  const needed = targetInterestFloor - goldAfterBuy;
  if (needed <= 0) return [];

  const sellable = bench
    .filter((b) => normKey(b.unitName) !== excludeUnitKey)
    .map((b) => ({ unit: b, value: unitSellValue(b.cost, b.stars) }))
    .sort((a, b) => a.value - b.value || a.unit.cost - b.unit.cost);

  if (sellable.length === 0) return null;

  // Try 1 bench unit first
  const single = sellable.find((s) => s.value >= needed);
  if (single) return [single.unit];

  // Try 2 bench units
  let bestPair: { units: MyBoardBenchUnit[]; total: number } | null = null;
  for (let i = 0; i < sellable.length; i++) {
    for (let j = i + 1; j < sellable.length; j++) {
      const total = sellable[i].value + sellable[j].value;
      if (total >= needed && (!bestPair || total < bestPair.total)) {
        bestPair = { units: [sellable[i].unit, sellable[j].unit], total };
      }
    }
  }
  return bestPair ? bestPair.units : null;
}

export function evaluateShopAndBoardRewards(params: {
  stage: LiveStageId;
  level: number;
  gold: number;
  hp: number;
  streak: number; // -5..+5 (positive = win streak, negative = loss streak, 0 = mixed)
  board: BuilderUnitPlacement[];
  bench: MyBoardBenchUnit[];
  looseComponents: string[];
  shopUnits: string[]; // up to 5 champion names/ids currently in shop
  unlockedKeys?: string[];
  catalog: CatalogPayload | null;
  comps: OwnedMetaComp[];
  items: OwnedMetaItem[];
  weightsProfile?: RewardWeightsProfile | null;
}): RewardEvaluationReport {
  const {
    stage,
    level,
    gold,
    hp,
    streak,
    board,
    bench,
    looseComponents,
    shopUnits,
    unlockedKeys = [],
    catalog,
    comps,
    items,
    weightsProfile,
  } = params;

  const w = weightsProfile?.weights ?? FALLBACK_REWARD_WEIGHTS;
  const unitMods = weightsProfile?.unitPowerModifiers ?? {};
  const patchVersion = weightsProfile?.patchVersion ?? '19.1c';
  const weightsSource = weightsProfile?.source ?? 'prior';
  const calibratedUnits = weightsProfile?.calibratedUnits ?? 0;

  const baseEval = evaluateBoardSnapshot(board, catalog, unitMods);
  const pWinBefore = estimateWinProb(baseEval.combatPower, stage);
  const interestBefore = interestAt(gold);
  const compoundFactor = getCompoundFactor(stage, w);
  const canSlamNow = hasCraftableSlam(looseComponents, items);

  // Meta unit keys from top matched comps for synergy flex bonus
  const boardKeys = new Set(board.map((u) => normKey(u.unitName)));
  const topMetaKeys = new Set<string>();
  const rankedComps = [...comps]
    .sort((a, b) => {
      const hitA = a.units.filter((u) => boardKeys.has(normKey(u.name))).length;
      const hitB = b.units.filter((u) => boardKeys.has(normKey(u.name))).length;
      return hitB - hitA || a.avgPlace - b.avgPlace;
    })
    .slice(0, 2);
  for (const c of rankedComps) {
    for (const u of c.units) topMetaKeys.add(normKey(u.name));
  }
  const primaryComp = rankedComps[0] ?? null;

  // Baseline Set 19 Unlock state before action (so we can measure exact Unlock EV + Dilution delta!)
  const baseUnlocks = evaluateSet19Unlocks({
    board,
    bench,
    gold,
    level,
    streak,
    stage,
    unlockedKeys,
    targetComp: primaryComp,
    catalog,
  });
  const baseReadyWanted = new Set(baseUnlocks.readyWanted.map((x) => x.rule.key));
  const baseDilutionKeys = new Set(baseUnlocks.readyDilutionRisks.map((x) => x.rule.key));

  const computeUnlockDeltaEv = (
    nextBoard: BuilderUnitPlacement[],
    nextBench: MyBoardBenchUnit[],
    nextGold: number,
    nextLevel: number
  ): { unlockEv: number; unlockNotes: string[] } => {
    const nextUnlocks = evaluateSet19Unlocks({
      board: nextBoard,
      bench: nextBench,
      gold: nextGold,
      level: nextLevel,
      streak,
      stage,
      unlockedKeys,
      targetComp: primaryComp,
      catalog,
    });
    let ev = 0;
    const unlockNotes: string[] = [];

    for (const item of nextUnlocks.readyWanted) {
      if (!baseReadyWanted.has(item.rule.key)) {
        const bonus =
          item.rule.cost >= 5
            ? 3.2
            : item.rule.cost === 4
              ? 2.6
              : item.rule.cost === 3
                ? 2.1
                : 1.55;
        ev += bonus;
        unlockNotes.push(
          `Mở khóa ngay ${item.rule.name} (${item.rule.cost}G, +${bonus.toFixed(1)}G EV — chắc chắn ra ở ô cuối Shop tới!).`
        );
      }
    }

    const nextDilutionKeys = new Set(nextUnlocks.readyDilutionRisks.map((x) => x.rule.key));
    for (const item of nextUnlocks.readyDilutionRisks) {
      if (!baseDilutionKeys.has(item.rule.key)) {
        const pen = item.rule.cost >= 4 ? 1.2 : 0.75;
        ev -= pen;
        unlockNotes.push(
          `Cảnh báo loãng bể ${item.rule.cost}G: mở nhầm ${item.rule.name} không thuộc bài (-${pen.toFixed(1)}G EV).`
        );
      }
    }
    for (const prevRisk of baseUnlocks.readyDilutionRisks) {
      if (!nextDilutionKeys.has(prevRisk.rule.key)) {
        ev += 0.6;
        unlockNotes.push(`Tránh được mở nhầm ${prevRisk.rule.name} (+0.6G bảo vệ bể Shop).`);
      }
    }

    return { unlockEv: round2(ev), unlockNotes };
  };

  // Baseline action: HOLD (0.00G EV)
  const holdAction: RewardActionCandidate = {
    id: 'hold-baseline',
    actionType: 'HOLD',
    verdict: 'HOLD',
    title: 'Bỏ qua Shop — Giữ nguyên bàn & ôm lợi tức',
    subtitle: `Giữ ${gold}G (mốc lãi +${interestBefore}G/vòng${
      streak <= -2 ? ` · bảo toàn chuỗi thua ${streak}` : streak >= 2 ? ` · chuỗi thắng +${streak}` : ''
    })`,
    totalEv: 0,
    breakdown: { combatEv: 0, econEv: 0, streakEv: 0, hpEv: 0, flexEv: 0, unlockEv: 0 },
    goldCost: 0,
    goldAfter: gold,
    interestBefore,
    interestAfter: interestBefore,
    winProbBefore: Math.round(pWinBefore * 100),
    winProbAfter: Math.round(pWinBefore * 100),
    traitsGained: [],
    traitsLost: [],
    notes: ['Không mất vốn bán lại, giữ nguyên mốc lợi tức hiện tại.'],
  };

  const candidates: RewardActionCandidate[] = [holdAction];

  // Group Shop units by normalized key
  const shopCounts = new Map<string, { count: number; champ: ChampionAsset }>();
  for (const rawName of shopUnits) {
    const champ = resolveCatalogChampion(rawName, catalog);
    if (!champ) continue;
    const k = normKey(champ.name);
    const prev = shopCounts.get(k);
    if (prev) prev.count++;
    else shopCounts.set(k, { count: 1, champ });
  }

  for (const [champKey, { count: inShop, champ }] of shopCounts.entries()) {
    const board1Star = board.filter((u) => normKey(u.unitName) === champKey && u.stars === 1);
    const bench1Star = bench.filter((b) => normKey(b.unitName) === champKey && b.stars === 1);
    const existing1Star = board1Star.length + bench1Star.length;
    const total1StarPossible = inShop + existing1Star;
    const champTraits = (champ.traits ?? []).filter((t) => t !== 'Set 19');
    const champIsFront = isFrontlineTraits(champTraits);

    // CASE 1: Can immediately form a 2-STAR unit (e.g., 3 identical in shop, OR completing pair!)
    if (total1StarPossible >= 3) {
      const copiesToBuy = Math.max(1, 3 - existing1Star);
      const buyCost = copiesToBuy * champ.cost;

      if (gold >= buyCost) {
        // Build optimal post-upgrade board (upgrade on board / add into open slot / swap weakest unit)
        let bestNextBoard: BuilderUnitPlacement[] = board;
        let bestNextEval: BoardSnapshotEval = baseEval;
        let replacedUnit: BuilderUnitPlacement | null = null;

        if (board1Star.length > 0) {
          // Already on board: upgrade in-place to 2★ (keep its items!)
          const first = board1Star[0];
          bestNextBoard = board.map((u) =>
            u.row === first.row && u.col === first.col ? { ...u, stars: 2 } : u
          );
          bestNextEval = evaluateBoardSnapshot(bestNextBoard, catalog, unitMods);
        } else if (board.length < level) {
          // Free slot available on board!
          const placed: BuilderUnitPlacement = {
            unitName: champ.name,
            apiName: champ.id,
            cost: champ.cost,
            row: champIsFront ? 0 : 3,
            col: 3,
            stars: 2,
            items: [],
          };
          bestNextBoard = [...board, placed];
          bestNextEval = evaluateBoardSnapshot(bestNextBoard, catalog, unitMods);
        } else if (board.length > 0) {
          // Board is at cap: find the single unit whose replacement gives the strongest board!
          let bestScore = -Infinity;
          for (const candidateOut of board) {
            const nextBoard = board.map((u) =>
              u.row === candidateOut.row && u.col === candidateOut.col
                ? {
                    unitName: champ.name,
                    apiName: champ.id,
                    cost: champ.cost,
                    row: champIsFront ? 0 : 3,
                    col: u.col,
                    stars: 2,
                    items: [...candidateOut.items],
                  }
                : u
            );
            const ev = evaluateBoardSnapshot(nextBoard, catalog, unitMods);
            const composite = ev.combatPower + ev.econTraitGoldPerRound * 0.85;
            if (composite > bestScore) {
              bestScore = composite;
              bestNextBoard = nextBoard;
              bestNextEval = ev;
              replacedUnit = candidateOut;
            }
          }
        }

        const pWinAfter = estimateWinProb(bestNextEval.combatPower, stage);
        const deltaPower = bestNextEval.combatPower - baseEval.combatPower;
        const combatScaleMult = hp <= 35 ? 1.3 : stage === '2-1' || stage === '2-5' ? 1.05 : 1.15;
        const combatEv = round2(deltaPower * w.combatScale * combatScaleMult);

        // Resale loss for a 2★ unit (1G 2★ sells for full 3G -> 0G loss! 2G/3G -> 1G loss!)
        const resaleLoss = champ.cost === 1 ? 0 : 1;
        const goldAfter = gold - buyCost;
        const interestAfter = interestAt(goldAfter);
        const interestDelta = interestAfter - interestBefore;
        const econTraitDelta =
          (bestNextEval.econTraitGoldPerRound - baseEval.econTraitGoldPerRound) * 1.3;
        const { traitsGained, traitsLost } = diffTraitBreakpoints(
          baseEval.traitCounts,
          bestNextEval.traitCounts
        );
        // Early-game illiquidity penalty: locking >= 6G (>= 50% of bankroll) into a traitless, non-meta 2★ starves Stage 2 econ!
        const isEarly = stage === '2-1' || stage === '2-5';
        const isOffTraitHeavySpend =
          isEarly &&
          buyCost >= 6 &&
          gold > 0 &&
          buyCost / gold >= 0.5 &&
          traitsGained.length === 0 &&
          !topMetaKeys.has(champKey);
        const illiquidityPenalty = isOffTraitHeavySpend
          ? round2((buyCost - 3) * 0.65)
          : 0;
        const econEv = round2(
          -resaleLoss + interestDelta * compoundFactor + econTraitDelta - illiquidityPenalty
        );

        const { streakEv, hpEv } = computeStreakAndHpEv({
          stage,
          hp,
          streak,
          pWinBefore,
          pWinAfter,
          weights: w,
        });

        let flexEv = 0;
        const notes: string[] = [];
        if (topMetaKeys.has(champKey)) {
          flexEv += w.metaSynergyBonus;
          notes.push('Khớp khung đội hình Meta mục tiêu.');
        }
        if (canSlamNow || (replacedUnit && replacedUnit.items.length > 0)) {
          flexEv += w.itemHolderBonus * (champIsFront ? 0.75 : 0.65);
          notes.push(`Làm Item Holder 2★ cầm đồ tạm rất tốt.`);
        }
        if (champ.cost === 1) {
          notes.push('Tướng 1G lên 2★ bán lại thu đủ 3G (lỗ vốn 0G).');
        } else {
          notes.push(`Tướng ${champ.cost}G lên 2★ bán lại lỗ 1G tiền gốc.`);
        }
        if (illiquidityPenalty > 0) {
          notes.push(`Khóa ${buyCost}G/${gold}G ở vòng sớm vào tướng không kích hệ (phạt kẹt vốn -${illiquidityPenalty}G).`);
        }
        flexEv = round2(flexEv);

        if (traitsLost.length > 0 && deltaPower > 0) {
          notes.push(
            `Dù tắt ${traitsLost.join(', ')}, sức mạnh 2★ vẫn lời +${round2(deltaPower)} điểm giao tranh.`
          );
        }

        const { unlockEv, unlockNotes } = computeUnlockDeltaEv(
          bestNextBoard,
          bench,
          goldAfter,
          level
        );
        notes.unshift(...unlockNotes);

        const totalEv = round2(combatEv + econEv + streakEv + hpEv + flexEv + unlockEv);

        candidates.push({
          id: `buy-2star-${champKey}`,
          actionType: 'BUY_SHOP_2STAR',
          verdict: totalEv > 0 ? 'BUY' : 'HOLD',
          title: `Mua ${copiesToBuy}× ${champ.name} → Up 2★${
            replacedUnit ? ` (thay ${replacedUnit.unitName})` : ''
          }`,
          subtitle: `Tốn ${buyCost}G → còn ${goldAfter}G${
            interestDelta < 0 ? ` (tụt ${Math.abs(interestDelta)} mốc lãi)` : ' (giữ nguyên mốc lãi)'
          }`,
          totalEv,
          breakdown: { combatEv, econEv, streakEv, hpEv, flexEv, unlockEv },
          goldCost: buyCost,
          goldAfter,
          interestBefore,
          interestAfter,
          winProbBefore: Math.round(pWinBefore * 100),
          winProbAfter: Math.round(pWinAfter * 100),
          targetChampion: champ,
          copiesToBuy,
          replaceBoardUnit: replacedUnit,
          traitsGained,
          traitsLost,
          notes,
        });

        // CASE 1B (Smart Challenger Move): If buying breaks an interest floor, check if selling 1-2 unused bench units restores it!
        if (interestDelta < 0) {
          const targetFloor = interestBefore * 10;
          const sellPlan = findMinimalBenchSellToRestoreInterest(
            bench,
            champKey,
            goldAfter,
            targetFloor
          );
          if (sellPlan && sellPlan.length > 0) {
            const recovered = sellPlan.reduce((s, b) => s + unitSellValue(b.cost, b.stars), 0);
            const goldAfterSell = goldAfter + recovered;
            const interestAfterSell = interestAt(goldAfterSell);
            const newInterestDelta = interestAfterSell - interestBefore;
            const benchOpportunityLoss = sellPlan.length * 0.25;
            const econEvWithSell = round2(
              -resaleLoss + newInterestDelta * compoundFactor + econTraitDelta - benchOpportunityLoss
            );
            const totalEvWithSell = round2(
              combatEv + econEvWithSell + streakEv + hpEv + flexEv + unlockEv
            );

            candidates.push({
              id: `buy-2star-sellbench-${champKey}`,
              actionType: 'BUY_2STAR_SELL_BENCH',
              verdict: totalEvWithSell > 0 ? 'BUY' : 'HOLD',
              title: `Mua ${copiesToBuy}× ${champ.name} 2★ + Bán ${sellPlan
                .map((b) => b.unitName)
                .join(', ')} (Bench)`,
              subtitle: `Giữ trọn mốc ${targetFloor}G (${goldAfterSell}G sau bán · 0 mất lãi!)`,
              totalEv: totalEvWithSell,
              breakdown: { combatEv, econEv: econEvWithSell, streakEv, hpEv, flexEv, unlockEv },
              goldCost: buyCost - recovered,
              goldAfter: goldAfterSell,
              interestBefore,
              interestAfter: interestAfterSell,
              winProbBefore: Math.round(pWinBefore * 100),
              winProbAfter: Math.round(pWinAfter * 100),
              targetChampion: champ,
              copiesToBuy,
              replaceBoardUnit: replacedUnit,
              sellBenchUnits: sellPlan,
              traitsGained,
              traitsLost,
              notes: [
                ...notes,
                `Bán ${sellPlan.map((b) => b.unitName).join(', ')} thu lại +${recovered}G để giữ nguyên mốc lợi tức ${targetFloor}G.`,
              ],
            });
          }
        }
      }
    } else if (
      (inShop >= 2 || existing1Star === 1) &&
      gold >= champ.cost &&
      bench.length < 9
    ) {
      // CASE 2: Holding a Pair on Bench (buying 1 or 2 copies for future 2★)
      const copiesToBuy = existing1Star === 1 ? 1 : Math.min(2, inShop);
      const buyCost = copiesToBuy * champ.cost;
      if (gold >= buyCost) {
        const goldAfter = gold - buyCost;
        const interestAfter = interestAt(goldAfter);
        const interestDelta = interestAfter - interestBefore;
        const econEv = round2(interestDelta * compoundFactor - w.benchLockPenalty);
        const pairUpgradeValue =
          (topMetaKeys.has(champKey) ? 0.95 : 0.45) +
          (board1Star.length > 0 ? 0.65 : 0.25) +
          (champ.cost <= 2 && (stage === '2-1' || stage === '2-5') ? 0.35 : 0);
        const flexEv = round2(pairUpgradeValue);
        const totalEv = round2(econEv + flexEv);

        candidates.push({
          id: `buy-pair-${champKey}`,
          actionType: 'BUY_PAIR',
          verdict: totalEv > 0 ? 'BUY' : 'HOLD',
          title: `Mua ${copiesToBuy}× ${champ.name} giữ đôi trên Bench`,
          subtitle: `Tốn ${buyCost}G → còn ${goldAfter}G${
            interestDelta < 0 ? ' (tụt mốc lãi)' : ' (không tụt lãi)'
          }`,
          totalEv,
          breakdown: { combatEv: 0, econEv, streakEv: 0, hpEv: 0, flexEv, unlockEv: 0 },
          goldCost: buyCost,
          goldAfter,
          interestBefore,
          interestAfter,
          winProbBefore: Math.round(pWinBefore * 100),
          winProbAfter: Math.round(pWinBefore * 100),
          targetChampion: champ,
          copiesToBuy,
          traitsGained: [],
          traitsLost: [],
          notes: [
            board1Star.length > 0
              ? `Đang có sẵn ${champ.name} 1★ trên sân — giữ đôi để sớm lên 2★.`
              : 'Giữ đôi trên hàng chờ cho vòng kế tiếp.',
          ],
        });
      }
    }
  }

  // CASE 3: Early Push Level (+4G) to add strongest Bench unit when protecting a Win Streak
  if (level < 9 && gold >= 4 && bench.length > 0 && board.length >= level) {
    const strongestBench = [...bench].sort(
      (a, b) => b.stars - a.stars || b.cost - a.cost
    )[0];
    if (strongestBench) {
      const bTraits = resolveChampionTraits(strongestBench.unitName, strongestBench.apiName, catalog);
      const nextBoard: BuilderUnitPlacement[] = [
        ...board,
        {
          unitName: strongestBench.unitName,
          apiName: strongestBench.apiName,
          cost: strongestBench.cost,
          row: isFrontlineTraits(bTraits) ? 0 : 3,
          col: 2,
          stars: strongestBench.stars,
          items: [],
        },
      ];
      const nextEval = evaluateBoardSnapshot(nextBoard, catalog, unitMods);
      const pWinAfter = estimateWinProb(nextEval.combatPower, stage);
      const deltaPower = nextEval.combatPower - baseEval.combatPower;
      const combatEv = round2(deltaPower * w.combatScale * 0.9);
      const goldAfter = gold - 4;
      const interestAfter = interestAt(goldAfter);
      const interestDelta = interestAfter - interestBefore;
      // XP isn't lost permanently, only early liquidity/interest cost (~1.6G liquidity discount)
      const econEv = round2(-1.6 + interestDelta * compoundFactor);
      const { streakEv, hpEv } = computeStreakAndHpEv({
        stage,
        hp,
        streak,
        pWinBefore,
        pWinAfter,
        weights: w,
      });
      const { traitsGained, traitsLost } = diffTraitBreakpoints(
        baseEval.traitCounts,
        nextEval.traitCounts
      );
      const { unlockEv, unlockNotes } = computeUnlockDeltaEv(
        nextBoard,
        bench.filter((b) => b.id !== strongestBench.id),
        goldAfter,
        level + 1
      );
      const totalEv = round2(combatEv + econEv + streakEv + hpEv + unlockEv);

      if (totalEv > 0.35 || streak >= 2 || unlockEv > 0) {
        candidates.push({
          id: `push-level-${strongestBench.id}`,
          actionType: 'PUSH_LEVEL',
          verdict: totalEv > 0 ? 'LEVEL' : 'HOLD',
          title: `Đẩy lên Lv${level + 1} (-4G) thêm ${strongestBench.unitName} từ Bench`,
          subtitle: `Còn ${goldAfter}G${
            traitsGained.length > 0 ? ` · Kích ${traitsGained.join(', ')}` : ''
          }`,
          totalEv,
          breakdown: { combatEv, econEv, streakEv, hpEv, flexEv: 0, unlockEv },
          goldCost: 4,
          goldAfter,
          interestBefore,
          interestAfter,
          winProbBefore: Math.round(pWinBefore * 100),
          winProbAfter: Math.round(pWinAfter * 100),
          traitsGained,
          traitsLost,
          notes: [
            ...unlockNotes,
            streak >= 2
              ? `Đẩy cấp giữ chuỗi thắng +${streak} và ép máu lobby.`
              : `Thêm ${strongestBench.unitName} tăng +${round2(deltaPower)} sức mạnh sân.`,
          ],
        });
      }
    }
  }

  // Sort by highest totalEv (HOLD stays cleanly ranked at 0.00G!)
  candidates.sort((a, b) => b.totalEv - a.totalEv);
  const bestAction = candidates[0] ?? holdAction;

  const compactSummary =
    bestAction.actionType === 'HOLD'
      ? `Reward Engine chốt BỎ QUA (+0.0G EV, ưu tiên giữ ${gold}G & ${
          streak <= -2 ? `chuỗi thua ${streak}` : `mốc lãi +${interestBefore}G`
        })`
      : `Reward Engine chốt ${bestAction.title} (${bestAction.totalEv >= 0 ? '+' : ''}${bestAction.totalEv.toFixed(1)}G EV | Sức mạnh ${bestAction.breakdown.combatEv >= 0 ? '+' : ''}${bestAction.breakdown.combatEv}G, Kinh tế ${bestAction.breakdown.econEv >= 0 ? '+' : ''}${bestAction.breakdown.econEv}G, Chuỗi ${bestAction.breakdown.streakEv >= 0 ? '+' : ''}${bestAction.breakdown.streakEv}G)`;

  return {
    patchVersion,
    weightsSource,
    calibratedUnits,
    baselinePower: baseEval.combatPower,
    baselineWinProb: Math.round(pWinBefore * 100),
    bestAction,
    candidates: candidates.slice(0, 4),
    compactSummary,
  };
}
