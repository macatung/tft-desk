import type {
  BuilderAutoCompleteResult,
  BuilderUnitPlacement,
  CatalogPayload,
  ChampionAsset,
  ClimbBenchmarkReport,
  ClimbPlanRecord,
  ColorSchemePreference,
  ExplorerAiAnswerResult,
  ExplorerQueryResult,
  ItemAsset,
  LiveCoachMode,
  LiveQuickAskResult,
  LiveStageId,
  LiveTokenResponse,
  MetaApiResponse,
  MyBoardAdviseRequest,
  MyBoardAdviseResult,
  PatchDigestPayload,
  PlanMode,
  PlayerAnalysisPayload,
  PlayerMatchRecord,
  PracticeSnapshotFocus,
  PracticeSnapshotResult,
  QuotaStatus,
  RewardDecisionFeedbackRequest,
  RewardWeightsProfile,
  RiotPlatformRegion,
  SavedBuildRecord,
  ScanBoardRequest,
  ScanBoardResult,
  SingleMatchAuditResult,
  TargetClimbRank,
  TraitAsset,
} from '../types/api';

const CLIENT_ID_KEY = 'tactician-client-id-v1';
const PLAN_KEY = 'tactician-demo-plan-v1';
const COLOR_SCHEME_KEY = 'tft-coach-color-scheme';

export function normalizeClientKey(input: string): string {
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

export function resolveChampionAsset(
  catalog: CatalogPayload | null,
  nameOrId: string
): ChampionAsset | null {
  if (!catalog || !nameOrId) return null;
  return (
    catalog.championIndex[nameOrId.toLowerCase()] ||
    catalog.championIndex[normalizeClientKey(nameOrId)] ||
    null
  );
}

export function resolveItemAsset(
  catalog: CatalogPayload | null,
  nameOrId: string
): ItemAsset | null {
  if (!catalog || !nameOrId) return null;
  return (
    catalog.itemIndex[nameOrId.toLowerCase()] ||
    catalog.itemIndex[normalizeClientKey(nameOrId)] ||
    null
  );
}

export function resolveTraitAsset(
  catalog: CatalogPayload | null,
  nameOrId: string
): TraitAsset | null {
  if (!catalog || !nameOrId) return null;
  return (
    catalog.traitIndex[nameOrId.toLowerCase()] ||
    catalog.traitIndex[normalizeClientKey(nameOrId)] ||
    null
  );
}

export function computeClientActiveTraits(
  board: BuilderUnitPlacement[],
  catalog: CatalogPayload | null
): Array<{ name: string; count: number; iconUrl?: string }> {
  const seenUnits = new Set<string>();
  const traitCounts = new Map<string, number>();

  for (const unit of board) {
    const uKey = normalizeClientKey(unit.unitName);
    if (!uKey || seenUnits.has(uKey)) continue;
    seenUnits.add(uKey);

    const asset =
      resolveChampionAsset(catalog, unit.apiName || unit.unitName) ??
      resolveChampionAsset(catalog, unit.unitName);
    for (const tr of asset?.traits ?? []) {
      if (tr === 'Set 19') continue;
      traitCounts.set(tr, (traitCounts.get(tr) ?? 0) + 1);
    }
  }

  return [...traitCounts.entries()]
    .map(([name, count]) => ({
      name,
      count,
      iconUrl: resolveTraitAsset(catalog, name)?.iconUrl,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));
}

export function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(CLIENT_ID_KEY);
    if (existing) return existing;
    const next = crypto.randomUUID();
    localStorage.setItem(CLIENT_ID_KEY, next);
    return next;
  } catch {
    return 'ephemeral-session';
  }
}

export function loadSavedPlan(): PlanMode {
  try {
    return localStorage.getItem(PLAN_KEY) === 'pro' ? 'pro' : 'free';
  } catch {
    return 'free';
  }
}

export function savePlan(plan: PlanMode): void {
  try {
    localStorage.setItem(PLAN_KEY, plan);
  } catch {
    // Ignore
  }
}

export function loadColorScheme(): ColorSchemePreference {
  try {
    const val = localStorage.getItem(COLOR_SCHEME_KEY);
    if (val === 'dark' || val === 'light') return val;
  } catch {
    // Ignore
  }
  return 'system';
}

