import type {
  ClimbBenchmarkReport,
  ClimbDrill,
  ClimbPillarId,
  ClimbPillarScore,
  OwnedMetaComp,
  OwnedMetaItem,
  PlayerMatchRecord,
  PlayerStatsSummary,
  TargetClimbRank,
} from './types';

interface RankBaseline {
  labelVi: string;
  econTarget: number;
  itemTarget: number;
  tempoTarget: number;
  flexTarget: number;
  capTarget: number;
  lpTarget: number;
  targetAvgLevel: number;
  maxBot2Pct: number;
  maxHighGoldBot4Pct: number;
  minUniqueTraits: number;
  minTop1ConversionPct: number;
  minAvgItems: number;
}

const RANK_BASELINES: Record<TargetClimbRank, RankBaseline> = {
  PLATINUM: {
    labelVi: 'Bạch Kim (Platinum)',
    econTarget: 65,
    itemTarget: 64,
    tempoTarget: 64,
    flexTarget: 55,
    capTarget: 58,
    lpTarget: 66,
    targetAvgLevel: 7.7,
    maxBot2Pct: 24,
    maxHighGoldBot4Pct: 30,
    minUniqueTraits: 2,
    minTop1ConversionPct: 16,
    minAvgItems: 5.5,
  },
  DIAMOND: {
    labelVi: 'Kim Cương (Diamond)',
    econTarget: 74,
    itemTarget: 72,
    tempoTarget: 72,
    flexTarget: 65,
    capTarget: 66,
    lpTarget: 74,
    targetAvgLevel: 8.0,
    maxBot2Pct: 19,
    maxHighGoldBot4Pct: 20,
    minUniqueTraits: 3,
    minTop1ConversionPct: 20,
    minAvgItems: 6.2,
  },
  MASTER: {
    labelVi: 'Cao Thủ (Master)',
    econTarget: 82,
    itemTarget: 80,
    tempoTarget: 80,
    flexTarget: 74,
    capTarget: 74,
    lpTarget: 82,
    targetAvgLevel: 8.2,
    maxBot2Pct: 15,
    maxHighGoldBot4Pct: 12,
    minUniqueTraits: 3,
    minTop1ConversionPct: 24,
    minAvgItems: 6.8,
  },
  GRANDMASTER: {
    labelVi: 'Đại Cao Thủ (Grandmaster)',
    econTarget: 88,
    itemTarget: 86,
    tempoTarget: 86,
    flexTarget: 82,
    capTarget: 82,
    lpTarget: 88,
    targetAvgLevel: 8.4,
    maxBot2Pct: 12,
    maxHighGoldBot4Pct: 8,
    minUniqueTraits: 4,
    minTop1ConversionPct: 28,
    minAvgItems: 7.4,
  },
  CHALLENGER: {
    labelVi: 'Thách Đấu (Challenger)',
    econTarget: 93,
    itemTarget: 91,
    tempoTarget: 91,
    flexTarget: 88,
    capTarget: 88,
    lpTarget: 92,
    targetAvgLevel: 8.6,
    maxBot2Pct: 10,
    maxHighGoldBot4Pct: 5,
    minUniqueTraits: 4,
    minTop1ConversionPct: 32,
    minAvgItems: 7.8,
  },
};

export function normalizeTargetRank(input?: string | null): TargetClimbRank {
  const upper = (input || 'MASTER').toUpperCase() as TargetClimbRank;
  return upper in RANK_BASELINES ? upper : 'MASTER';
}

export function getTargetRankLabel(rank: TargetClimbRank): string {
  return RANK_BASELINES[rank].labelVi;
}

