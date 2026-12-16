import type { RewardDecisionFeedbackRequest, RewardWeightsProfile } from './types';

export const DEFAULT_REWARD_WEIGHTS: RewardWeightsProfile['weights'] = {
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

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function extractPatchCode(setLabel: string | undefined): string {
  const raw = (setLabel || '').trim();
  const match = raw.match(/Patch\s+([0-9]+\.[0-9]+[a-z]?)/i);
  if (match?.[1]) return match[1].toLowerCase();
  return '19.1c';
}

function normUnitKey(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/^da_(?:19_|18_)?/, '')
    .replace(/^tft\d*_?/, '')
    .replace(/19$/, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Loads the active Patch's Reward Weights from D1 and computes Bayesian-shrunk
 * per-unit combat power modifiers directly from `meta_units` so Day-1 patches
 * stay noise-free while Day 2+ automatically reflect buffs & nerfs.
 */
export async function getActiveRewardWeightsFromD1(
  db: D1Database,
  setLabel: string | undefined
): Promise<RewardWeightsProfile> {
  const patchVersion = extractPatchCode(setLabel);
  let weights = { ...DEFAULT_REWARD_WEIGHTS };
  let sampleCount = 0;
  let source: RewardWeightsProfile['source'] = 'prior';
  let updatedAt = Date.now();

  try {
    const row = await db
      .prepare(
        `SELECT patch_version, weights_json, sample_count, source, updated_at
         FROM reward_weights
         WHERE patch_version = ?
         LIMIT 1`
      )
      .bind(patchVersion)
      .first<{
        patch_version: string;
        weights_json: string;
        sample_count: number;
        source: string;
        updated_at: number;
      }>();

    if (row) {
      const parsed = JSON.parse(row.weights_json) as Partial<RewardWeightsProfile['weights']>;
      weights = { ...DEFAULT_REWARD_WEIGHTS, ...parsed };
      sampleCount = Number(row.sample_count) || 0;
      source =
        row.source === 'calibrated' || row.source === 'meta_bayesian' ? row.source : 'prior';
      updatedAt = Number(row.updated_at) || updatedAt;
    }
  } catch {
    // Graceful fallback to baseline prior if table isn't migrated yet
  }

  // Empirical Bayes Shrinkage per unit from live D1 meta_units (avg_place vs 4.50 neutral)
  const priorM = Math.max(10, weights.bayesianPriorM || 30);
  const unitPowerModifiers: Record<string, number> = {};
  let calibratedUnits = 0;

  try {
    const metaRows = await db
      .prepare(
        `SELECT api_name, name_vi, cost, avg_place, games_count
         FROM meta_units
         WHERE games_count > 0`
      )
      .all<{
        api_name: string;
        name_vi: string;
        cost: number;
        avg_place: number;
        games_count: number;
      }>();

    for (const u of metaRows.results ?? []) {
      const n = Math.max(0, Number(u.games_count) || 0);
      const avgPlace = Number(u.avg_place) || 4.5;
      // Lower avgPlace than 4.50 => stronger champion in this patch.
      // Empirical raw delta in [-0.35, +0.35], shrunk by n / (n + m) so small sample sizes stay near 0!
      const rawDelta = clamp((4.5 - avgPlace) * 0.45, -0.35, 0.35);
      const shrunk = Number(((n * rawDelta) / (n + priorM)).toFixed(3));
      if (Math.abs(shrunk) >= 0.01) {
        unitPowerModifiers[normUnitKey(u.name_vi)] = shrunk;
        unitPowerModifiers[normUnitKey(u.api_name)] = shrunk;
        calibratedUnits++;
      }
    }
    if (calibratedUnits > 0 && source === 'prior') {
      source = 'meta_bayesian';
    }
  } catch {
    // Ignore if meta_units unavailable
  }

  // Count recent decision telemetry samples for this patch
  try {
    const cnt = await db
      .prepare(`SELECT COUNT(*) as total FROM reward_decisions WHERE patch_version = ?`)
      .bind(patchVersion)
      .first<{ total: number }>();
    if (cnt && Number(cnt.total) > sampleCount) {
      sampleCount = Number(cnt.total);
    }
  } catch {
    // Ignore
  }

  return {
    patchVersion,
    source,
    calibratedUnits,
    decisionSamples: sampleCount,
    updatedAt,
    weights,
    unitPowerModifiers,
  };
}

export async function recordRewardDecisionFeedbackToD1(
  db: D1Database,
  setLabel: string | undefined,
  req: RewardDecisionFeedbackRequest
): Promise<{ ok: boolean; id: string; patchVersion: string }> {
  const patchVersion = req.patchVersion?.trim() || extractPatchCode(setLabel);
  const id = crypto.randomUUID();
  const now = Date.now();

  await db
    .prepare(
      `INSERT INTO reward_decisions (
         id, patch_version, stage, streak, action_type, predicted_ev, followed, features_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      patchVersion,
      req.stage.slice(0, 10),
      Math.max(-10, Math.min(10, Math.round(req.streak || 0))),
      req.actionType.slice(0, 40),
      Number(req.predictedEv || 0),
      req.followed ? 1 : 0,
      JSON.stringify(req.features ?? {}).slice(0, 2000),
      now
    )
    .run();

  return { ok: true, id, patchVersion };
}
