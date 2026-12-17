export type {
  AugmentAsset,
  BuilderAutoCompleteResult,
  BuilderUnitPlacement,
  CatalogPayload,
  ChampionAsset,
  ClimbBenchmarkReport,
  ClimbDrill,
  ClimbPillarId,
  ClimbPillarScore,
  ClimbPlanRecord,
  CompBisBuild,
  CompEarlyBoard,
  CompHexPos,
  CompLevelTiming,
  CompTraitEntry,
  CompUnitEntry,
  CounterPositionPreset,
  ExplorerQueryResult,
  ItemAsset,
  LiveCoachMode,
  LiveQuickAskResult,
  LiveStageId,
  LiveTokenResponse,
  MetaTier,
  MyBoardAdviseRequest,
  MyBoardAdviseResult,
  MyBoardBenchUnit,
  OwnedMetaComp,
  OwnedMetaItem,
  OwnedMetaUnit,
  PatchDigestPayload,
  PlayerAnalysisPayload,
  PlayerMatchRecord,
  PlayerMatchUnit,
  PlayerRankSummary,
  PlayerStatsSummary,
  PracticeSnapshotFocus,
  PracticeSnapshotResult,
  QuotaStatus,
  RewardDecisionFeedbackRequest,
  RewardWeightsConfig,
  RewardWeightsProfile,
  RiotPlatformRegion,
  SavedBuildRecord,
  ScanBoardRequest,
  ScanBoardResult,
  TargetClimbRank,
  TraitAsset,
} from '../../worker/types';

export type ActiveTab = 'live' | 'myboard' | 'review' | 'meta' | 'builder' | 'explorer' | 'pricing';
export type PlanMode = 'free' | 'pro';
export type ColorSchemePreference = 'system' | 'dark' | 'light';

export interface MetaApiResponse {
  setLabel: string;
  comps: import('../../worker/types').OwnedMetaComp[];
  items: import('../../worker/types').OwnedMetaItem[];
  lastSync: { source: string; createdAt: number; matchesIngested: number } | null;
  riotApiConfigured: boolean;
}

export interface StrategyMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  modelUsed?: string;
  providerUsed?: string;
  createdAt: number;
  isError?: boolean;
}

export interface SingleMatchAuditResult {
  auditMarkdown: string;
  closestCompName: string | null;
  modelUsed: string;
  providerUsed: string;
}

export interface ExplorerAiAnswerResult {
  answerMarkdown: string;
  referencedUnits: import('../../worker/types').OwnedMetaUnit[];
  referencedComps: import('../../worker/types').OwnedMetaComp[];
  referencedItems: import('../../worker/types').OwnedMetaItem[];
  modelUsed: string;
  providerUsed: string;
}
