import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Loader2,
  Microscope,
  Play,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type {
  CatalogPayload,
  ClimbPlanRecord,
  OwnedMetaComp,
  PlanMode,
  PlayerAnalysisPayload,
  PlayerMatchRecord,
  QuotaStatus,
  RiotPlatformRegion,
  SingleMatchAuditResult,
  TargetClimbRank,
} from '../types/api';
import { AdBannerSlot } from './AdBannerSlot';
import { ChampionAvatar } from './ChampionAvatar';
import { ClimbScorecard } from './ClimbScorecard';
import { SafeMarkdown } from './SafeMarkdown';

interface MatchCoachViewProps {
  plan: PlanMode;
  catalog: CatalogPayload | null;
  comps: OwnedMetaComp[];
  quota: QuotaStatus | null;
  targetRank: TargetClimbRank;
  analysis: PlayerAnalysisPayload | null;
  loadingLookup: boolean;
  lookupError: string | null;
  reviewMarkdown: string | null;
  reviewMeta: { modelUsed: string; providerUsed: string } | null;
  loadingReview: boolean;
  reviewError: string | null;
  climbPlan: ClimbPlanRecord | null;
  loadingClimbPlan: boolean;
  climbPlanError: string | null;
  matchAudits: Record<string, SingleMatchAuditResult>;
  auditingMatchId: string | null;
  onTargetRankChange: (rank: TargetClimbRank) => void;
  onLookup: (riotId: string, region: RiotPlatformRegion, demo?: boolean) => void;
  onRequestAiReview: () => void;
  onGenerateClimbPlan: () => void;
  onAuditSingleMatch: (match: PlayerMatchRecord) => void;
  onOpenCompInMeta: (comp: OwnedMetaComp) => void;
  onSelectChampion: (name: string) => void;
  onGoPricing: () => void;
}

const REGIONS: Array<{ id: RiotPlatformRegion; label: string }> = [
  { id: 'vn2', label: 'VN2 (Việt Nam)' },
  { id: 'kr', label: 'KR (Hàn Quốc)' },
  { id: 'sg2', label: 'SG2 (SEA)' },
  { id: 'tw2', label: 'TW2 (Đài Loan)' },
  { id: 'na1', label: 'NA1 (Bắc Mỹ)' },
  { id: 'euw1', label: 'EUW1 (Châu Âu)' },
  { id: 'jp1', label: 'JP1 (Nhật Bản)' },
];

function placementClass(place: number): string {
  if (place === 1) return 'place-badge place-1';
  if (place <= 4) return 'place-badge place-top4';
  return 'place-badge place-bot4';
}

function formatAgo(ts: number): string {
  const diffMin = Math.max(1, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 60) return `${diffMin} phút trước`;
  const h = Math.round(diffMin / 60);
  if (h < 24) return `${h} giờ trước`;
  return `${Math.round(h / 24)} ngày trước`;
}

