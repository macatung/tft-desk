-- Tactician Desk Commercial D1 Schema (100% Riot API + CommunityDragon owned data)
-- Note: Per Riot Games TFT Policy, Augment win-rate/placement stats are intentionally NEVER stored or exposed.

CREATE TABLE IF NOT EXISTS meta_comps (
  id TEXT PRIMARY KEY,
  tft_set TEXT NOT NULL,
  patch TEXT NOT NULL,
  name_vi TEXT NOT NULL,
  tier TEXT NOT NULL,
  playstyle TEXT NOT NULL,
  avg_place REAL NOT NULL,
  top4_rate REAL NOT NULL,
  win_rate REAL NOT NULL,
  games_count INTEGER NOT NULL DEFAULT 0,
  units_json TEXT NOT NULL,
  traits_json TEXT NOT NULL,
  bis_builds_json TEXT NOT NULL,
  positioning_json TEXT NOT NULL,
  level_timings_json TEXT NOT NULL,
  early_boards_json TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'seed',
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_meta_comps_rank ON meta_comps(tier, avg_place);

CREATE TABLE IF NOT EXISTS meta_items (
  api_name TEXT PRIMARY KEY,
  name_vi TEXT NOT NULL,
  name_en TEXT NOT NULL,
  tier TEXT NOT NULL,
  avg_place REAL NOT NULL,
  top4_rate REAL NOT NULL,
  win_rate REAL NOT NULL,
  games_count INTEGER NOT NULL DEFAULT 0,
  is_emblem INTEGER NOT NULL DEFAULT 0,
  is_craftable INTEGER NOT NULL DEFAULT 1,
  recipe_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS riot_matches_raw (
  match_id TEXT PRIMARY KEY,
  region TEXT NOT NULL,
  tft_set TEXT NOT NULL,
  game_datetime INTEGER NOT NULL,
  queue_id INTEGER NOT NULL,
  participants_json TEXT NOT NULL,
  ingested_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_riot_matches_time ON riot_matches_raw(game_datetime DESC);

CREATE TABLE IF NOT EXISTS player_cache (
  cache_key TEXT PRIMARY KEY,
  region TEXT NOT NULL,
  game_name TEXT NOT NULL,
  tag_line TEXT NOT NULL,
  puuid TEXT NOT NULL,
  rank_summary_json TEXT NOT NULL,
  matches_json TEXT NOT NULL,
  cached_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_usage (
  usage_key TEXT NOT NULL,
  usage_date TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free',
  used_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (usage_key, usage_date)
);

CREATE TABLE IF NOT EXISTS sync_runs (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  matches_ingested INTEGER NOT NULL DEFAULT 0,
  comps_computed INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
