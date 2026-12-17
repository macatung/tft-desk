export type MetaTier = 'S' | 'A' | 'B' | 'C' | 'D';

export type RiotPlatformRegion = 'vn2' | 'kr' | 'na1' | 'euw1' | 'sg2' | 'tw2' | 'jp1';

export type TargetClimbRank = 'PLATINUM' | 'DIAMOND' | 'MASTER' | 'GRANDMASTER' | 'CHALLENGER';

export interface ChampionAsset {
  id: string;
  name: string;
  cost: number;
  traits: string[];
  iconUrl: string;
  splashUrl: string;
}

export interface ItemAsset {
  id: string;
  name: string;
  iconUrl: string;
}

export interface TraitAsset {
  id: string;
  name: string;
  iconUrl: string;
}

export interface AugmentAsset {
  id: string;
  name: string;
  description: string;
  rarity: 'Silver' | 'Gold' | 'Prismatic';
  iconUrl: string;
}

export interface CatalogPayload {
  ddragonVersion: string;
  champions: ChampionAsset[];
  items: ItemAsset[];
  traits: TraitAsset[];
  augments: AugmentAsset[];
  championIndex: Record<string, ChampionAsset>;
  itemIndex: Record<string, ItemAsset>;
  traitIndex: Record<string, TraitAsset>;
  fetchedAt: number;
}

export interface OwnedMetaUnit {
  apiName: string;
  nameVi: string;
  cost: number;
  traits: string[];
  avgPlace: number;
  top4Rate: number;
  winRate: number;
  pickRate: number;
  gamesCount: number;
  topItems: string[];
  updatedAt: number;
}

export interface BuilderUnitPlacement {
  unitName: string;
  apiName: string;
  cost: number;
  row: number; // 0..3
  col: number; // 0..6
  stars: number; // 1..3
  items: string[];
}

export interface SavedBuildRecord {
  slug: string;
  title: string;
  authorLabel: string;
  tftSet: string;
  playstyle: string;
  board: BuilderUnitPlacement[];
  notes: string;
  aiScore: number | null;
  aiSummary: string | null;
  views: number;
  createdAt: number;
}

export interface BuilderAutoCompleteResult {
  title: string;
  playstyle: string;
  board: BuilderUnitPlacement[];
  activeTraits: Array<{ name: string; count: number }>;
  boardScore: number;
  adviceMarkdown: string;
  matchedMetaCompName: string | null;
  modelUsed: string;
  providerUsed: string;
}

export interface ExplorerQueryResult {
  comps: OwnedMetaComp[];
  units: OwnedMetaUnit[];
  items: OwnedMetaItem[];
  totalMatchedComps: number;
  totalMatchedUnits: number;
  totalMatchedItems: number;
}

export interface PatchDigestPayload {
  patch: string;
  snapshotDate: string;
  risers: Array<{ name: string; delta: number; tier: MetaTier; note: string }>;
  fallers: Array<{ name: string; delta: number; tier: MetaTier; note: string }>;
  topItems: string[];
  aiDigestMd: string;
  createdAt: number;
}

export interface CompUnitEntry {
  apiName: string;
  name: string;
  cost: number;
  starPriority?: boolean;
}

export interface CompTraitEntry {
  name: string;
  level: number;
}

export interface CompBisBuild {
  unitName: string;
  items: string[];
  avg: number;
  placeChange: number;
}

export interface CompHexPos {
  unitName: string;
  cost: number;
  row: number; // 0=Frontline .. 3=Backline
  col: number; // 0=Left .. 6=Right
}

export interface CompLevelTiming {
  level: number;
  stageRound: string;
}

export interface CompEarlyBoard {
  level: number;
  units: string[];
  avg: number;
}

