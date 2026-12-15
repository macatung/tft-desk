import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Database,
  LayoutGrid,
  Loader2,
  Newspaper,
  PictureInPicture2,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { buildCompanionFromComp, openMiniCompanion } from '../services/companionPip';
import type {
  CatalogPayload,
  MetaApiResponse,
  MetaTier,
  OwnedMetaComp,
  PatchDigestPayload,
  PlanMode,
} from '../types/api';
import { AdBannerSlot } from './AdBannerSlot';
import { ChampionAvatar, costBorderClass } from './ChampionAvatar';
import { ItemIcon } from './ItemIcon';
import { SafeMarkdown } from './SafeMarkdown';

interface MetaExplorerViewProps {
  plan: PlanMode;
  catalog: CatalogPayload | null;
  meta: MetaApiResponse | null;
  patchDigest: PatchDigestPayload | null;
  initialCompId?: string | null;
  loading: boolean;
  syncing: boolean;
  onSyncAdmin: () => void;
  onAskAiAboutComp: (comp: OwnedMetaComp) => void;
  onOpenCompInBuilder: (comp: OwnedMetaComp) => void;
  onPinToLiveCoach: (comp: OwnedMetaComp) => void;
  onSelectChampion: (name: string) => void;
  onNotify: (msg: string) => void;
  onGoPricing: () => void;
}

