-- Personalized Top-Rank Climb Plans & Auto-Tracked Drills persisted in Cloudflare D1

CREATE TABLE IF NOT EXISTS climb_plans (
  plan_key TEXT PRIMARY KEY,
  riot_id TEXT NOT NULL,
  region TEXT NOT NULL,
  target_rank TEXT NOT NULL,
  weakest_pillars_json TEXT NOT NULL,
  drills_json TEXT NOT NULL,
  recommended_comp_ids_json TEXT NOT NULL,
  plan_markdown TEXT NOT NULL,
  model_used TEXT NOT NULL,
  provider_used TEXT NOT NULL DEFAULT 'Nội bộ',
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_climb_plans_riot ON climb_plans(riot_id, region);
