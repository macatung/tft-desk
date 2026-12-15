import { CheckCircle2, CircleAlert, Loader2, Sparkles, Target } from 'lucide-react';
import type {
  CatalogPayload,
  ClimbBenchmarkReport,
  ClimbPlanRecord,
  OwnedMetaComp,
  TargetClimbRank,
} from '../types/api';
import { ChampionAvatar } from './ChampionAvatar';
import { SafeMarkdown } from './SafeMarkdown';

interface ClimbScorecardProps {
  benchmark: ClimbBenchmarkReport;
  targetRank: TargetClimbRank;
  climbPlan: ClimbPlanRecord | null;
  loadingPlan: boolean;
  planError: string | null;
  comps: OwnedMetaComp[];
  catalog: CatalogPayload | null;
  onTargetRankChange: (rank: TargetClimbRank) => void;
  onGeneratePlan: () => void;
  onOpenCompInMeta: (comp: OwnedMetaComp) => void;
  onSelectChampion: (name: string) => void;
}

const TARGET_RANKS: Array<{ id: TargetClimbRank; label: string }> = [
  { id: 'PLATINUM', label: 'Bạch Kim' },
  { id: 'DIAMOND', label: 'Kim Cương' },
  { id: 'MASTER', label: 'Cao Thủ' },
  { id: 'GRANDMASTER', label: 'Đại Cao Thủ' },
  { id: 'CHALLENGER', label: 'Thách Đấu' },
];

function polarPoint(cx: number, cy: number, radius: number, index: number, total: number) {
  const angle = (Math.PI * 2 * index) / total - Math.PI / 2;
  return {
    x: cx + radius * Math.cos(angle),
    y: cy + radius * Math.sin(angle),
  };
}