export function MetaExplorerView({
  plan,
  catalog,
  meta,
  patchDigest,
  initialCompId,
  loading,
  syncing,
  onSyncAdmin,
  onAskAiAboutComp,
  onOpenCompInBuilder,
  onPinToLiveCoach,
  onSelectChampion,
  onNotify,
  onGoPricing,
}: MetaExplorerViewProps) {
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<'ALL' | MetaTier>('ALL');
  const [styleFilter, setStyleFilter] = useState<'ALL' | 'FAST' | 'REROLL'>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(initialCompId ?? null);
  const [digestExpanded, setDigestExpanded] = useState(true);

  useEffect(() => {
    if (initialCompId) {
      setSelectedId(initialCompId);
    }
  }, [initialCompId]);

  const comps = meta?.comps ?? [];
  const hasRealRiotData = comps.some((c) => c.source === 'riot_api');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return comps.filter((c) => {
      if (tierFilter !== 'ALL' && c.tier !== tierFilter) return false;
      if (styleFilter === 'FAST' && !c.playstyle.toLowerCase().includes('fast')) return false;
      if (styleFilter === 'REROLL' && c.playstyle.toLowerCase().includes('fast')) return false;
      if (!q) return true;
      return (
        c.nameVi.toLowerCase().includes(q) ||
        c.units.some((u) => u.name.toLowerCase().includes(q)) ||
        c.traits.some((t) => t.name.toLowerCase().includes(q))
      );
    });
  }, [comps, search, tierFilter, styleFilter]);

  const activeComp = useMemo(() => {
    if (selectedId) {
      const found = comps.find((c) => c.id === selectedId);
      if (found) return found;
    }
    return filtered[0] ?? comps[0] ?? null;
  }, [comps, filtered, selectedId]);

  const hexMap = useMemo(() => {
    const map = new Map<string, OwnedMetaComp['positioning'][number]>();
    for (const p of activeComp?.positioning ?? []) {
      map.set(`${p.row}-${p.col}`, p);
    }
    return map;
  }, [activeComp]);

  const handlePinComp = async (comp: OwnedMetaComp) => {
    const res = await openMiniCompanion(buildCompanionFromComp(comp, catalog));
    if (res.ok) {
      onNotify(
        res.mode === 'pip'
          ? `Đã ghim "${comp.nameVi}" lên Mini Companion nổi (Picture-in-Picture · Không quảng cáo).`
          : `Đã mở Mini Companion cho "${comp.nameVi}" (Không quảng cáo).`
      );
    } else if (res.error) {
      onNotify(res.error);
    }
  };

  return (
    <div className="page-container">
      <div className="meta-header-strip">
        <div className="meta-header-info">
          <Database size={15} style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <span>
            <strong>Bảng Meta độc quyền trên Cloudflare D1</strong> ·{' '}
            {hasRealRiotData
              ? 'Nguồn: Riot Games Official TFT API (tự tổng hợp)'
              : 'Nguồn: Dữ liệu khởi tạo mẫu (thêm RIOT_API_KEY để Cron tự kéo trận Thách Đấu)'}{' '}
            · <span className="mono">{comps.length} đội hình</span>
            {catalog ? (
              <>
                {' '}
                · <span className="mono">Ảnh Data Dragon {catalog.ddragonVersion}</span>
              </>
            ) : null}
          </span>
        </div>

        <button
          type="button"
          className="btn btn-sm"
          onClick={onSyncAdmin}
          disabled={syncing}
          title="Chạy luồng thu thập Riot API + CommunityDragon ngay"
        >
          {syncing ? (
            <Loader2 size={13} className="spin" aria-hidden="true" />
          ) : (
            <RefreshCw size={13} aria-hidden="true" />
          )}
          <span>{syncing ? 'Đang đồng bộ...' : 'Chạy đồng bộ Riot API'}</span>
        </button>
      </div>

      {/* AI Patch Digest ("Bản tin Bản Vá 60 Giây") */}
      {patchDigest && (
        <section className="panel-card patch-digest-card" aria-label="Bản tin Bản Vá 60 Giây">
          <div className="panel-head">
            <div className="toolbar-group">
              <Newspaper size={14} style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <span className="panel-title">
                Bản tin Bản Vá 60 Giây · Patch {patchDigest.patch}
              </span>
              <span className="panel-meta mono">{patchDigest.snapshotDate}</span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setDigestExpanded((v) => !v)}
              aria-expanded={digestExpanded}
            >
              {digestExpanded ? (
                <>
                  <span>Thu gọn</span>
                  <ChevronUp size={13} aria-hidden="true" />
                </>
              ) : (
                <>
                  <span>Đọc bản tin</span>
                  <ChevronDown size={13} aria-hidden="true" />
                </>
              )}
            </button>
          </div>

          {digestExpanded && (
            <div className="patch-digest-body">
              <div className="patch-digest-cols">
                <div className="patch-delta-box">
                  <div className="meta-subhead">
                    <TrendingUp size={11} style={{ color: 'var(--success)' }} aria-hidden="true" />{' '}
                    Đang tăng mạnh (Risers)
                  </div>
                  {patchDigest.risers.map((r) => (
                    <div key={r.name} className="patch-delta-row">
                      <span className={`tier-badge tier-${r.tier.toLowerCase()}`}>{r.tier}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="patch-delta-name">{r.name}</div>
                        <div className="panel-meta">{r.note}</div>
                      </div>
                      <span className="mono delta-good">{r.delta.toFixed(2)}</span>
                    </div>
                  ))}
                </div>

                <div className="patch-delta-box">
                  <div className="meta-subhead">
                    <TrendingDown size={11} style={{ color: 'var(--danger)' }} aria-hidden="true" />{' '}
                    Giảm nhiệt (Fallers)
                  </div>
                  {patchDigest.fallers.map((f) => (
                    <div key={f.name} className="patch-delta-row">
                      <span className={`tier-badge tier-${f.tier.toLowerCase()}`}>{f.tier}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="patch-delta-name">{f.name}</div>
                        <div className="panel-meta">{f.note}</div>
                      </div>
                      <span className="mono delta-bad">+{f.delta.toFixed(2)}</span>
                    </div>
                  ))}
                </div>

                <div className="patch-delta-box">
                  <div className="meta-subhead">Đồ ưu tiên đầu trận</div>
                  <div className="patch-hot-items">
                    {patchDigest.topItems.map((it) => (
                      <span key={it} className="bis-item-pair">
                        <ItemIcon catalog={catalog} nameOrId={it} size="sm" />
                        <span>{it}</span>
                      </span>
                    ))}
                  </div>
                  {patchDigest.aiDigestMd && (
                    <div className="patch-summary-prose">
                      <SafeMarkdown text={patchDigest.aiDigestMd} />
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      <AdBannerSlot plan={plan} slotName="META-BANNER" onUpgradeClick={onGoPricing} />

      <div className="meta-search-row">
        <div className="meta-search-box">
          <Search size={14} className="meta-search-icon" aria-hidden="true" />
          <label htmlFor="meta-comp-search" className="sr-only">
            Tìm đội hình, tướng hoặc tộc hệ
          </label>
          <input
            id="meta-comp-search"
            className="field-input meta-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên bài, tướng hoặc tộc/hệ (VD: Jhin, Ashe, Pentakill, Ahri)..."
          />
        </div>
        <select
          aria-label="Lọc theo Tier"
          className="select-compact"
          value={tierFilter}
          onChange={(e) => setTierFilter(e.target.value as 'ALL' | MetaTier)}
        >
          <option value="ALL">Mọi Tier</option>
          <option value="S">Tier S</option>
          <option value="A">Tier A</option>
          <option value="B">Tier B</option>
        </select>
        <select
          aria-label="Lọc theo lối đánh"
          className="select-compact"
          value={styleFilter}
          onChange={(e) => setStyleFilter(e.target.value as 'ALL' | 'FAST' | 'REROLL')}
        >
          <option value="ALL">Mọi lối đánh</option>
          <option value="FAST">Fast 8 / 9</option>
          <option value="REROLL">Slow Roll / Reroll</option>
        </select>
      </div>

      {loading && comps.length === 0 ? (
        <div className="panel-card" style={{ padding: '28px', textAlign: 'center' }}>
          Đang tải dữ liệu Meta từ Cloudflare D1...
        </div>
      ) : (
        <div className="meta-split-grid">
          {/* Left: Tier List with official Set 19 Champion Face Portraits */}
          <div className="meta-list">
            {filtered.map((comp) => {
              const selected = activeComp?.id === comp.id;
              return (
                <div
                  key={comp.id}
                  role="button"
                  tabIndex={0}
                  className={`meta-comp-row ${selected ? 'selected' : ''}`}
                  onClick={() => setSelectedId(comp.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedId(comp.id);
                    }
                  }}
                >
                  <div className="meta-comp-left">
                    <span className={`tier-badge tier-${comp.tier.toLowerCase()}`}>
                      {comp.tier}
                    </span>
                    <div className="meta-comp-main">
                      <div className="meta-comp-name-line">
                        <span className="meta-comp-name">{comp.nameVi}</span>
                        <span className="meta-style-tag mono">{comp.playstyle}</span>
                      </div>
                      <div className="avatar-strip">
                        {comp.units.map((u, idx) => (
                          <ChampionAvatar
                            key={`${u.apiName}-${idx}`}
                            catalog={catalog}
                            name={u.name}
                            apiName={u.apiName}
                            cost={u.cost}
                            starPriority={u.starPriority}
                            size="sm"
                            showName
                            onSelect={onSelectChampion}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="meta-comp-right">
                    <div className="meta-stat-col">
                      <span className="meta-stat-val mono">{comp.avgPlace.toFixed(2)}</span>
                      <span className="meta-stat-lbl">Avg</span>
                    </div>
                    <div className="meta-stat-col">
                      <span className="meta-stat-val mono">{comp.top4Rate}%</span>
                      <span className="meta-stat-lbl">Top 4</span>
                    </div>
                    <div className="meta-stat-col">
                      <span className="meta-stat-val mono">{comp.winRate}%</span>
                      <span className="meta-stat-lbl">Win #1</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right: Comp Detail + 4x7 Hex Board with Real Champion Face Portraits */}
          {activeComp && (
            <div className="meta-detail-card">
              <div className="meta-detail-head">
                <div className="toolbar-group">
                  <span className={`tier-badge tier-${activeComp.tier.toLowerCase()}`}>
                    {activeComp.tier}
                  </span>
                  <div>
                    <div className="meta-detail-title">{activeComp.nameVi}</div>
                    <div className="meta-detail-metrics mono">
                      <span>Avg {activeComp.avgPlace.toFixed(2)}</span>
                      <span>Top4 {activeComp.top4Rate}%</span>
                      <span>Win#1 {activeComp.winRate}%</span>
                      <span>{activeComp.playstyle}</span>
                    </div>
                  </div>
                </div>

                <div className="toolbar-group">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onPinToLiveCoach(activeComp)}
                    title="Đưa đội hình này sang tab Live Coach & đồng bộ PiP HUD thực chiến"
                  >
                    <Radio size={13} aria-hidden="true" />
                    <span>Đưa vào Live Coach</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onOpenCompInBuilder(activeComp)}
                    title="Nạp nguyên khung 4x7 và đồ chuẩn sang Team Builder AI để tùy chỉnh"
                  >
                    <LayoutGrid size={13} aria-hidden="true" />
                    <span>Team Builder</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void handlePinComp(activeComp)}
                    title="Ghim cửa sổ nổi Mini Companion không quảng cáo"
                  >
                    <PictureInPicture2 size={13} aria-hidden="true" />
                    <span>Ghim Mini</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onAskAiAboutComp(activeComp)}
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    <span>Hỏi AI</span>
                  </button>
                </div>
              </div>

              <div className="meta-board-section">
                <div className="meta-subhead">
                  <span>Bản đồ xếp bài mẫu 4×7 (bấm mặt tướng để xem chi tiết &amp; đồ chuẩn)</span>
                </div>
                <div className="hex-board" role="grid" aria-label="Bàn cờ xếp vị trí mẫu 4x7">
                  {[0, 1, 2, 3].map((row) => (
                    <div
                      key={row}
                      className={`hex-row ${row % 2 === 1 ? 'offset' : ''}`}
                      role="row"
                    >
                      {[0, 1, 2, 3, 4, 5, 6].map((col) => {
                        const unit = hexMap.get(`${row}-${col}`);
                        return (
                          <div
                            key={col}
                            role="gridcell"
                            className={`hex-cell hex-cell-portrait ${
                              unit ? `occupied ${costBorderClass(unit.cost)}` : ''
                            }`}
                          >
                            {unit ? (
                              <ChampionAvatar
                                catalog={catalog}
                                name={unit.unitName}
                                cost={unit.cost}
                                size="xs"
                                showName
                                onSelect={onSelectChampion}
                              />
                            ) : (
                              <span className="hex-coord mono">
                                {row + 1}.{col + 1}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              <div className="meta-detail-cols">
                <div className="meta-info-box">
                  <div className="meta-subhead">Đồ chuẩn chủ lực (BiS)</div>
                  <div className="bis-list">
                    {activeComp.bisBuilds.map((b, idx) => (
                      <div key={`${b.unitName}-${idx}`} className="bis-row bis-visual-row">
                        <ChampionAvatar
                          catalog={catalog}
                          name={b.unitName}
                          size="sm"
                          onSelect={onSelectChampion}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="bis-unit">
                            <strong>{b.unitName}</strong>
                            <span className="mono bis-stat">
                              Avg {b.avg.toFixed(2)}{' '}
                              <em className={b.placeChange <= 0 ? 'delta-good' : 'delta-bad'}>
                                ({b.placeChange > 0 ? '+' : ''}
                                {b.placeChange.toFixed(2)})
                              </em>
                            </span>
                          </div>
                          <div className="bis-icon-strip">
                            {b.items.map((it, i) => (
                              <span key={`${it}-${i}`} className="bis-item-pair">
                                <ItemIcon catalog={catalog} nameOrId={it} size="xs" />
                                <span>{it}</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="meta-info-box">
                  <div className="meta-subhead">Mốc lên cấp &amp; Khung đầu trận</div>
                  {activeComp.levelTimings.length > 0 && (
                    <div className="level-curve">
                      {activeComp.levelTimings.map((t, idx) => (
                        <span key={t.level} className="level-step mono">
                          {idx > 0 && <ArrowRight size={10} aria-hidden="true" />}
                          <span>
                            Lv{t.level}: <strong>{t.stageRound}</strong>
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="early-list">
                    {activeComp.earlyBoards.map((eb) => (
                      <div key={eb.level} className="early-visual-row">
                        <span className="mono early-lvl">Lv{eb.level}</span>
                        <div className="avatar-strip">
                          {eb.units.map((uName, idx) => (
                            <ChampionAvatar
                              key={`${uName}-${idx}`}
                              catalog={catalog}
                              name={uName}
                              size="xs"
                              onSelect={onSelectChampion}
                            />
                          ))}
                        </div>
                        <span className="mono early-avg">Avg {eb.avg.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="meta-footnote">
                Ảnh mặt tướng &amp; trang bị chính thức từ Riot Data Dragon · Tuân thủ chính sách
                Riot Games (không hiển thị tỉ lệ thắng Lõi Công Nghệ).
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
