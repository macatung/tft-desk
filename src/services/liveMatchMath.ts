import type {
  CompHexPos,
  CounterPositionPreset,
  LiveStageId,
  OwnedMetaComp,
  OwnedMetaItem,
} from '../types/api';

export const LIVE_STAGES: LiveStageId[] = [
  '2-1',
  '2-5',
  '3-2',
  '3-5',
  '4-1',
  '4-2',
  '4-5',
  '5-1',
  '5-5',
  '6-1',
];

export const BASE_COMPONENTS = [
  'Kiếm B.F.',
  'Cung Gỗ',
  'Gậy Quá Khổ',
  'Nước Mắt Nữ Thần',
  'Giáp Lưới',
  'Áo Choàng Bạc',
  'Đai Khổng Lồ',
  'Găng Đấu Tập',
] as const;

export interface StageTempoAdvice {
  stage: LiveStageId;
  targetLevel: number;
  targetGold: string;
  headline: string;
  actionBullets: string[];
  urgency: 'normal' | 'warning' | 'critical';
}

export interface InstantPivotCandidate {
  comp: OwnedMetaComp;
  matchScore: number; // 0..100
  craftableBisItems: string[];
  matchedUnits: string[];
  earlySlamItem: OwnedMetaItem | null;
  isContested: boolean;
  sharedCarryContested: boolean;
  reason: string;
}

export const COUNTER_PRESET_OPTIONS: Array<{
  id: CounterPositionPreset;
  label: string;
  shortLabel: string;
  tip: string;
}> = [
  {
    id: 'default',
    label: 'Chuẩn Meta',
    shortLabel: 'Chuẩn',
    tip: 'Bố cục chuẩn theo tỉ lệ thắng trung bình tốt nhất.',
  },
  {
    id: 'mirror',
    label: 'Lật Trái ↔ Phải',
    shortLabel: 'Lật gương',
    tip: 'Đảo góc Carry sang cánh đối diện để né khống chế hoặc bắn thẳng Carry địch.',
  },
  {
    id: 'spread_aoe',
    label: 'Tản đội hình (Né AoE)',
    shortLabel: 'Né AoE',
    tip: 'Giãn tuyến đầu và tách chủ lực hai góc để tránh ăn trọn khống chế diện rộng.',
  },
  {
    id: 'anti_assassin',
    label: 'Bo góc (Chống Sát thủ)',
    shortLabel: 'Chống Sát thủ',
    tip: 'Kéo tướng phụ xuống Hàng 3–4 bọc kín Carry góc phải, chặn tướng nhảy tuyến sau.',
  },
  {
    id: 'focus_left',
    label: 'Dồn cánh Trái',
    shortLabel: 'Dồn Trái',
    tip: 'Tập trung Tank & Carry về cánh trái để xuyên nhanh tuyến đầu mỏng bên trái địch.',
  },
  {
    id: 'focus_right',
    label: 'Dồn cánh Phải',
    shortLabel: 'Dồn Phải',
    tip: 'Tập trung Tank & Carry về cánh phải để dồn sát thương cùng phía Carry địch.',
  },
];

export interface RollOddsInput {
  level: number; // 5..9
  unitCost: number; // 1..5
  goldToSpend: number; // 2..100
  copiesOwned: number; // 0..8
  copiesOutOfPool: number; // 0..25
}

export interface RollOddsResult {
  rollsCount: number;
  shopTierPct: number;
  copiesRemainingInPool: number;
  probAtLeast1: number; // 0..100
  probAtLeast2: number; // 0..100
  probAtLeast3: number; // 0..100
  expectedGoldPerCopy: number | null;
  verdict: string;
}

// Official modern TFT shop odds by player level [cost1, cost2, cost3, cost4, cost5]
export const TFT_SHOP_ODDS_BY_LEVEL: Record<number, [number, number, number, number, number]> = {
  5: [0.45, 0.33, 0.2, 0.02, 0.0],
  6: [0.3, 0.4, 0.25, 0.05, 0.0],
  7: [0.19, 0.3, 0.4, 0.1, 0.01],
  8: [0.17, 0.24, 0.32, 0.24, 0.03],
  9: [0.15, 0.18, 0.25, 0.3, 0.12],
};