function clamp(val: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

function classifyVerdict(score: number, target: number): 'strong' | 'on-track' | 'weak' {
  if (score >= target) return 'strong';
  if (score >= target - 12) return 'on-track';
  return 'weak';
}

export function computeClimbBenchmark(
  summary: PlayerStatsSummary,
  matches: PlayerMatchRecord[],
  metaItems: OwnedMetaItem[],
  targetRank: TargetClimbRank = 'MASTER'
): ClimbBenchmarkReport {
  const base = RANK_BASELINES[targetRank];
  const n = Math.max(1, summary.matchesAnalyzed);

  // 1. Econ Discipline (penalize dying Bot 4 with >= 20 gold unspent)
  const highGoldBot4Pct =
    summary.bot4Count > 0
      ? Number(((summary.highGoldBot4Count / summary.bot4Count) * 100).toFixed(0))
      : 0;
  const econRaw =
    100 -
    (summary.bot4Count > 0 ? (summary.highGoldBot4Count / summary.bot4Count) * 58 : 0) -
    Math.max(0, summary.avgGoldLeft - 14) * 1.1;
  const econScore = clamp(econRaw, 18, 98);

  // 2. Item Efficiency (overlap with S/A tier Meta items + completed items per game)
  const strongItemNames = new Set(
    metaItems.filter((i) => i.tier === 'S' || i.tier === 'A').map((i) => i.nameVi.toLowerCase())
  );
  let totalItems = 0;
  let strongItems = 0;
  for (const m of matches) {
    for (const u of m.units) {
      for (const it of u.items) {
        totalItems++;
        if (strongItemNames.size === 0 || strongItemNames.has(it.toLowerCase())) {
          strongItems++;
        }
      }
    }
  }
  const strongItemPct = totalItems > 0 ? Math.round((strongItems / totalItems) * 100) : 50;
  const itemDensityBonus = Math.min(1, summary.avgItemsCompleted / 7.5) * 42;
  const itemScore = clamp(strongItemPct * 0.56 + itemDensityBonus, 22, 98);

  // 3. Tempo & Leveling
  const avgRound =
    matches.length > 0
      ? matches.reduce((s, m) => s + (m.lastRound || 30), 0) / matches.length
      : 30;
  const levelRatio = Math.min(1.08, summary.avgLevel / base.targetAvgLevel);
  const roundRatio = Math.min(1.06, avgRound / 34);
  const tempoScore = clamp(levelRatio * 55 + roundRatio * 38, 20, 98);

  // 4. Flexibility (unique primary traits across recent matches)
  const flexScore = clamp((summary.uniquePrimaryTraits / Math.max(3, base.minUniqueTraits + 0.5)) * 88, 25, 96);

  // 5. Cap-Out Ability (converting Top 4 finishes into Top 1 / Top 2)
  const top4Count = matches.filter((m) => m.placement <= 4).length;
  const top2Count = matches.filter((m) => m.placement <= 2).length;
  const top1Count = matches.filter((m) => m.placement === 1).length;
  const top1ConversionPct = top4Count > 0 ? Math.round((top1Count / top4Count) * 100) : 0;
  const top2ConversionPct = top4Count > 0 ? Math.round((top2Count / top4Count) * 100) : 0;
  const capScore = clamp(top1ConversionPct * 1.45 + top2ConversionPct * 0.62, 20, 98);

  // 6. LP Protection (Avoiding 7th & 8th finishes — biggest LP drain at Master/Challenger)
  const bot2Pct = Number(((summary.bot2Count / n) * 100).toFixed(0));
  const lpScore = clamp(100 - bot2Pct * 2.15 - Math.max(0, summary.avgPlacement - 3.8) * 10, 18, 98);

  const pillars: ClimbPillarScore[] = [
    {
      id: 'econDiscipline',
      label: 'Kinh tế & Xả tiền',
      shortLabel: 'Kinh tế',
      score: econScore,
      targetScore: base.econTarget,
      currentMetric: `${highGoldBot4Pct}% Bot4 ôm ≥20G`,
      targetMetric: `≤ ${base.maxHighGoldBot4Pct}%`,
      verdict: classifyVerdict(econScore, base.econTarget),
      tip:
        highGoldBot4Pct > base.maxHighGoldBot4Pct
          ? 'Khi máu xuống dưới 35 HP ở Stage 4, xả tiền ngay về 0–10G để tìm Carry/Tank 2★.'
          : 'Kỷ luật xả tiền cuối trận tốt, duy trì thói quen roll đúng vòng 4-2.',
    },
    {
      id: 'itemEfficiency',
      label: 'Hiệu suất Ghép đồ',
      shortLabel: 'Ghép đồ',
      score: itemScore,
      targetScore: base.itemTarget,
      currentMetric: `${summary.avgItemsCompleted} đồ/trận (${strongItemPct}% BiS)`,
      targetMetric: `≥ ${base.minAvgItems} đồ`,
      verdict: classifyVerdict(itemScore, base.itemTarget),
      tip: 'Ưu tiên slam 1 đồ công đa dụng + 1 đồ thủ ở Stage 2–3 thay vì chờ đủ 3 đồ chuẩn bị mất nhiều máu.',
    },
    {
      id: 'tempoAndLeveling',
      label: 'Nhịp Cấp & Sinh tồn',
      shortLabel: 'Nhịp cấp',
      score: tempoScore,
      targetScore: base.tempoTarget,
      currentMetric: `Lv ${summary.avgLevel} · R${Math.round(avgRound)}`,
      targetMetric: `≥ Lv ${base.targetAvgLevel}`,
      verdict: classifyVerdict(tempoScore, base.tempoTarget),
      tip: 'Giữ nhịp lên cấp chuẩn (Lv6 @ 3-2, Lv8 @ 4-2 với Fast 8) để không bị tụt tempo giữa trận.',
    },
    {
      id: 'flexibility',
      label: 'Linh hoạt Bể bài',
      shortLabel: 'Linh hoạt',
      score: flexScore,
      targetScore: base.flexTarget,
      currentMetric: `${summary.uniquePrimaryTraits} khung tộc chính`,
      targetMetric: `≥ ${base.minUniqueTraits} khung`,
      verdict: classifyVerdict(flexScore, base.flexTarget),
      tip: 'Luyện tối thiểu 3 bài tủ (1 AD, 1 AP, 1 Reroll) để xoay mượt theo mảnh đồ rơi ở vòng quái đầu.',
    },
    {
      id: 'capOutAbility',
      label: 'Chốt Hạ Top 1–2',
      shortLabel: 'Chốt Top 1',
      score: capScore,
      targetScore: base.capTarget,
      currentMetric: `${top1ConversionPct}% Top4→Top1`,
      targetMetric: `≥ ${base.minTop1ConversionPct}%`,
      verdict: classifyVerdict(capScore, base.capTarget),
      tip: 'Khi khung Lv8 đã ổn định và còn ≥40 HP, tích tiền lên Lv9 kẹp tướng 5 tiền thay vì roll cạn ở Lv8.',
    },
    {
      id: 'lpProtection',
      label: 'Chống Rơi Top 7–8',
      shortLabel: 'Né Bot 7-8',
      score: lpScore,
      targetScore: base.lpTarget,
      currentMetric: `${bot2Pct}% rơi #7–8`,
      targetMetric: `≤ ${base.maxBot2Pct}%`,
      verdict: classifyVerdict(lpScore, base.lpTarget),
      tip: 'Ở rank cao, 1 trận #8 mất điểm bằng 2 trận #2 — nhận biết sớm thế bài yếu để roll giữ Top 5–6.',
    },
  ];

  const weakestPillarIds = [...pillars]
    .sort((a, b) => a.score - a.targetScore - (b.score - b.targetScore))
    .slice(0, 2)
    .map((p) => p.id);

  const overallScore = Math.round(
    pillars.reduce((acc, p) => acc + p.score, 0) / pillars.length
  );
  const avgTarget = Math.round(
    pillars.reduce((acc, p) => acc + p.targetScore, 0) / pillars.length
  );

  const estimatedClimbReadiness =
    overallScore >= avgTarget
      ? `Đủ chỉ số bứt phá lên ${base.labelVi}`
      : overallScore >= avgTarget - 10
        ? `Rất sát ngưỡng ${base.labelVi} — chỉ cần khắc phục 2 trụ cột yếu nhất`
        : `Cần siết lại 2 lỗi cốt lõi trước khi leo ổn định lên ${base.labelVi}`;

  return {
    targetRank,
    targetRankLabel: base.labelVi,
    overallScore,
    estimatedClimbReadiness,
    pillars,
    weakestPillarIds,
  };
}

function measureDrillValue(
  metricKey: ClimbDrill['metricKey'],
  summary: PlayerStatsSummary
): number {
  const n = Math.max(1, summary.matchesAnalyzed);
  const top4Count = Math.round((summary.top4Rate / 100) * n);
  const top1Count = Math.round((summary.winRate / 100) * n);

  switch (metricKey) {
    case 'high_gold_bot4_pct':
      return summary.bot4Count > 0
        ? Math.round((summary.highGoldBot4Count / summary.bot4Count) * 100)
        : 0;
    case 'bot2_pct':
      return Math.round((summary.bot2Count / n) * 100);
    case 'avg_level':
      return summary.avgLevel;
    case 'unique_traits':
      return summary.uniquePrimaryTraits;
    case 'top1_conversion_pct':
      return top4Count > 0 ? Math.round((top1Count / top4Count) * 100) : 0;
    case 'avg_items':
      return summary.avgItemsCompleted;
  }
}

export function evaluateDrill(drill: Omit<ClimbDrill, 'currentValue' | 'passed'>, summary: PlayerStatsSummary): ClimbDrill {
  const currentValue = measureDrillValue(drill.metricKey, summary);
  const passed =
    drill.comparator === '<='
      ? currentValue <= drill.targetValue
      : currentValue >= drill.targetValue;
  return { ...drill, currentValue, passed };
}

export function buildAutoTrackedDrills(
  benchmark: ClimbBenchmarkReport,
  summary: PlayerStatsSummary
): ClimbDrill[] {
  const base = RANK_BASELINES[benchmark.targetRank];

  const templates: Record<ClimbPillarId, Omit<ClimbDrill, 'currentValue' | 'passed'>> = {
    econDiscipline: {
      id: 'drill-econ',
      title: 'Kỷ luật xả tiền chống chết non',
      pillarId: 'econDiscipline',
      metricKey: 'high_gold_bot4_pct',
      comparator: '<=',
      targetValue: base.maxHighGoldBot4Pct,
      unitLabel: '% Bot4 ôm ≥20G',
      actionHint: 'Bắt buộc roll ổn định bàn cờ ngay khi tụt dưới 35 HP ở Stage 4.',
    },
    lpProtection: {
      id: 'drill-lp',
      title: 'Khóa tỉ lệ rơi hạng #7–#8',
      pillarId: 'lpProtection',
      metricKey: 'bot2_pct',
      comparator: '<=',
      targetValue: base.maxBot2Pct,
      unitLabel: '% trận #7–8',
      actionHint: 'Gặp thế bài xấu hãy slam đồ giữ máu sớm & chơi đội hình tempo giữ Top 5–6.',
    },
    tempoAndLeveling: {
      id: 'drill-tempo',
      title: 'Đạt chuẩn nhịp cấp độ late game',
      pillarId: 'tempoAndLeveling',
      metricKey: 'avg_level',
      comparator: '>=',
      targetValue: base.targetAvgLevel,
      unitLabel: 'Lv trung bình',
      actionHint: 'Hạn chế roll ở Stage 3 khi chưa có ít nhất 2 cặp tướng 2★ quan trọng.',
    },
    flexibility: {
      id: 'drill-flex',
      title: 'Mở rộng bể bài leo rank linh hoạt',
      pillarId: 'flexibility',
      metricKey: 'unique_traits',
      comparator: '>=',
      targetValue: base.minUniqueTraits,
      unitLabel: 'khung tộc chính',
      actionHint: 'Xoay linh hoạt giữa 1 bài AD, 1 bài AP và 1 bài Reroll theo mảnh đồ Stage 2.',
    },
    capOutAbility: {
      id: 'drill-cap',
      title: 'Tăng tỉ lệ chốt Top 1 từ thế Top 4',
      pillarId: 'capOutAbility',
      metricKey: 'top1_conversion_pct',
      comparator: '>=',
      targetValue: base.minTop1ConversionPct,
      unitLabel: '% Top4→Top1',
      actionHint: 'Khi đã mạnh ở Lv8, tích vàng lên Lv9 kẹp tướng 5 tiền thay vì roll khô máu ở Lv8.',
    },
    itemEfficiency: {
      id: 'drill-items',
      title: 'Tối ưu số đồ ghép hoàn chỉnh mỗi trận',
      pillarId: 'itemEfficiency',
      metricKey: 'avg_items',
      comparator: '>=',
      targetValue: base.minAvgItems,
      unitLabel: 'đồ ghép TB/trận',
      actionHint: 'Không để dư 3+ mảnh lẻ qua Stage 3; ưu tiên 1 món thủ + 1 món công đa dụng.',
    },
  };

  // Pick 2 weakest pillars + 1 key LP/econ pillar
  const chosenIds: ClimbPillarId[] = [...benchmark.weakestPillarIds];
  for (const fallback of ['lpProtection', 'econDiscipline', 'tempoAndLeveling'] as ClimbPillarId[]) {
    if (chosenIds.length >= 3) break;
    if (!chosenIds.includes(fallback)) chosenIds.push(fallback);
  }

  return chosenIds.slice(0, 3).map((pid) => evaluateDrill(templates[pid], summary));
}

export function reEvaluateSavedDrills(
  drills: ClimbDrill[],
  summary: PlayerStatsSummary
): ClimbDrill[] {
  return drills.map((d) =>
    evaluateDrill(
      {
        id: d.id,
        title: d.title,
        pillarId: d.pillarId,
        metricKey: d.metricKey,
        comparator: d.comparator,
        targetValue: d.targetValue,
        unitLabel: d.unitLabel,
        actionHint: d.actionHint,
      },
      summary
    )
  );
}

export function pickBalancedClimbPool(comps: OwnedMetaComp[]): string[] {
  if (comps.length === 0) return [];
  const picked: OwnedMetaComp[] = [];

  const fastComp = comps.find((c) => c.playstyle.toLowerCase().includes('fast'));
  if (fastComp) picked.push(fastComp);

  const rerollComp = comps.find(
    (c) => !c.playstyle.toLowerCase().includes('fast') && !picked.some((p) => p.id === c.id)
  );
  if (rerollComp) picked.push(rerollComp);

  const apComp = comps.find(
    (c) =>
      !picked.some((p) => p.id === c.id) &&
      (/ahri|karthus|k\/da|pháp sư|ap|bùa xanh|shojin/i.test(c.nameVi) ||
        c.bisBuilds.some((b) => b.items.some((i) => /bùa xanh|shojin|găng bảo thạch|mũ phù thủy/i.test(i))))
  );
  if (apComp) picked.push(apComp);

  for (const c of comps) {
    if (picked.length >= 3) break;
    if (!picked.some((p) => p.id === c.id)) picked.push(c);
  }

  return picked.slice(0, 3).map((c) => c.id);
}
