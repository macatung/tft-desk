import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Compass, History, Layers, LayoutGrid, Radio } from 'lucide-react';
import { ChampionInfoDialog } from './components/ChampionInfoDialog';
import { DataExplorerView, type ExplorerSubTab } from './components/DataExplorerView';
import { LiveCoachView } from './components/LiveCoachView';
import { MatchCoachView } from './components/MatchCoachView';
import { MetaExplorerView } from './components/MetaExplorerView';
import { MyBoardView } from './components/MyBoardView';
import { PricingView } from './components/PricingView';
import { TeamBuilderView } from './components/TeamBuilderView';
import {
  applyColorScheme,
  askStrategyCoach,
  fetchCatalog,
  fetchOwnedMeta,
  fetchPatchDigest,
  fetchQuotaStatus,
  generateClimbPlan,
  loadColorScheme,
  loadSavedClimbPlan,
  loadSavedPlan,
  loadTeamBuild,
  lookupPlayerMatches,
  normalizeClientKey,
  requestAiMatchReview,
  requestSingleMatchAudit,
  savePlan,
  triggerAdminRiotSync,
} from './services/apiClient';
import type {
  ActiveTab,
  BuilderUnitPlacement,
  CatalogPayload,
  ClimbPlanRecord,
  ColorSchemePreference,
  LiveStageId,
  MetaApiResponse,
  OwnedMetaComp,
  PatchDigestPayload,
  PlanMode,
  PlayerAnalysisPayload,
  PlayerMatchRecord,
  QuotaStatus,
  RiotPlatformRegion,
  SavedBuildRecord,
  SingleMatchAuditResult,
  StrategyMessage,
  TargetClimbRank,
} from './types/api';

function compToBuilderSeed(comp: OwnedMetaComp): SavedBuildRecord {
  const posMap = new Map(comp.positioning.map((p) => [normalizeClientKey(p.unitName), p]));
  const bisMap = new Map(comp.bisBuilds.map((b) => [normalizeClientKey(b.unitName), b.items]));
  const occupied = new Set<string>();

  const board: BuilderUnitPlacement[] = comp.units.map((u, idx) => {
    const key = normalizeClientKey(u.name);
    const ideal = posMap.get(key);
    let row = ideal?.row ?? (idx < 4 ? 0 : 3);
    let col = ideal?.col ?? Math.min(6, idx % 7);
    while (occupied.has(`${row}-${col}`)) {
      col = (col + 1) % 7;
      if (col === 0) row = (row + 1) % 4;
    }
    occupied.add(`${row}-${col}`);

    return {
      unitName: u.name,
      apiName: u.apiName,
      cost: u.cost,
      row,
      col,
      stars: u.starPriority ? 3 : 2,
      items: (bisMap.get(key) ?? []).slice(0, 3),
    };
  });

  return {
    slug: `meta-${comp.id}`,
    title: comp.nameVi,
    authorLabel: 'Meta D1',
    tftSet: comp.tftSet,
    playstyle: comp.playstyle,
    board,
    notes: '',
    aiScore: null,
    aiSummary: null,
    views: 0,
    createdAt: Date.now(),
  };
}

