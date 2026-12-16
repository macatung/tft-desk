-- Patch-Adaptive Reward Engine weights & decision feedback telemetry (Phase 3)

CREATE TABLE IF NOT EXISTS reward_weights (
  patch_version TEXT PRIMARY KEY,
  weights_json TEXT NOT NULL,
  sample_count INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'prior',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reward_decisions (
  id TEXT PRIMARY KEY,
  patch_version TEXT NOT NULL,
  stage TEXT NOT NULL,
  streak INTEGER NOT NULL DEFAULT 0,
  action_type TEXT NOT NULL,
  predicted_ev REAL NOT NULL,
  followed INTEGER NOT NULL DEFAULT 1,
  features_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reward_decisions_patch_time
  ON reward_decisions(patch_version, created_at DESC);

-- Seed calibrated Patch 19.1c baseline prior weights (automatically blended with live D1 meta_units via Bayesian Shrinkage)
INSERT OR IGNORE INTO reward_weights (
  patch_version, weights_json, sample_count, source, updated_at
) VALUES (
  '19.1c',
  '{"combatScale":1.45,"econCompoundEarly":2.15,"econCompoundMid":1.45,"econCompoundLate":0.70,"winStreakProtect":3.20,"lossStreakBreakPenalty":3.80,"hpValueHigh":0.18,"hpValueMid":0.38,"hpValueLow":0.90,"metaSynergyBonus":0.85,"itemHolderBonus":1.15,"benchLockPenalty":0.22,"bayesianPriorM":30}',
  0,
  'prior',
  1765780000000
);