// Modern TFT bag sizes per individual champion & approximate distinct champions per cost tier
export const TFT_POOL_SIZE_BY_COST: Record<number, number> = {
  1: 30,
  2: 25,
  3: 18,
  4: 10,
  5: 9,
};

export const TFT_CHAMPIONS_PER_TIER: Record<number, number> = {
  1: 14,
  2: 13,
  3: 13,
  4: 12,
  5: 8,
};

function normStr(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function getCraftableSlams(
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

export function rankInstantPivotOptions(
  selectedComponents: string[],
  ownedUnitNames: string[],
  comps: OwnedMetaComp[],
  items: OwnedMetaItem[],
  contestedCompIds: string[] = []
): {
  craftableSlams: OwnedMetaItem[];
  topPivots: InstantPivotCandidate[];
  uncontestedPivots: InstantPivotCandidate[];
} {
  const craftableSlams = getCraftableSlams(selectedComponents, items);
  const craftableNameSet = new Set(craftableSlams.map((i) => normStr(i.nameVi)));
  const ownedNormSet = new Set(ownedUnitNames.map(normStr).filter(Boolean));
  const compSet = new Set(selectedComponents.map(normStr));
  const contestedIdSet = new Set(contestedCompIds);

  // Collect primary carries of explicitly contested comps to detect indirect overlap
  const contestedCarries = new Set<string>();
  for (const c of comps) {
    if (!contestedIdSet.has(c.id)) continue;
    const primaryCarry = c.bisBuilds[0]?.unitName || c.units[0]?.name;
    if (primaryCarry) contestedCarries.add(normStr(primaryCarry));
  }

  // Build lookup of craftable item recipes for partial component match
  const itemRecipeMap = new Map<string, string[]>();
  for (const it of items) {
    itemRecipeMap.set(normStr(it.nameVi), it.recipe.map(normStr));
  }

  const scored: InstantPivotCandidate[] = comps.map((comp) => {
    const bisItemNames = comp.bisBuilds.flatMap((b) => b.items);
    const craftableBisItems: string[] = [];
    let partialCompHits = 0;

    for (const bisName of bisItemNames) {
      const k = normStr(bisName);
      if (craftableNameSet.has(k) && !craftableBisItems.includes(bisName)) {
        craftableBisItems.push(bisName);
      } else {
        const recipe = itemRecipeMap.get(k) ?? [];
        if (recipe.some((r) => compSet.has(r))) {
          partialCompHits++;
        }
      }
    }

    const matchedUnits = comp.units
      .filter((u) => ownedNormSet.has(normStr(u.name)))
      .map((u) => u.name);

    const isContested = contestedIdSet.has(comp.id);
    const primaryCarryKey = normStr(comp.bisBuilds[0]?.unitName || comp.units[0]?.name || '');
    const sharedCarryContested = !isContested && Boolean(primaryCarryKey && contestedCarries.has(primaryCarryKey));

    // Base score combines Meta strength + instant craftable BiS + owned units - contested penalty
    const metaStrength = Math.max(0, (4.65 - comp.avgPlace) * 32);
    const bisScore = craftableBisItems.length * 22 + Math.min(3, partialCompHits) * 5;
    const unitScore = matchedUnits.length * 16;
    const contestedPenalty = isContested ? 34 : sharedCarryContested ? 14 : 0;
    const rawScore = 44 + metaStrength + bisScore + unitScore - contestedPenalty;
    const matchScore = Math.max(20, Math.min(99, Math.round(rawScore)));

    const earlySlamItem =
      craftableSlams.find((sl) =>
        craftableBisItems.some((b) => normStr(b) === normStr(sl.nameVi))
      ) ??
      craftableSlams[0] ??
      null;

    const reasons: string[] = [];
    if (isContested) {
      reasons.push('BỊ TRANH BÀI — Cân nhắc xoay hoặc roll sớm hơn địch');
    } else if (contestedIdSet.size > 0 && craftableBisItems.length > 0) {
      reasons.push(`Xoay sạch không bị tranh · Giữ nguyên ${craftableBisItems.slice(0, 2).join(' + ')}`);
    } else if (craftableBisItems.length > 0) {
      reasons.push(`Ghép ngay ${craftableBisItems.slice(0, 2).join(' + ')}`);
    }
    if (matchedUnits.length > 0) {
      reasons.push(`Đã có ${matchedUnits.slice(0, 3).join(', ')}`);
    }
    if (reasons.length === 0) {
      reasons.push(`Top 4 ${comp.top4Rate}% · ${comp.playstyle}`);
    }

    return {
      comp,
      matchScore,
      craftableBisItems,
      matchedUnits,
      earlySlamItem,
      isContested,
      sharedCarryContested,
      reason: reasons.join(' · '),
    };
  });

  scored.sort(
    (a, b) =>
      Number(a.isContested) - Number(b.isContested) ||
      b.matchScore - a.matchScore ||
      a.comp.avgPlace - b.comp.avgPlace
  );

  return {
    craftableSlams,
    topPivots: scored.slice(0, 3),
    uncontestedPivots: scored.filter((s) => !s.isContested).slice(0, 3),
  };
}

export function getStageTempoAdvice(
  stage: LiveStageId,
  level: number,
  gold: number,
  hp: number,
  activeComp: OwnedMetaComp | null
): StageTempoAdvice {
  const isReroll = Boolean(
    activeComp && !activeComp.playstyle.toLowerCase().includes('fast')
  );

  const stageSpecs: Record<
    LiveStageId,
    { fastLvl: number; rerollLvl: number; targetGold: string; fastTip: string; rerollTip: string }
  > = {
    '2-1': {
      fastLvl: 4,
      rerollLvl: 4,
      targetGold: '10G',
      fastTip: 'Lên Lv4 nếu có đôi/khung giữ chuỗi thắng, ghép sớm 1 đồ linh hoạt giữ máu.',
      rerollTip: 'Không cần lên cấp sớm nếu đánh Reroll 1–2 tiền; gom tiền chạm mốc 10G sớm.',
    },
    '2-5': {
      fastLvl: 5,
      rerollLvl: 5,
      targetGold: '20G–30G',
      fastTip: 'Lên Lv5 giữ chuỗi thắng, ưu tiên kẹp 2 tuyến đầu + 1 tướng cầm hộ đồ Carry.',
      rerollTip: 'Giữ chuỗi thắng/thua sạch, tối ưu lợi tức 20G–30G và nhặt sẵn tướng Reroll.',
    },
    '3-2': {
      fastLvl: 6,
      rerollLvl: 6,
      targetGold: '30G–50G',
      fastTip: 'Lên Lv6 ổn định bàn, chỉ roll nhẹ 1–2 lượt nếu bàn quá yếu và mất nhiều máu.',
      rerollTip: 'Đạt Lv6 và bắt đầu Slow Roll trên 50G tìm tướng chủ lực 2 tiền lên 3★.',
    },
    '3-5': {
      fastLvl: 7,
      rerollLvl: 6,
      targetGold: '40G–50G',
      fastTip: 'Giữ trên 50G tích lực cho pha xả tiền Lv8 ở 4-2; ghép đủ đồ chống chịu tuyến đầu.',
      rerollTip: 'Tiếp tục Slow Roll trên 50G ở Lv6; nếu đã có ≥6 bản Carry thì chuẩn bị xả xuống 30G.',
    },
    '4-1': {
      fastLvl: 7,
      rerollLvl: 7,
      targetGold: '40G–50G',
      fastTip: 'Chuẩn bị đủ vàng lên Lv8 + 30G roll ở 4-2; kiểm tra bàn đối thủ để né trùng Carry.',
      rerollTip: 'Hoàn thành Carry 3★ hoặc lên Lv7 kích đủ mốc tộc hệ phụ nếu đang Reroll 3 tiền.',
    },
    '4-2': {
      fastLvl: 8,
      rerollLvl: 7,
      targetGold: '20G–30G sau roll',
      fastTip: 'MỐC QUYẾT ĐỊNH FAST 8: Lên Lv8 và xả tìm khung 4 tiền 2★ (Tank + Carry chính).',
      rerollTip: 'Nếu dưới 45 HP, xả sâu xuống 10G–20G chốt xong Carry 3★ ngay ở 4-2 để ngừng mất máu.',
    },
    '4-5': {
      fastLvl: 8,
      rerollLvl: 8,
      targetGold: '20G–30G',
      fastTip: 'Ổn định xong khung Lv8 2★ thì ngừng roll, tích lại tiền lên Lv9 kẹp tướng 5 tiền.',
      rerollTip: 'Sau khi xong 3★, đẩy cấp lên Lv8 bổ sung tướng 4–5 tiền tăng trần sức mạnh.',
    },
    '5-1': {
      fastLvl: 8,
      rerollLvl: 8,
      targetGold: '10G–30G',
      fastTip: 'Nếu đã ổn định và >40 HP thì lên Lv9; nếu <30 HP xả hết tiền hoàn thiện toàn bộ 2★.',
      rerollTip: 'Tối ưu vị trí góc Carry (dùng nút Lật gương 4×7) và hoàn thiện 3 món Tank chính.',
    },
    '5-5': {
      fastLvl: 9,
      rerollLvl: 8,
      targetGold: '0G–20G',
      fastTip: 'Đẩy Lv9 kẹp tướng 5 tiền 2★ chốt Top 1–2; tuyệt đối không chết khi còn dư ≥20G.',
      rerollTip: 'Không ôm vàng ở Stage 5-5 — xả hết nâng cấp tướng 4–5 tiền hỗ trợ.',
    },
    '6-1': {
      fastLvl: 9,
      rerollLvl: 9,
      targetGold: '0G (All-in)',
      fastTip: 'Giai đoạn chốt Top 1: All-in toàn bộ vàng, đảo góc Carry liên tục theo bài nhà còn lại.',
      rerollTip: 'All-in toàn bộ vàng tìm 5 tiền 2★ và tối ưu vị trí tuyến đầu chặn sát thương.',
    },
  };

  const spec = stageSpecs[stage];
  const targetLevel = isReroll ? spec.rerollLvl : spec.fastLvl;
  const bullets: string[] = [isReroll ? spec.rerollTip : spec.fastTip];
  let urgency: 'normal' | 'warning' | 'critical' = 'normal';

  if (hp <= 25 && gold >= 20) {
    urgency = 'critical';
    bullets.unshift(
      `CẢNH BÁO MÁU THẤP (${hp} HP, dư ${gold}G): Xả ngay xuống 0G–10G để bảo vệ Top 4, tuyệt đối không chết ôm tiền!`
    );
  } else if (hp <= 40 && gold >= 30) {
    urgency = 'warning';
    bullets.unshift(
      `Máu còn ${hp} HP: Nên đẩy cấp/roll mạnh tay về 10G–20G ngay vòng ${stage} để khóa máu.`
    );
  } else if (level < targetLevel) {
    urgency = 'warning';
    bullets.push(`Đang ở Lv${level} (chậm hơn chuẩn vòng ${stage} là Lv${targetLevel}) — cân nhắc lên cấp.`);
  } else if (activeComp) {
    const bis = activeComp.bisBuilds[0];
    if (bis) {
      bullets.push(`Ưu tiên đồ chuẩn ${bis.unitName}: ${bis.items.join(' + ')}.`);
    }
  }

  return {
    stage,
    targetLevel,
    targetGold: spec.targetGold,
    headline: `Vòng ${stage} · Chuẩn ${isReroll ? 'Reroll' : 'Fast 8/9'}: Lv${targetLevel} · Mốc vàng ${spec.targetGold}`,
    actionBullets: bullets,
    urgency,
  };
}

export function calculateRollOdds(input: RollOddsInput): RollOddsResult {
  const level = Math.max(5, Math.min(9, Math.round(input.level)));
  const unitCost = Math.max(1, Math.min(5, Math.round(input.unitCost)));
  const gold = Math.max(2, Math.min(120, Math.round(input.goldToSpend)));
  const rollsCount = Math.floor(gold / 2);

  const tierOdds = TFT_SHOP_ODDS_BY_LEVEL[level]?.[unitCost - 1] ?? 0;
  const maxPoolPerChamp = TFT_POOL_SIZE_BY_COST[unitCost] ?? 10;
  const distinctInTier = TFT_CHAMPIONS_PER_TIER[unitCost] ?? 12;

  const copiesTaken = Math.max(0, input.copiesOwned + input.copiesOutOfPool);
  const copiesRemaining = Math.max(0, maxPoolPerChamp - copiesTaken);

  if (tierOdds <= 0 || copiesRemaining <= 0 || rollsCount <= 0) {
    return {
      rollsCount,
      shopTierPct: Number((tierOdds * 100).toFixed(1)),
      copiesRemainingInPool: copiesRemaining,
      probAtLeast1: 0,
      probAtLeast2: 0,
      probAtLeast3: 0,
      expectedGoldPerCopy: null,
      verdict:
        tierOdds <= 0
          ? `Ở Lv${level} chưa có tỉ lệ ra tướng ${unitCost} tiền.`
          : `Bể tướng đã cạn (còn 0 bản) — nên xoay sang chủ lực khác ngay!`,
    };
  }

  // Approximate total copies remaining in the tier bag
  const totalTierCopies = Math.max(
    copiesRemaining,
    distinctInTier * maxPoolPerChamp - copiesTaken
  );

  // Per single shop slot probability of hitting the target champion
  const pSlot = Math.min(0.95, tierOdds * (copiesRemaining / totalTierCopies));
  const totalSlots = rollsCount * 5;

  // Binomial survival function P(X >= k) across totalSlots shop slots
  const binomPmf = (n: number, k: number, p: number): number => {
    if (k < 0 || k > n) return 0;
    let logC = 0;
    for (let i = 1; i <= k; i++) {
      logC += Math.log(n - k + i) - Math.log(i);
    }
    const logProb = logC + k * Math.log(p) + (n - k) * Math.log(1 - p);
    return Math.exp(logProb);
  };

  const p0 = binomPmf(totalSlots, 0, pSlot);
  const p1 = binomPmf(totalSlots, 1, pSlot);
  const p2 = binomPmf(totalSlots, 2, pSlot);

  const probAtLeast1 = Number((Math.min(1, Math.max(0, 1 - p0)) * 100).toFixed(1));
  const probAtLeast2 =
    copiesRemaining >= 2
      ? Number((Math.min(1, Math.max(0, 1 - p0 - p1)) * 100).toFixed(1))
      : 0;
  const probAtLeast3 =
    copiesRemaining >= 3
      ? Number((Math.min(1, Math.max(0, 1 - p0 - p1 - p2)) * 100).toFixed(1))
      : 0;

  const expectedRolls = 1 / (5 * pSlot);
  const expectedGoldPerCopy = Number((expectedRolls * 2).toFixed(1));

  let verdict: string;
  if (probAtLeast1 >= 75) {
    verdict = `Rất khả thi (${probAtLeast1}% ra ≥1 bản với ${gold}G) — nên roll ngay tại Lv${level}.`;
  } else if (probAtLeast1 >= 45) {
    verdict = `Tỉ lệ trung bình (${probAtLeast1}%) — chỉ roll nếu đang có đôi chờ hoặc máu thấp.`;
  } else {
    verdict = `Tỉ lệ thấp (${probAtLeast1}%) — cân nhắc lên cấp hoặc giữ vàng trước khi xả.`;
  }

  return {
    rollsCount,
    shopTierPct: Number((tierOdds * 100).toFixed(1)),
    copiesRemainingInPool: copiesRemaining,
    probAtLeast1,
    probAtLeast2,
    probAtLeast3,
    expectedGoldPerCopy,
    verdict,
  };
}

export function mirrorCompPositioning(positioning: CompHexPos[]): CompHexPos[] {
  return positioning.map((p) => ({
    ...p,
    col: Math.max(0, Math.min(6, 6 - p.col)),
  }));
}

function assignWithoutCollision(
  units: CompHexPos[],
  slots: Array<{ row: number; col: number }>
): CompHexPos[] {
  const occupied = new Set<string>();
  const out: CompHexPos[] = [];

  const claim = (preferredRow: number, preferredCol: number): { row: number; col: number } => {
    const k = `${preferredRow}-${preferredCol}`;
    if (!occupied.has(k)) {
      occupied.add(k);
      return { row: preferredRow, col: preferredCol };
    }
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 7; c++) {
        const fk = `${r}-${c}`;
        if (!occupied.has(fk)) {
          occupied.add(fk);
          return { row: r, col: c };
        }
      }
    }
    return { row: preferredRow, col: preferredCol };
  };

  units.forEach((u, idx) => {
    const target = slots[idx] ?? { row: u.row, col: u.col };
    const pos = claim(target.row, target.col);
    out.push({ ...u, row: pos.row, col: pos.col });
  });
  return out;
}