export interface OwnedMetaComp {
  id: string;
  tftSet: string;
  patch: string;
  nameVi: string;
  tier: MetaTier;
  playstyle: string;
  avgPlace: number;
  top4Rate: number;
  winRate: number;
  gamesCount: number;
  units: CompUnitEntry[];
  traits: CompTraitEntry[];
  bisBuilds: CompBisBuild[];
  positioning: CompHexPos[];
  levelTimings: CompLevelTiming[];
  earlyBoards: CompEarlyBoard[];
  source: 'riot_api' | 'seed';
  updatedAt: number;
}

export interface OwnedMetaItem {
  apiName: string;
  nameVi: string;
  nameEn: string;
  tier: MetaTier;
  avgPlace: number;
  top4Rate: number;
  winRate: number;
  gamesCount: number;
  isEmblem: boolean;
  isCraftable: boolean;
  recipe: string[];
  updatedAt: number;
}

export interface PlayerMatchUnit {
  name: string;
  tier: number; // 1..3 stars
  rarity: number;
  items: string[];
}

export interface PlayerMatchRecord {
  matchId: string;
  playedAt: number;
  placement: number;
  level: number;
  goldLeft: number;
  lastRound: number;
  playersEliminated: number;
  totalDamageToPlayers: number;
  traits: Array<{ name: string; numUnits: number; style: number }>;
  units: PlayerMatchUnit[];
}

export interface PlayerRankSummary {
  riotId: string;
  region: RiotPlatformRegion;
  tier: string;
  rank: string;
  leaguePoints: number;
  wins: number;
  losses: number;
}

export interface PlayerStatsSummary {
  matchesAnalyzed: number;
  avgPlacement: number;
  top4Rate: number;
  winRate: number;
  avgLevel: number;
  avgGoldLeft: number;
  bot4Count: number;
  bot2Count: number; // 7th or 8th finishes
  highGoldBot4Count: number; // Died bottom 4 with >= 20 gold unspent
  uniquePrimaryTraits: number;
  avgItemsCompleted: number;
  favoriteTraits: Array<{ name: string; count: number; avgPlace: number }>;
  favoriteItems: Array<{ name: string; count: number; avgPlace: number }>;
}

export type ClimbPillarId =
  | 'econDiscipline'
  | 'itemEfficiency'
  | 'tempoAndLeveling'
  | 'flexibility'
  | 'capOutAbility'
  | 'lpProtection';

export interface ClimbPillarScore {
  id: ClimbPillarId;
  label: string;
  shortLabel: string;
  score: number; // 0..100
  targetScore: number; // 0..100 for chosen target rank
  currentMetric: string;
  targetMetric: string;
  verdict: 'strong' | 'on-track' | 'weak';
  tip: string;
}

export interface ClimbBenchmarkReport {
  targetRank: TargetClimbRank;
  targetRankLabel: string;
  overallScore: number; // 0..100
  estimatedClimbReadiness: string;
  pillars: ClimbPillarScore[];
  weakestPillarIds: ClimbPillarId[];
}

export interface ClimbDrill {
  id: string;
  title: string;
  pillarId: ClimbPillarId;
  metricKey: 'high_gold_bot4_pct' | 'bot2_pct' | 'avg_level' | 'unique_traits' | 'top1_conversion_pct' | 'avg_items';
  comparator: '<=' | '>=';
  targetValue: number;
  unitLabel: string;
  currentValue: number;
  passed: boolean;
  actionHint: string;
}

export interface ClimbPlanRecord {
  planKey: string;
  riotId: string;
  region: RiotPlatformRegion;
  targetRank: TargetClimbRank;
  weakestPillars: ClimbPillarId[];
  drills: ClimbDrill[];
  recommendedCompIds: string[];
  planMarkdown: string;
  modelUsed: string;
  providerUsed: string;
  updatedAt: number;
}

export interface PlayerAnalysisPayload {
  isDemoData: boolean;
  notice?: string;
  profile: PlayerRankSummary;
  summary: PlayerStatsSummary;
  benchmark: ClimbBenchmarkReport;
  matches: PlayerMatchRecord[];
  cachedAt: number;
}