export function MatchCoachView({
  plan,
  catalog,
  comps,
  quota,
  targetRank,
  analysis,
  loadingLookup,
  lookupError,
  reviewMarkdown,
  reviewMeta,
  loadingReview,
  reviewError,
  climbPlan,
  loadingClimbPlan,
  climbPlanError,
  matchAudits,
  auditingMatchId,
  onTargetRankChange,
  onLookup,
  onRequestAiReview,
  onGenerateClimbPlan,
  onAuditSingleMatch,
  onOpenCompInMeta,
  onSelectChampion,
  onGoPricing,
}: MatchCoachViewProps) {
  const [riotId, setRiotId] = useState('TacticianVN#VN2');
  const [region, setRegion] = useState<RiotPlatformRegion>('vn2');

  const tiltSignal = useMemo(() => {
    if (!analysis || analysis.matches.length === 0) return null;
    let consecutiveBot4 = 0;
    for (const m of analysis.matches) {
      if (m.placement >= 5) consecutiveBot4++;
      else break;
    }
    const totalBot2 = analysis.summary.bot2Count;
    const highGoldBot4 = analysis.summary.highGoldBot4Count;

    if (consecutiveBot4 < 2 && totalBot2 < 2 && highGoldBot4 < 2) return null;
    const safestComp = [...comps].sort((a, b) => b.top4Rate - a.top4Rate)[0] ?? null;
    return {
      consecutiveBot4,
      totalBot2,
      highGoldBot4,
      safestComp,
    };
  }, [analysis, comps]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!riotId.trim()) return;
    onLookup(riotId.trim(), region, false);
  };

  return (
    <div className="page-container">
      {/* Hero Lookup Panel */}
      <section className="hero-card" aria-label="Tra cứu Riot ID phân tích lịch sử đấu">
        <div className="hero-copy">
          <span className="eyebrow-tag">Huấn luyện viên AI Leo Top Rank · Chuẩn 100% Riot Policy</span>
          <h1>Phân Tích Lịch Sử Đấu, Chấm 6 Trụ Cột &amp; Giáo Án Leo Thách Đấu</h1>
          <p>
            Nhập <strong>Riot ID (Tên#Tag)</strong> để kéo lịch sử đấu chính thức từ Riot Games
            API. Hệ thống chấm điểm 6 trụ cột so với chuẩn <strong>Cao Thủ / Thách Đấu</strong>, lập
            giáo án 10 trận đo tự động và mổ xẻ từng trận tụt hạng bằng mặt tướng &amp; đồ chuẩn.
          </p>
        </div>

        <form className="lookup-form" onSubmit={handleSubmit}>
          <div className="lookup-field">
            <label htmlFor="riot-region" className="field-label">
              Máy chủ
            </label>
            <select
              id="riot-region"
              className="field-select"
              value={region}
              onChange={(e) => setRegion(e.target.value as RiotPlatformRegion)}
            >
              {REGIONS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          <div className="lookup-field lookup-field-grow">
            <label htmlFor="riot-id-input" className="field-label">
              Riot ID (Tên#Tag)
            </label>
            <input
              id="riot-id-input"
              className="field-input"
              value={riotId}
              onChange={(e) => setRiotId(e.target.value)}
              placeholder="Ví dụ: TacticianVN#VN2"
            />
          </div>

          <div className="lookup-actions">
            <button type="submit" className="btn btn-primary" disabled={loadingLookup}>
              {loadingLookup ? (
                <Loader2 size={15} className="spin" aria-hidden="true" />
              ) : (
                <Search size={15} aria-hidden="true" />
              )}
              <span>{loadingLookup ? 'Đang tra cứu...' : 'Phân tích Riot ID'}</span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={loadingLookup}
              onClick={() => onLookup('TacticianVN#VN2', 'vn2', true)}
            >
              <Play size={14} aria-hidden="true" />
              <span>Xem hồ sơ mẫu</span>
            </button>
          </div>
        </form>

        {lookupError && <div className="alert-box danger">{lookupError}</div>}
      </section>

      <AdBannerSlot plan={plan} slotName="TOP-LEADERBOARD" onUpgradeClick={onGoPricing} />

      {analysis && (
        <>
          {analysis.notice && <div className="alert-box info">{analysis.notice}</div>}

          {/* Tilt / Loss-Streak LP Protection Banner */}
          {tiltSignal && (
            <section className="tilt-guard-banner" role="status" aria-label="Cảnh báo bảo vệ LP">
              <div className="tilt-guard-main">
                <ShieldAlert size={18} style={{ color: 'var(--danger)', flexShrink: 0 }} aria-hidden="true" />
                <div>
                  <strong>
                    Cảnh báo Bảo Vệ LP (Tilt Guard):{' '}
                    {tiltSignal.consecutiveBot4 >= 2
                      ? `Đang có chuỗi ${tiltSignal.consecutiveBot4} trận Bot 4 liên tiếp`
                      : `Có ${tiltSignal.totalBot2} trận Top 7–8 và ${tiltSignal.highGoldBot4} trận bị loại khi còn dư ≥20G`}
                  </strong>
                  <p className="tilt-guard-desc">
                    Nên nghỉ tay 10–15 phút để tránh cuốn theo chuỗi thua. Khi quay lại hàng chờ, ưu
                    tiên lối chơi giữ máu lấy Top 4 an toàn thay vì cố tham Fast 9.
                    {tiltSignal.safestComp && (
                      <>
                        {' '}
                        Gợi ý bài Top 4 ổn định nhất hiện tại:{' '}
                        <strong>
                          [{tiltSignal.safestComp.tier}] {tiltSignal.safestComp.nameVi} (Top 4:{' '}
                          {tiltSignal.safestComp.top4Rate}%)
                        </strong>
                        .
                      </>
                    )}
                  </p>
                </div>
              </div>
              {tiltSignal.safestComp && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenCompInMeta(tiltSignal.safestComp!)}
                >
                  Xem bài Top 4 an toàn
                </button>
              )}
            </section>
          )}

          {/* Profile & KPI Grid */}
          <section className="kpi-grid" aria-label="Tổng quan chỉ số người chơi">
            <div className="kpi-card">
              <div className="kpi-label">
                <Award size={13} aria-hidden="true" />
                <span>Hồ sơ xếp hạng</span>
              </div>
              <div className="kpi-value">{analysis.profile.riotId}</div>
              <div className="kpi-sub mono">
                {analysis.profile.tier} {analysis.profile.rank} · {analysis.profile.leaguePoints} LP ·{' '}
                {analysis.profile.region.toUpperCase()}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <TrendingUp size={13} aria-hidden="true" />
                <span>Hạng TB &amp; Top 4</span>
              </div>
              <div className="kpi-value mono">
                {analysis.summary.avgPlacement.toFixed(2)}{' '}
                <span className="kpi-accent">({analysis.summary.top4Rate}% Top 4)</span>
              </div>
              <div className="kpi-sub mono">
                Top 1: {analysis.summary.winRate}% · {analysis.summary.matchesAnalyzed} trận (
                {plan === 'pro' ? 'gói Pro' : 'gói Free tối đa 8 trận'})
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Nhịp cấp độ &amp; Đồ ghép</span>
              </div>
              <div className="kpi-value mono">
                Lv {analysis.summary.avgLevel} · {analysis.summary.avgItemsCompleted} đồ/trận
              </div>
              <div className="kpi-sub">
                Tộc hay chơi:{' '}
                <strong>
                  {analysis.summary.favoriteTraits
                    .slice(0, 2)
                    .map((t) => `${t.name} (${t.avgPlace})`)
                    .join(', ') || '—'}
                </strong>
              </div>
            </div>

            <div
              className={`kpi-card ${analysis.summary.highGoldBot4Count > 0 ? 'kpi-warn' : ''}`}
            >
              <div className="kpi-label">
                <AlertTriangle size={13} aria-hidden="true" />
                <span>Cảnh báo chết ôm tiền</span>
              </div>
              <div className="kpi-value mono">
                {analysis.summary.highGoldBot4Count} / {analysis.summary.bot4Count} trận Bot 4
              </div>
              <div className="kpi-sub">
                {analysis.summary.highGoldBot4Count > 0
                  ? 'Bị loại Top 5–8 khi còn dư ≥ 20 vàng chưa xả'
                  : 'Xả tiền cuối trận tốt, không bị chết non ôm vàng'}
              </div>
            </div>
          </section>

          {/* 6-Pillar Top-Rank Benchmark & Auto-Tracked D1 Climb Roadmap */}
          <ClimbScorecard
            benchmark={analysis.benchmark}
            targetRank={targetRank}
            climbPlan={climbPlan}
            loadingPlan={loadingClimbPlan}
            planError={climbPlanError}
            comps={comps}
            catalog={catalog}
            onTargetRankChange={onTargetRankChange}
            onGeneratePlan={onGenerateClimbPlan}
            onOpenCompInMeta={onOpenCompInMeta}
            onSelectChampion={onSelectChampion}
          />

          {/* Overall AI Post-Game Coaching Report */}
          <section className="coach-report-card" aria-label="Báo cáo Huấn luyện viên AI tổng quan">
            <div className="coach-report-head">
              <div>
                <div className="panel-title">Nhận xét tổng quan chuỗi trận (AI Coach)</div>
                <p className="coach-report-sub">
                  Tóm tắt điểm mạnh/yếu xuyên suốt chuỗi {analysis.summary.matchesAnalyzed} trận gần
                  nhất so với Meta D1.
                </p>
              </div>
              <div className="toolbar-group">
                {quota && (
                  <span className="panel-meta">
                    Còn {quota.remaining}/{quota.dailyLimit} lượt AI hôm nay
                  </span>
                )}
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={onRequestAiReview}
                  disabled={loadingReview}
                >
                  {loadingReview ? (
                    <Loader2 size={14} className="spin" aria-hidden="true" />
                  ) : (
                    <Sparkles size={14} aria-hidden="true" />
                  )}
                  <span>
                    {loadingReview
                      ? 'AI đang soi lỗi...'
                      : reviewMarkdown
                        ? 'Phân tích lại'
                        : 'AI chấm điểm chuỗi trận'}
                  </span>
                </button>
              </div>
            </div>

            {reviewError && <div className="alert-box danger">{reviewError}</div>}

            {reviewMarkdown ? (
              <div className="coach-report-body">
                <SafeMarkdown text={reviewMarkdown} />
                {reviewMeta && (
                  <div className="report-meta mono">
                    Nguồn phân tích: {reviewMeta.providerUsed} · {reviewMeta.modelUsed}
                  </div>
                )}
              </div>
            ) : (
              <div className="coach-report-placeholder">
                Bấm <strong>"AI chấm điểm chuỗi trận"</strong> để nhận nhận xét tổng quan, hoặc bấm{' '}
                <strong>"Soi trận này"</strong> ngay ở từng trận bên dưới để mổ xẻ riêng từng ván!
              </div>
            )}
          </section>

          {/* Match History List with Official Champion Portraits, Attached Item Icons, & Per-Match Audit */}
          <section className="panel-card" aria-label="Chi tiết lịch sử trận đấu gần nhất">
            <div className="panel-head">
              <span className="panel-title">
                Lịch sử {analysis.matches.length} trận gần nhất (bấm mặt tướng xem thông tin)
              </span>
              <span className="panel-meta">
                {plan === 'free'
                  ? 'Nâng cấp Pro để phân tích sâu tới 15–20 trận'
                  : 'Gói Pro · Phân tích sâu'}
              </span>
            </div>

            <div className="match-list">
              {analysis.matches.map((m) => {
                const greedyLoss = m.placement >= 5 && m.goldLeft >= 20;
                const audit = matchAudits[m.matchId];
                const isAuditing = auditingMatchId === m.matchId;

                return (
                  <article key={m.matchId} className="match-entry">
                    <div className="match-row">
                      <div className="match-col-place">
                        <span className={placementClass(m.placement)}>#{m.placement}</span>
                        <span className="match-time mono">{formatAgo(m.playedAt)}</span>
                      </div>

                      <div className="match-col-stats mono">
                        <span>
                          Lv {m.level} · R{m.lastRound}
                        </span>
                        <span className={greedyLoss ? 'text-danger' : ''}>
                          Dư {m.goldLeft}G{greedyLoss ? ' (!)' : ''}
                        </span>
                        <span>{m.totalDamageToPlayers} sát thương</span>
                      </div>

                      <div className="match-col-board">
                        <div className="match-traits">
                          {m.traits.slice(0, 4).map((t) => (
                            <span key={t.name} className="trait-tag">
                              {t.numUnits} {t.name}
                            </span>
                          ))}
                        </div>
                        <div className="avatar-strip">
                          {m.units.slice(0, 8).map((u, idx) => (
                            <ChampionAvatar
                              key={`${u.name}-${idx}`}
                              catalog={catalog}
                              name={u.name}
                              cost={Math.min(5, Math.max(1, u.rarity))}
                              stars={u.tier}
                              items={u.items}
                              size="md"
                              showName
                              onSelect={onSelectChampion}
                            />
                          ))}
                        </div>
                      </div>

                      <div className="match-col-action">
                        <button
                          type="button"
                          className={`btn btn-sm ${m.placement >= 5 ? 'btn-primary' : ''}`}
                          onClick={() => onAuditSingleMatch(m)}
                          disabled={isAuditing}
                        >
                          {isAuditing ? (
                            <Loader2 size={13} className="spin" aria-hidden="true" />
                          ) : (
                            <Microscope size={13} aria-hidden="true" />
                          )}
                          <span>
                            {isAuditing
                              ? 'Đang soi...'
                              : audit
                                ? 'Soi lại'
                                : 'Soi trận này'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {audit && (
                      <div className="match-audit-box">
                        <div className="match-audit-head">
                          <strong>
                            Mổ xẻ trận #{m.placement}
                            {audit.closestCompName ? ` · Đối chiếu chuẩn ${audit.closestCompName}` : ''}
                          </strong>
                          <span className="panel-meta">
                            {audit.providerUsed} · {audit.modelUsed}
                          </span>
                        </div>
                        <SafeMarkdown text={audit.auditMarkdown} />
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