export function App() {
  // Default focus: In-Game Realtime Coach Support ("live")
  const [tab, setTab] = useState<ActiveTab>('live');
  const [explorerSubTab, setExplorerSubTab] = useState<ExplorerSubTab>('units');
  const [plan, setPlan] = useState<PlanMode>(() => loadSavedPlan());
  const [colorScheme, setColorScheme] = useState<ColorSchemePreference>(() => loadColorScheme());
  const [targetRank, setTargetRank] = useState<TargetClimbRank>('MASTER');

  const [catalog, setCatalog] = useState<CatalogPayload | null>(null);
  const [meta, setMeta] = useState<MetaApiResponse | null>(null);
  const [patchDigest, setPatchDigest] = useState<PatchDigestPayload | null>(null);
  const [metaLoading, setMetaLoading] = useState(true);
  const [syncingRiot, setSyncingRiot] = useState(false);
  const [quota, setQuota] = useState<QuotaStatus | null>(null);
  const [metaSelectedCompId, setMetaSelectedCompId] = useState<string | null>(null);

  // Persistent Live Match HUD state (preserved across tab switches!)
  const [liveActiveCompId, setLiveActiveCompId] = useState<string | null>(null);
  const [liveStage, setLiveStage] = useState<LiveStageId>('3-2');
  const [liveSelectedComponents, setLiveSelectedComponents] = useState<string[]>([
    'Cung Gỗ',
    'Kiếm B.F.',
  ]);
  const [liveCheckedUnits, setLiveCheckedUnits] = useState<string[]>([]);

  // Team Builder shared/seeded build state
  const [builderSeedBuild, setBuilderSeedBuild] = useState<SavedBuildRecord | null>(null);

  // Champion Inspector Dialog
  const [inspectChampionName, setInspectChampionName] = useState<string | null>(null);

  // Post-Game Riot ID Coach & Top-Rank Climb state
  const [playerAnalysis, setPlayerAnalysis] = useState<PlayerAnalysisPayload | null>(null);
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [reviewMarkdown, setReviewMarkdown] = useState<string | null>(null);
  const [reviewMeta, setReviewMeta] = useState<{ modelUsed: string; providerUsed: string } | null>(
    null
  );
  const [loadingReview, setLoadingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const [climbPlan, setClimbPlan] = useState<ClimbPlanRecord | null>(null);
  const [loadingClimbPlan, setLoadingClimbPlan] = useState(false);
  const [climbPlanError, setClimbPlanError] = useState<string | null>(null);

  const [matchAudits, setMatchAudits] = useState<Record<string, SingleMatchAuditResult>>({});
  const [auditingMatchId, setAuditingMatchId] = useState<string | null>(null);

  // Item Forge & Pre-game Strategy Coach state
  const [focusedComp, setFocusedComp] = useState<OwnedMetaComp | null>(null);
  const [strategyMessages, setStrategyMessages] = useState<StrategyMessage[]>([]);
  const [loadingAsk, setLoadingAsk] = useState(false);

  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 4200);
  }, []);

  useEffect(() => {
    applyColorScheme(colorScheme);
  }, [colorScheme]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'tft-coach-color-scheme') {
        const val = e.newValue;
        setColorScheme(val === 'dark' || val === 'light' ? val : 'system');
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const refreshBackendData = useCallback(
    async (activePlan: PlanMode) => {
      setMetaLoading(true);
      try {
        const [metaRes, quotaRes, catalogRes, digestRes] = await Promise.allSettled([
          fetchOwnedMeta(activePlan),
          fetchQuotaStatus(activePlan),
          fetchCatalog(activePlan),
          fetchPatchDigest(activePlan),
        ]);

        if (metaRes.status === 'fulfilled') setMeta(metaRes.value);
        if (quotaRes.status === 'fulfilled') setQuota(quotaRes.value);
        if (catalogRes.status === 'fulfilled') setCatalog(catalogRes.value);
        if (digestRes.status === 'fulfilled') setPatchDigest(digestRes.value.digest);

        if (metaRes.status === 'rejected') {
          const reason = metaRes.reason;
          showToast(reason instanceof Error ? reason.message : 'Không thể kết nối Worker API.');
        }
      } finally {
        setMetaLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void refreshBackendData(plan);
  }, [plan, refreshBackendData]);

  // Deep-link loader: ?build=<slug> -> Team Builder, ?view=my-board -> My Board Tracker!
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view')?.trim().toLowerCase();
    if (viewParam === 'my-board' || viewParam === 'myboard') {
      setTab('myboard');
    }

    const buildSlug = params.get('build')?.trim();
    if (!buildSlug) return;

    void (async () => {
      try {
        const { build } = await loadTeamBuild(plan, buildSlug);
        setBuilderSeedBuild(build);
        setTab('builder');
        showToast(`Đã tải đội hình chia sẻ "${build.title}" từ Cloudflare D1.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Không tìm thấy mã đội hình chia sẻ.');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load demo player profile automatically on first visit
  useEffect(() => {
    void (async () => {
      try {
        const demo = await lookupPlayerMatches(plan, {
          riotId: 'TacticianVN#VN2',
          region: 'vn2',
          targetRank,
          demo: true,
        });
        setPlayerAnalysis(demo);
      } catch {
        // Ignore on initial boot
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-load persisted D1 climb plan whenever player analysis or targetRank changes
  useEffect(() => {
    if (!playerAnalysis) {
      setClimbPlan(null);
      return;
    }
    let cancelled = false;
    loadSavedClimbPlan(plan, playerAnalysis, targetRank)
      .then((res) => {
        if (!cancelled) setClimbPlan(res.plan);
      })
      .catch(() => {
        if (!cancelled) setClimbPlan(null);
      });
    return () => {
      cancelled = true;
    };
  }, [plan, playerAnalysis, targetRank]);

  const handlePlanChange = useCallback(
    (nextPlan: PlanMode) => {
      setPlan(nextPlan);
      savePlan(nextPlan);
      showToast(
        nextPlan === 'pro'
          ? 'Đã bật chế độ xem thử Tactician Pro (tắt quảng cáo · 100 lượt AI/ngày).'
          : 'Đã chuyển về chế độ Miễn phí (Free có Ads · 5 lượt AI/ngày).'
      );
    },
    [showToast]
  );

  const handleLookup = useCallback(
    async (riotId: string, region: RiotPlatformRegion, demo = false) => {
      setLoadingLookup(true);
      setLookupError(null);
      setReviewMarkdown(null);
      setReviewError(null);
      setMatchAudits({});
      try {
        const data = await lookupPlayerMatches(plan, {
          riotId,
          region,
          targetRank,
          demo,
        });
        setPlayerAnalysis(data);
      } catch (err) {
        setLookupError(err instanceof Error ? err.message : 'Tra cứu thất bại.');
      } finally {
        setLoadingLookup(false);
      }
    },
    [plan, targetRank]
  );

  const handleTargetRankChange = useCallback(
    async (nextRank: TargetClimbRank) => {
      setTargetRank(nextRank);
      if (playerAnalysis) {
        try {
          const updated = await lookupPlayerMatches(plan, {
            riotId: playerAnalysis.profile.riotId,
            region: playerAnalysis.profile.region,
            targetRank: nextRank,
            demo: playerAnalysis.isDemoData,
          });
          setPlayerAnalysis(updated);
        } catch {
          // Keep current state
        }
      }
    },
    [plan, playerAnalysis]
  );

  const handleRequestAiReview = useCallback(async () => {
    if (!playerAnalysis) return;
    setLoadingReview(true);
    setReviewError(null);
    try {
      const res = await requestAiMatchReview(plan, playerAnalysis);
      setReviewMarkdown(res.reviewMarkdown);
      setReviewMeta({ modelUsed: res.modelUsed, providerUsed: res.providerUsed });
      setQuota(res.quota);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Không thể tạo phân tích AI.');
    } finally {
      setLoadingReview(false);
    }
  }, [plan, playerAnalysis]);

  const handleGenerateClimbPlan = useCallback(async () => {
    if (!playerAnalysis) return;
    setLoadingClimbPlan(true);
    setClimbPlanError(null);
    try {
      const res = await generateClimbPlan(plan, playerAnalysis, targetRank);
      setClimbPlan(res.plan);
      setPlayerAnalysis((prev) => (prev ? { ...prev, benchmark: res.benchmark } : prev));
      setQuota(res.quota);
      showToast(`Đã lập và lưu Giáo án Leo ${res.benchmark.targetRankLabel} vào D1.`);
    } catch (err) {
      setClimbPlanError(err instanceof Error ? err.message : 'Không thể lập giáo án.');
    } finally {
      setLoadingClimbPlan(false);
    }
  }, [plan, playerAnalysis, targetRank, showToast]);

  const handleAuditSingleMatch = useCallback(
    async (match: PlayerMatchRecord) => {
      setAuditingMatchId(match.matchId);
      try {
        const res = await requestSingleMatchAudit(plan, match, targetRank);
        setMatchAudits((prev) => ({
          ...prev,
          [match.matchId]: {
            auditMarkdown: res.auditMarkdown,
            closestCompName: res.closestCompName,
            modelUsed: res.modelUsed,
            providerUsed: res.providerUsed,
          },
        }));
        setQuota(res.quota);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Không thể mổ xẻ trận đấu này.');
      } finally {
        setAuditingMatchId(null);
      }
    },
    [plan, targetRank, showToast]
  );

  const handleAskStrategy = useCallback(
    async (question: string, selectedComponents: string[], compId?: string) => {
      const userId = crypto.randomUUID();
      setStrategyMessages((prev) => [
        ...prev,
        { id: userId, role: 'user', text: question, createdAt: Date.now() },
      ]);
      setLoadingAsk(true);

      try {
        const res = await askStrategyCoach(plan, {
          question,
          selectedComponents,
          selectedCompId: compId,
          targetRank,
        });
        setQuota(res.quota);
        setStrategyMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: 'assistant',
            text: res.answerMarkdown,
            modelUsed: res.modelUsed,
            providerUsed: res.providerUsed,
            createdAt: Date.now(),
          },
        ]);
      } catch (err) {
        setStrategyMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: 'assistant',
            text: err instanceof Error ? err.message : 'Không thể gọi AI Coach.',
            createdAt: Date.now(),
            isError: true,
          },
        ]);
      } finally {
        setLoadingAsk(false);
      }
    },
    [plan, targetRank]
  );

  const handleSyncAdmin = useCallback(async () => {
    setSyncingRiot(true);
    try {
      const res = await triggerAdminRiotSync(plan);
      showToast(res.message);
      await refreshBackendData(plan);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Đồng bộ Riot API thất bại.');
    } finally {
      setSyncingRiot(false);
    }
  }, [plan, refreshBackendData, showToast]);

  const handleOpenCompInMeta = useCallback((comp: OwnedMetaComp) => {
    setMetaSelectedCompId(comp.id);
    setTab('meta');
  }, []);

  const handleOpenCompInBuilder = useCallback(
    (comp: OwnedMetaComp) => {
      setBuilderSeedBuild(compToBuilderSeed(comp));
      setTab('builder');
      showToast(`Đã nạp khung "${comp.nameVi}" sang Team Builder AI.`);
    },
    [showToast]
  );

  const handlePinCompToLive = useCallback(
    (comp: OwnedMetaComp) => {
      setLiveActiveCompId(comp.id);
      setLiveCheckedUnits([]);
      setTab('live');
      showToast(`Đã ghim "${comp.nameVi}" vào Live Coach HUD.`);
    },
    [showToast]
  );

  return (
    <div className="site-shell">
      <header className="site-header">
        <div className="site-header-inner">
          <div className="brand-lockup">
            <svg className="brand-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">
              <polygon
                points="16,2 28,9 28,23 16,30 4,23 4,9"
                fill="var(--bg-elevated)"
                stroke="var(--accent)"
                strokeWidth="2.2"
              />
              <polygon points="16,8.5 22,12 22,20 16,23.5 10,20 10,12" fill="var(--accent)" />
            </svg>
            <div>
              <div className="brand-title">Tactician Desk</div>
              <div className="brand-sub">{meta?.setLabel || 'Set 19 · Realtime TFT Coach'}</div>
            </div>
          </div>

          <nav className="main-nav" aria-label="Điều hướng chính">
            <button
              type="button"
              className={`nav-btn ${tab === 'live' ? 'active' : ''}`}
              onClick={() => {
                setTab('live');
                if (window.location.search.includes('view=my-board')) {
                  window.history.replaceState(null, '', '/');
                }
              }}
            >
              <Radio size={14} aria-hidden="true" />
              <span>Live Coach</span>
            </button>
            <button
              type="button"
              className={`nav-btn ${tab === 'myboard' ? 'active' : ''}`}
              onClick={() => {
                setTab('myboard');
                window.history.replaceState(null, '', '/?view=my-board');
              }}
            >
              <Layers size={14} aria-hidden="true" />
              <span>Bàn Của Tôi</span>
            </button>
            <button
              type="button"
              className={`nav-btn ${tab === 'review' ? 'active' : ''}`}
              onClick={() => setTab('review')}
            >
              <History size={14} aria-hidden="true" />
              <span>Leo Rank</span>
            </button>
            <button
              type="button"
              className={`nav-btn ${tab === 'meta' ? 'active' : ''}`}
              onClick={() => setTab('meta')}
            >
              <BarChart3 size={14} aria-hidden="true" />
              <span>Bảng Meta</span>
            </button>
            <button
              type="button"
              className={`nav-btn ${tab === 'builder' ? 'active' : ''}`}
              onClick={() => setTab('builder')}
            >
              <LayoutGrid size={14} aria-hidden="true" />
              <span>Team Builder</span>
            </button>
            <button
              type="button"
              className={`nav-btn ${tab === 'explorer' ? 'active' : ''}`}
              onClick={() => setTab('explorer')}
            >
              <Compass size={14} aria-hidden="true" />
              <span>Explorer</span>
            </button>
          </nav>

          <div className="header-right">
            {quota && (
              <button
                type="button"
                className={`quota-pill ${plan === 'pro' ? 'pro' : ''} ${tab === 'pricing' ? 'active' : ''}`}
                onClick={() => setTab('pricing')}
                title="Mở trang Gói Free / Pro và trạng thái API"
              >
                <span className="mono">
                  {plan === 'pro' ? 'PRO' : 'FREE'} · {quota.remaining}/{quota.dailyLimit} AI
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="site-main">
        {tab === 'live' && (
          <LiveCoachView
            plan={plan}
            catalog={catalog}
            comps={meta?.comps ?? []}
            items={meta?.items ?? []}
            quota={quota}
            activeCompId={liveActiveCompId}
            stage={liveStage}
            selectedComponents={liveSelectedComponents}
            checkedUnitNames={liveCheckedUnits}
            onSelectCompId={(id) => {
              setLiveActiveCompId(id);
              setLiveCheckedUnits([]);
            }}
            onStageChange={setLiveStage}
            onSelectedComponentsChange={setLiveSelectedComponents}
            onCheckedUnitNamesChange={setLiveCheckedUnits}
            onOpenCompInBuilder={handleOpenCompInBuilder}
            onSelectChampion={(name) => setInspectChampionName(name)}
            onQuotaUpdate={setQuota}
            onNotify={showToast}
            onGoPricing={() => setTab('pricing')}
          />
        )}

        {tab === 'myboard' && (
          <MyBoardView
            plan={plan}
            catalog={catalog}
            comps={meta?.comps ?? []}
            items={meta?.items ?? []}
            quota={quota}
            onQuotaUpdate={setQuota}
            onPinToLiveCoach={handlePinCompToLive}
            onSelectChampion={(name) => setInspectChampionName(name)}
            onNotify={showToast}
            onGoPricing={() => setTab('pricing')}
          />
        )}

        {tab === 'review' && (
          <MatchCoachView
            plan={plan}
            catalog={catalog}
            comps={meta?.comps ?? []}
            quota={quota}
            targetRank={targetRank}
            analysis={playerAnalysis}
            loadingLookup={loadingLookup}
            lookupError={lookupError}
            reviewMarkdown={reviewMarkdown}
            reviewMeta={reviewMeta}
            loadingReview={loadingReview}
            reviewError={reviewError}
            climbPlan={climbPlan}
            loadingClimbPlan={loadingClimbPlan}
            climbPlanError={climbPlanError}
            matchAudits={matchAudits}
            auditingMatchId={auditingMatchId}
            onTargetRankChange={(r) => void handleTargetRankChange(r)}
            onLookup={(id, reg, demo) => void handleLookup(id, reg, demo)}
            onRequestAiReview={() => void handleRequestAiReview()}
            onGenerateClimbPlan={() => void handleGenerateClimbPlan()}
            onAuditSingleMatch={(m) => void handleAuditSingleMatch(m)}
            onOpenCompInMeta={handleOpenCompInMeta}
            onSelectChampion={(name) => setInspectChampionName(name)}
            onGoPricing={() => setTab('pricing')}
          />
        )}

        {tab === 'meta' && (
          <MetaExplorerView
            plan={plan}
            catalog={catalog}
            meta={meta}
            patchDigest={patchDigest}
            initialCompId={metaSelectedCompId}
            loading={metaLoading}
            syncing={syncingRiot}
            onSyncAdmin={() => void handleSyncAdmin()}
            onAskAiAboutComp={(comp) => {
              setFocusedComp(comp);
              setExplorerSubTab('forge');
              setTab('explorer');
            }}
            onOpenCompInBuilder={handleOpenCompInBuilder}
            onPinToLiveCoach={handlePinCompToLive}
            onSelectChampion={(name) => setInspectChampionName(name)}
            onNotify={showToast}
            onGoPricing={() => setTab('pricing')}
          />
        )}

        {tab === 'builder' && (
          <TeamBuilderView
            plan={plan}
            catalog={catalog}
            items={meta?.items ?? []}
            quota={quota}
            targetRank={targetRank}
            seedBuild={builderSeedBuild}
            onQuotaUpdate={setQuota}
            onSelectChampion={(name) => setInspectChampionName(name)}
            onNotify={showToast}
            onGoPricing={() => setTab('pricing')}
          />
        )}

        {tab === 'explorer' && (
          <DataExplorerView
            plan={plan}
            catalog={catalog}
            quota={quota}
            targetRank={targetRank}
            comps={meta?.comps ?? []}
            items={meta?.items ?? []}
            focusedComp={focusedComp}
            messages={strategyMessages}
            loadingAsk={loadingAsk}
            activeSubTab={explorerSubTab}
            onSubTabChange={setExplorerSubTab}
            onTargetRankChange={(r) => void handleTargetRankChange(r)}
            onClearFocusedComp={() => setFocusedComp(null)}
            onAskStrategyQuestion={(q, compsList, cId) => void handleAskStrategy(q, compsList, cId)}
            onQuotaUpdate={setQuota}
            onOpenCompInMeta={handleOpenCompInMeta}
            onSelectChampion={(name) => setInspectChampionName(name)}
            onGoPricing={() => setTab('pricing')}
          />
        )}

        {tab === 'pricing' && (
          <PricingView plan={plan} quota={quota} onChangePlan={handlePlanChange} />
        )}
      </main>

      <ChampionInfoDialog
        championName={inspectChampionName}
        catalog={catalog}
        comps={meta?.comps ?? []}
        onSelectComp={handleOpenCompInMeta}
        onClose={() => setInspectChampionName(null)}
      />

      <footer className="site-footer">
        <div className="site-footer-inner">
          <div className="legal-block">
            <p>
              <strong>Tuyên bố pháp lý (Riot Games Legal Jibber Jabber):</strong> Tactician Desk
              không được chứng thực bởi Riot Games và không phản ánh quan điểm hay ý kiến của Riot
              Games hoặc bất kỳ ai chính thức tham gia sản xuất hay quản lý các sản phẩm của Riot
              Games. Riot Games và mọi tài sản liên quan (Teamfight Tactics / Đấu Trường Chân Lý) là
              thương hiệu hoặc thương hiệu đã đăng ký của Riot Games, Inc.
            </p>
            <p className="legal-sub">
              Tactician Desk isn&apos;t endorsed by Riot Games and doesn&apos;t reflect the views or
              opinions of Riot Games or anyone officially involved in producing or managing Riot
              Games properties.
            </p>
          </div>

          <div className="footer-scheme" role="radiogroup" aria-label="Chủ đề màu sắc">
            {(
              [
                { id: 'system', label: 'Hệ thống' },
                { id: 'light', label: 'Sáng' },
                { id: 'dark', label: 'Tối' },
              ] as Array<{ id: ColorSchemePreference; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={colorScheme === opt.id}
                className={`scheme-chip ${colorScheme === opt.id ? 'active' : ''}`}
                onClick={() => setColorScheme(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </footer>

      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