export interface QuotaStatus {
  plan: 'free' | 'pro';
  usedToday: number;
  dailyLimit: number;
  remaining: number;
  resetDate: string;
  aiConfigured: boolean;
  riotApiConfigured: boolean;
  practiceVisionEnabled: boolean;
  activeProvider: string;
  activeModel: string;
}

export type LiveCoachMode = 'ranked_reference' | 'practice_vision';

export type LiveStageId =
  | '2-1'
  | '2-5'
  | '3-2'
  | '3-5'
  | '4-1'
  | '4-2'
  | '4-5'
  | '5-1'
  | '5-5'
  | '6-1';

export interface LiveTokenResponse {
  supported: boolean;
  token?: string;
  model: string;
  expiresAt?: number;
  mode: LiveCoachMode;
  systemBrief?: string;
  fallbackReason?: string;
}

export interface LiveQuickAskResult {
  answerText: string;
  answerMarkdown: string;
  suggestedCompId: string | null;
  modelUsed: string;
  providerUsed: string;
}

export type CounterPositionPreset =
  | 'default'
  | 'mirror'
  | 'spread_aoe'
  | 'anti_assassin'
  | 'focus_left'
  | 'focus_right';

export type PracticeSnapshotFocus = 'my_board' | 'scout_contested' | 'counter_position';

export interface PracticeSnapshotResult {
  analysisMarkdown: string;
  focus: PracticeSnapshotFocus;
  recommendedPreset: CounterPositionPreset | null;
  recommendedCompId: string | null;
  framesAnalyzed: number;
  modelUsed: string;
  providerUsed: string;
}

export interface MyBoardBenchUnit {
  id: string;
  unitName: string;
  apiName: string;
  cost: number;
  stars: number;
}

export interface MyBoardAdviseRequest {
  stage: LiveStageId;
  level: number;
  gold: number;
  hp: number;
  streak?: number;
  shopUnits?: string[];
  rewardSummary?: string;
  unlockSummary?: string;
  board: BuilderUnitPlacement[];
  bench: MyBoardBenchUnit[];
  looseComponents: string[];
  targetCompId?: string;
  note?: string;
  imageBase64?: string;
  sessionApiKey?: string;
}

export interface MyBoardAdviseResult {
  adviceMarkdown: string;
  recommendedCompId: string | null;
  modelUsed: string;
  providerUsed: string;
}

export interface ScanBoardRequest {
  imageBase64: string;
  mimeType?: string;
  sessionApiKey?: string;
}

export interface ScanBoardResult {
  detected: boolean;
  requiresVisionKey?: boolean;
  stage?: LiveStageId;
  level?: number;
  gold?: number;
  hp?: number;
  board: BuilderUnitPlacement[];
  bench: MyBoardBenchUnit[];
  looseComponents: string[];
  confidenceNote: string;
  modelUsed: string;
  providerUsed: string;
}

export interface RewardWeightsConfig {
  combatScale: number;
  econCompoundEarly: number;
  econCompoundMid: number;
  econCompoundLate: number;
  winStreakProtect: number;
  lossStreakBreakPenalty: number;
  hpValueHigh: number;
  hpValueMid: number;
  hpValueLow: number;
  metaSynergyBonus: number;
  itemHolderBonus: number;
  benchLockPenalty: number;
  bayesianPriorM: number;
}

export interface RewardWeightsProfile {
  patchVersion: string;
  source: 'prior' | 'meta_bayesian' | 'calibrated';
  calibratedUnits: number;
  decisionSamples: number;
  updatedAt: number;
  weights: RewardWeightsConfig;
  unitPowerModifiers: Record<string, number>;
}

export interface RewardDecisionFeedbackRequest {
  patchVersion?: string;
  stage: LiveStageId;
  streak: number;
  actionType: string;
  predictedEv: number;
  followed: boolean;
  features?: Record<string, unknown>;
}