export function applyCounterPositionPreset(
  positioning: CompHexPos[],
  preset: CounterPositionPreset
): CompHexPos[] {
  if (preset === 'default' || positioning.length === 0) {
    return positioning.map((p) => ({ ...p }));
  }
  if (preset === 'mirror') {
    return mirrorCompPositioning(positioning);
  }

  const frontline = positioning
    .filter((u) => u.row <= 1)
    .sort((a, b) => b.cost - a.cost || a.col - b.col);
  const backline = positioning
    .filter((u) => u.row >= 2)
    .sort((a, b) => b.cost - a.cost || b.col - a.col);

  if (preset === 'spread_aoe') {
    const frontSlots = [
      { row: 0, col: 0 },
      { row: 0, col: 6 },
      { row: 0, col: 3 },
      { row: 1, col: 1 },
      { row: 1, col: 5 },
      { row: 0, col: 2 },
      { row: 0, col: 4 },
    ];
    const backSlots = [
      { row: 3, col: 6 },
      { row: 3, col: 0 },
      { row: 3, col: 4 },
      { row: 3, col: 2 },
      { row: 2, col: 6 },
      { row: 2, col: 0 },
    ];
    return assignWithoutCollision(
      [...frontline, ...backline],
      [...frontSlots.slice(0, frontline.length), ...backSlots.slice(0, backline.length)]
    );
  }

  if (preset === 'anti_assassin') {
    // Pocket the main backline carry in bottom-right corner surrounded by guards
    const mainCarry = backline[0];
    const otherBack = backline.slice(1);
    const pocketTank = frontline[frontline.length - 1];
    const mainFront = frontline.length > 2 ? frontline.slice(0, -1) : frontline;

    const ordered: CompHexPos[] = [];
    const slots: Array<{ row: number; col: number }> = [];

    if (mainCarry) {
      ordered.push(mainCarry);
      slots.push({ row: 3, col: 6 });
    }
    if (frontline.length > 2 && pocketTank) {
      ordered.push(pocketTank);
      slots.push({ row: 2, col: 6 });
    }
    const guardBackSlots = [
      { row: 3, col: 5 },
      { row: 2, col: 5 },
      { row: 3, col: 4 },
      { row: 3, col: 0 },
    ];
    otherBack.forEach((u, i) => {
      ordered.push(u);
      slots.push(guardBackSlots[i] ?? { row: 3, col: Math.max(0, 4 - i) });
    });
    const frontPocketSlots = [
      { row: 0, col: 4 },
      { row: 0, col: 3 },
      { row: 0, col: 5 },
      { row: 1, col: 4 },
      { row: 0, col: 2 },
    ];
    mainFront.forEach((u, i) => {
      ordered.push(u);
      slots.push(frontPocketSlots[i] ?? { row: 0, col: i });
    });

    return assignWithoutCollision(ordered, slots);
  }

  if (preset === 'focus_left') {
    const frontSlots = [
      { row: 0, col: 1 },
      { row: 0, col: 2 },
      { row: 0, col: 0 },
      { row: 1, col: 1 },
      { row: 1, col: 2 },
    ];
    const backSlots = [
      { row: 3, col: 0 },
      { row: 3, col: 1 },
      { row: 3, col: 2 },
      { row: 2, col: 0 },
      { row: 3, col: 3 },
    ];
    return assignWithoutCollision(
      [...frontline, ...backline],
      [...frontSlots.slice(0, frontline.length), ...backSlots.slice(0, backline.length)]
    );
  }

  // focus_right
  const frontSlots = [
    { row: 0, col: 5 },
    { row: 0, col: 4 },
    { row: 0, col: 6 },
    { row: 1, col: 5 },
    { row: 1, col: 4 },
  ];
  const backSlots = [
    { row: 3, col: 6 },
    { row: 3, col: 5 },
    { row: 3, col: 4 },
    { row: 2, col: 6 },
    { row: 3, col: 3 },
  ];
  return assignWithoutCollision(
    [...frontline, ...backline],
    [...frontSlots.slice(0, frontline.length), ...backSlots.slice(0, backline.length)]
  );
}