function SixPillarRadarSvg({ benchmark }: { benchmark: ClimbBenchmarkReport }) {
  const cx = 140;
  const cy = 128;
  const maxR = 84;
  const pillars = benchmark.pillars;
  const n = pillars.length;

  const ringLevels = [0.25, 0.5, 0.75, 1];
  const playerPoints = pillars
    .map((p, i) => {
      const pt = polarPoint(cx, cy, (p.score / 100) * maxR, i, n);
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    })
    .join(' ');

  const targetPoints = pillars
    .map((p, i) => {
      const pt = polarPoint(cx, cy, (p.targetScore / 100) * maxR, i, n);
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      className="radar-svg"
      viewBox="0 0 280 256"
      role="img"
      aria-label={`Biểu đồ 6 trụ cột so với chuẩn ${benchmark.targetRankLabel}`}
    >
      {ringLevels.map((lvl) => {
        const pts = pillars
          .map((_, i) => {
            const pt = polarPoint(cx, cy, maxR * lvl, i, n);
            return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
          })
          .join(' ');
        return (
          <polygon
            key={lvl}
            points={pts}
            fill="none"
            stroke="var(--border)"
            strokeWidth="1"
          />
        );
      })}

      {pillars.map((_, i) => {
        const outer = polarPoint(cx, cy, maxR, i, n);
        return (
          <line
            key={i}
            x1={cx}
            y1={cy}
            x2={outer.x}
            y2={outer.y}
            stroke="var(--border)"
            strokeWidth="1"
          />
        );
      })}

      {/* Target Rank Benchmark Polygon (dashed) */}
      <polygon
        points={targetPoints}
        fill="none"
        stroke="var(--text-muted)"
        strokeWidth="1.5"
        strokeDasharray="4 3"
      />

      {/* Player Score Polygon */}
      <polygon
        points={playerPoints}
        fill="var(--accent-soft)"
        stroke="var(--accent)"
        strokeWidth="2.2"
      />

      {pillars.map((p, i) => {
        const dot = polarPoint(cx, cy, (p.score / 100) * maxR, i, n);
        const lbl = polarPoint(cx, cy, maxR + 22, i, n);
        return (
          <g key={p.id}>
            <circle cx={dot.x} cy={dot.y} r="3.5" fill="var(--accent)" />
            <text
              x={lbl.x}
              y={lbl.y}
              textAnchor="middle"
              dominantBaseline="central"
              className="radar-label"
            >
              {p.shortLabel}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function ClimbScorecard({
  benchmark,
  targetRank,
  climbPlan,
  loadingPlan,
  planError,
  comps,
  catalog,
  onTargetRankChange,
  onGeneratePlan,
  onOpenCompInMeta,
  onSelectChampion,
}: ClimbScorecardProps) {
  const recommendedComps = (climbPlan?.recommendedCompIds ?? [])
    .map((id) => comps.find((c) => c.id === id))
    .filter((c): c is OwnedMetaComp => Boolean(c));

  return (
    <section className="panel-card climb-section" aria-label="Hệ thống chấm điểm leo Top Rank">
      <div className="panel-head">
        <div className="toolbar-group">
          <Target size={15} style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <span className="panel-title">
            Đo chỉ số 6 Trụ Cột &amp; Lộ trình leo Top Rank
          </span>
        </div>

        <div className="toolbar-group">
          <label htmlFor="target-rank-select" className="field-label" style={{ margin: 0 }}>
            Mục tiêu leo lên:
          </label>
          <select
            id="target-rank-select"
            className="select-compact"
            value={targetRank}
            onChange={(e) => onTargetRankChange(e.target.value as TargetClimbRank)}
          >
            {TARGET_RANKS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onGeneratePlan}
            disabled={loadingPlan}
          >
            {loadingPlan ? (
              <Loader2 size={13} className="spin" aria-hidden="true" />
            ) : (
              <Sparkles size={13} aria-hidden="true" />
            )}
            <span>
              {loadingPlan
                ? 'Đang lập giáo án...'
                : climbPlan
                  ? 'Cập nhật Giáo án AI'
                  : 'Tạo Giáo án 10 trận (AI)'}
            </span>
          </button>
        </div>
      </div>

      <div className="climb-body">
        <div className="climb-top-grid">
          {/* Left: Radar Chart + Overall Score */}
          <div className="radar-box">
            <div className="radar-score-head">
              <div>
                <div className="panel-meta">ĐIỂM TỔNG CHUẨN {benchmark.targetRankLabel.toUpperCase()}</div>
                <div className="radar-overall mono">
                  {benchmark.overallScore}
                  <span>/100</span>
                </div>
              </div>
              <div className="radar-legend">
                <span>
                  <i className="legend-solid" /> Bạn
                </span>
                <span>
                  <i className="legend-dash" /> Chuẩn {benchmark.targetRankLabel.split(' ')[0]}
                </span>
              </div>
            </div>

            <SixPillarRadarSvg benchmark={benchmark} />

            <p className="radar-readiness">{benchmark.estimatedClimbReadiness}</p>
          </div>

          {/* Right: 6 Pillar Benchmark Bars */}
          <div className="pillars-list">
            {benchmark.pillars.map((p) => {
              const delta = p.score - p.targetScore;
              return (
                <div key={p.id} className={`pillar-row verdict-${p.verdict}`}>
                  <div className="pillar-row-top">
                    <span className="pillar-name">{p.label}</span>
                    <span className="mono pillar-nums">
                      <strong>{p.score}</strong> / {p.targetScore}{' '}
                      <em className={delta >= 0 ? 'delta-good' : 'delta-bad'}>
                        ({delta >= 0 ? `+${delta}` : delta})
                      </em>
                    </span>
                  </div>
                  <div className="pillar-bar-track" aria-hidden="true">
                    <div
                      className={`pillar-bar-fill verdict-${p.verdict}`}
                      style={{ width: `${p.score}%` }}
                    />
                    <span
                      className="pillar-target-mark"
                      style={{ left: `${p.targetScore}%` }}
                      title={`Ngưỡng ${benchmark.targetRankLabel}: ${p.targetScore}`}
                    />
                  </div>
                  <div className="pillar-row-sub">
                    <span className="mono">
                      Hiện tại: <strong>{p.currentMetric}</strong> (Mục tiêu: {p.targetMetric})
                    </span>
                    <span className="pillar-tip">{p.tip}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {planError && <div className="alert-box danger">{planError}</div>}

        {/* Persisted D1 Climb Roadmap & Auto-Tracked Drills */}
        {climbPlan ? (
          <div className="roadmap-card">
            <div className="roadmap-head">
              <span className="panel-title">
                Giáo án Leo {benchmark.targetRankLabel} · 3 Nhiệm vụ đo tự động (đã lưu D1)
              </span>
              <span className="panel-meta">
                {climbPlan.providerUsed} · {climbPlan.modelUsed}
              </span>
            </div>

            <div className="drills-grid">
              {climbPlan.drills.map((d) => (
                <div key={d.id} className={`drill-card ${d.passed ? 'passed' : ''}`}>
                  <div className="drill-top">
                    <span className="drill-title">{d.title}</span>
                    <span className={`drill-status ${d.passed ? 'ok' : 'todo'}`}>
                      {d.passed ? (
                        <>
                          <CheckCircle2 size={13} aria-hidden="true" /> Đạt
                        </>
                      ) : (
                        <>
                          <CircleAlert size={13} aria-hidden="true" /> Cần sửa
                        </>
                      )}
                    </span>
                  </div>
                  <div className="drill-metric mono">
                    Hiện tại: <strong>{d.currentValue}</strong> · Đích:{' '}
                    <strong>
                      {d.comparator} {d.targetValue}
                    </strong>{' '}
                    {d.unitLabel}
                  </div>
                  <p className="drill-hint">{d.actionHint}</p>
                </div>
              ))}
            </div>

            {recommendedComps.length > 0 && (
              <div>
                <div className="meta-subhead">
                  Bể 3 bài tủ cân bằng đề xuất (bấm mặt tướng xem đồ hoặc bấm xem xếp bài 4×7)
                </div>
                <div className="pool-grid">
                  {recommendedComps.map((c) => (
                    <div key={c.id} className="pool-comp-card">
                      <div className="pool-comp-top">
                        <div className="toolbar-group">
                          <span className={`tier-badge tier-${c.tier.toLowerCase()}`}>
                            {c.tier}
                          </span>
                          <div>
                            <div className="pool-comp-name">{c.nameVi}</div>
                            <div className="panel-meta">
                              {c.playstyle} · Avg {c.avgPlace.toFixed(2)} · Top4 {c.top4Rate}%
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onOpenCompInMeta(c)}
                        >
                          Xếp 4×7
                        </button>
                      </div>
                      <div className="avatar-strip">
                        {c.units.slice(0, 6).map((u, idx) => (
                          <ChampionAvatar
                            key={`${u.apiName}-${idx}`}
                            catalog={catalog}
                            name={u.name}
                            apiName={u.apiName}
                            cost={u.cost}
                            starPriority={u.starPriority}
                            size="sm"
                            onSelect={onSelectChampion}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="roadmap-prose">
              <SafeMarkdown text={climbPlan.planMarkdown} />
            </div>
          </div>
        ) : (
          <div className="coach-report-placeholder">
            Bấm <strong>"Tạo Giáo án 10 trận (AI)"</strong> ở góc trên để AI khóa chặt 2 trụ cột
            yếu nhất, sinh <strong>3 nhiệm vụ tự động chấm tiến độ</strong> lưu trên Cloudflare D1
            và chọn bể 3 bài tủ phù hợp để leo lên <strong>{benchmark.targetRankLabel}</strong>.
          </div>
        )}
      </div>
    </section>
  );
}