export function applyColorScheme(pref: ColorSchemePreference): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', pref === 'system' ? 'light dark' : pref);
  }
  try {
    if (pref === 'system') localStorage.removeItem(COLOR_SCHEME_KEY);
    else localStorage.setItem(COLOR_SCHEME_KEY, pref);
  } catch {
    // Ignore
  }
}

async function apiFetch<T>(
  path: string,
  plan: PlanMode,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Client-Id', getOrCreateClientId());
  headers.set('X-Demo-Plan', plan);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Yêu cầu thất bại (HTTP ${res.status}).`);
  }
  return data;
}

export function fetchCatalog(plan: PlanMode): Promise<CatalogPayload> {
  return apiFetch<CatalogPayload>('/api/catalog?v=2', plan);
}

export function fetchOwnedMeta(plan: PlanMode): Promise<MetaApiResponse> {
  return apiFetch<MetaApiResponse>('/api/meta', plan);
}

export function fetchQuotaStatus(plan: PlanMode): Promise<QuotaStatus> {
  return apiFetch<QuotaStatus>('/api/quota', plan);
}

export function fetchPatchDigest(plan: PlanMode): Promise<{ digest: PatchDigestPayload | null }> {
  return apiFetch<{ digest: PatchDigestPayload | null }>('/api/patch-digest', plan);
}

export function queryExplorer(
  plan: PlanMode,
  filters: { search?: string; cost?: number; trait?: string; playstyle?: string }
): Promise<ExplorerQueryResult> {
  return apiFetch<ExplorerQueryResult>('/api/explorer/query', plan, {
    method: 'POST',
    body: JSON.stringify(filters),
  });
}

export function askExplorerAi(
  plan: PlanMode,
  question: string
): Promise<ExplorerAiAnswerResult & { quota: QuotaStatus }> {
  return apiFetch<ExplorerAiAnswerResult & { quota: QuotaStatus }>('/api/explorer/ask', plan, {
    method: 'POST',
    body: JSON.stringify({ question }),
  });
}

export function autoCompleteBoard(
  plan: PlanMode,
  params: {
    board: BuilderUnitPlacement[];
    targetLevel: number;
    targetRank: TargetClimbRank;
  }
): Promise<BuilderAutoCompleteResult & { quota: QuotaStatus }> {
  return apiFetch<BuilderAutoCompleteResult & { quota: QuotaStatus }>(
    '/api/builder/autocomplete',
    plan,
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
}

export function saveTeamBuild(
  plan: PlanMode,
  payload: {
    title: string;
    playstyle: string;
    board: BuilderUnitPlacement[];
    notes?: string;
    aiScore?: number | null;
    aiSummary?: string | null;
  }
): Promise<{ build: SavedBuildRecord }> {
  return apiFetch<{ build: SavedBuildRecord }>('/api/builds', plan, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loadTeamBuild(
  plan: PlanMode,
  slug: string
): Promise<{ build: SavedBuildRecord }> {
  return apiFetch<{ build: SavedBuildRecord }>(`/api/builds/${encodeURIComponent(slug)}`, plan);
}

export function requestLiveToken(
  plan: PlanMode,
  params: {
    mode: LiveCoachMode;
    stage: LiveStageId;
    activeCompId?: string;
    sessionApiKey?: string;
  }
): Promise<LiveTokenResponse & { quota: QuotaStatus }> {
  return apiFetch<LiveTokenResponse & { quota: QuotaStatus }>('/api/live/token', plan, {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function askLiveQuickLookup(
  plan: PlanMode,
  params: {
    question: string;
    mode: LiveCoachMode;
    stage: LiveStageId;
    selectedComponents: string[];
    activeCompId?: string;
  }
): Promise<LiveQuickAskResult & { quota: QuotaStatus }> {
  return apiFetch<LiveQuickAskResult & { quota: QuotaStatus }>('/api/live/quick-ask', plan, {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function analyzePracticeScreenSnapshot(
  plan: PlanMode,
  params: {
    images?: string[];
    imageBase64?: string;
    mimeType?: string;
    focus: PracticeSnapshotFocus;
    stage: LiveStageId;
    note?: string;
    activeCompId?: string;
    selectedComponents?: string[];
    contestedCompNames?: string[];
    sessionApiKey?: string;
  }
): Promise<PracticeSnapshotResult & { quota: QuotaStatus }> {
  return apiFetch<PracticeSnapshotResult & { quota: QuotaStatus }>(
    '/api/live/practice-snapshot',
    plan,
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
}

export function adviseMyBoardApi(
  plan: PlanMode,
  payload: MyBoardAdviseRequest
): Promise<MyBoardAdviseResult & { quota: QuotaStatus }> {
  return apiFetch<MyBoardAdviseResult & { quota: QuotaStatus }>('/api/my-board/advise', plan, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function scanBoardScreenshotApi(
  plan: PlanMode,
  payload: ScanBoardRequest
): Promise<ScanBoardResult & { quota: QuotaStatus }> {
  return apiFetch<ScanBoardResult & { quota: QuotaStatus }>('/api/my-board/scan-board', plan, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchRewardWeights(plan: PlanMode): Promise<RewardWeightsProfile> {
  return apiFetch<RewardWeightsProfile>('/api/reward/weights', plan);
}

export function sendRewardFeedback(
  plan: PlanMode,
  payload: RewardDecisionFeedbackRequest
): Promise<{ ok: boolean; id: string; patchVersion: string }> {
  return apiFetch('/api/reward/feedback', plan, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function lookupPlayerMatches(
  plan: PlanMode,
  params: {
    riotId: string;
    region: RiotPlatformRegion;
    targetRank?: TargetClimbRank;
    demo?: boolean;
  }
): Promise<PlayerAnalysisPayload> {
  return apiFetch<PlayerAnalysisPayload>('/api/player/lookup', plan, {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function requestAiMatchReview(
  plan: PlanMode,
  analysis: PlayerAnalysisPayload
): Promise<{
  reviewMarkdown: string;
  modelUsed: string;
  providerUsed: string;
  quota: QuotaStatus;
}> {
  return apiFetch('/api/player/review', plan, {
    method: 'POST',
    body: JSON.stringify({ analysis }),
  });
}

export function loadSavedClimbPlan(
  plan: PlanMode,
  analysis: PlayerAnalysisPayload,
  targetRank: TargetClimbRank
): Promise<{ plan: ClimbPlanRecord | null }> {
  return apiFetch('/api/player/climb-plan/load', plan, {
    method: 'POST',
    body: JSON.stringify({ analysis, targetRank }),
  });
}

export function generateClimbPlan(
  plan: PlanMode,
  analysis: PlayerAnalysisPayload,
  targetRank: TargetClimbRank
): Promise<{
  plan: ClimbPlanRecord;
  benchmark: ClimbBenchmarkReport;
  quota: QuotaStatus;
}> {
  return apiFetch('/api/player/climb-plan', plan, {
    method: 'POST',
    body: JSON.stringify({ analysis, targetRank }),
  });
}

export function requestSingleMatchAudit(
  plan: PlanMode,
  match: PlayerMatchRecord,
  targetRank: TargetClimbRank
): Promise<SingleMatchAuditResult & { quota: QuotaStatus }> {
  return apiFetch('/api/player/match-audit', plan, {
    method: 'POST',
    body: JSON.stringify({ match, targetRank }),
  });
}

export function askStrategyCoach(
  plan: PlanMode,
  params: {
    question: string;
    selectedComponents: string[];
    selectedCompId?: string;
    targetRank?: TargetClimbRank;
  }
): Promise<{
  answerMarkdown: string;
  modelUsed: string;
  providerUsed: string;
  quota: QuotaStatus;
}> {
  return apiFetch('/api/coach/ask', plan, {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function triggerAdminRiotSync(
  plan: PlanMode,
  adminSecret?: string
): Promise<{ ok: boolean; matchesIngested: number; compsComputed: number; message: string }> {
  const headers: Record<string, string> = {};
  if (adminSecret?.trim()) {
    headers['X-Admin-Secret'] = adminSecret.trim();
  }
  return apiFetch('/api/admin/sync', plan, {
    method: 'POST',
    headers,
  });
}
