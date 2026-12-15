import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Compass,
  Hammer,
  Loader2,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { askExplorerAi, queryExplorer } from '../services/apiClient';
import type {
  AugmentAsset,
  CatalogPayload,
  ExplorerAiAnswerResult,
  OwnedMetaComp,
  OwnedMetaItem,
  OwnedMetaUnit,
  PlanMode,
  QuotaStatus,
  StrategyMessage,
  TargetClimbRank,
} from '../types/api';
import { AdBannerSlot } from './AdBannerSlot';
import { ChampionAvatar } from './ChampionAvatar';
import { ItemForgeCoachView } from './ItemForgeCoachView';
import { ItemIcon } from './ItemIcon';
import { SafeMarkdown } from './SafeMarkdown';

export type ExplorerSubTab = 'units' | 'forge' | 'augments';

interface DataExplorerViewProps {
  plan: PlanMode;
  catalog: CatalogPayload | null;
  quota: QuotaStatus | null;
  targetRank: TargetClimbRank;
  comps: OwnedMetaComp[];
  items: OwnedMetaItem[];
  focusedComp: OwnedMetaComp | null;
  messages: StrategyMessage[];
  loadingAsk: boolean;
  activeSubTab: ExplorerSubTab;
  onSubTabChange: (sub: ExplorerSubTab) => void;
  onTargetRankChange: (rank: TargetClimbRank) => void;
  onClearFocusedComp: () => void;
  onAskStrategyQuestion: (question: string, selectedComponents: string[], compId?: string) => void;
  onQuotaUpdate: (q: QuotaStatus) => void;
  onOpenCompInMeta: (comp: OwnedMetaComp) => void;
  onSelectChampion: (name: string) => void;
  onGoPricing: () => void;
}

const EXPLORER_STARTER_PROMPTS = [
  'Mở đầu Cung Gỗ + Gậy Quá Khổ đánh bài nào Top 4 cao nhất?',
  'Jhin hay Ashe dễ vào Top 4 hơn ở bản hiện tại?',
  'Đội hình Reroll nào ổn định nhất để giữ điểm?',
  'Tướng 4 tiền nào có tỉ lệ thắng Top 1 cao nhất?',
];

const RARITY_LABELS: Record<'ALL' | AugmentAsset['rarity'], string> = {
  ALL: 'Tất cả bậc',
  Silver: 'Bạc',
  Gold: 'Vàng',
  Prismatic: 'Kim Cương',
};

export function DataExplorerView({
  plan,
  catalog,
  quota,
  targetRank,
  comps,
  items,
  focusedComp,
  messages,
  loadingAsk,
  activeSubTab,
  onSubTabChange,
  onTargetRankChange,
  onClearFocusedComp,
  onAskStrategyQuestion,
  onQuotaUpdate,
  onOpenCompInMeta,
  onSelectChampion,
  onGoPricing,
}: DataExplorerViewProps) {
  // Natural-language AI Explorer Query Bar
  const [aiQuery, setAiQuery] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<ExplorerAiAnswerResult | null>(null);
  const aiFormRef = useRef<HTMLFormElement | null>(null);

  // Meta Units Explorer state (backed by D1 /api/explorer/query)
  const [unitSearch, setUnitSearch] = useState('');
  const [unitCost, setUnitCost] = useState<number>(0);
  const [unitRows, setUnitRows] = useState<OwnedMetaUnit[]>([]);
  const [loadingUnits, setLoadingUnits] = useState(true);

  // Set 19 Vietnamese Augments Atlas state
  const [augSearch, setAugSearch] = useState('');
  const [augRarity, setAugRarity] = useState<'ALL' | AugmentAsset['rarity']>('ALL');
  const [augVisibleCount, setAugVisibleCount] = useState(48);

  useEffect(() => {
    let cancelled = false;
    setLoadingUnits(true);
    queryExplorer(plan, {
      search: unitSearch.trim() || undefined,
      cost: unitCost || undefined,
    })
      .then((res) => {
        if (!cancelled) setUnitRows(res.units);
      })
      .catch(() => {
        if (!cancelled) setUnitRows([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingUnits(false);
      });
    return () => {
      cancelled = true;
    };
  }, [plan, unitSearch, unitCost]);

  const filteredAugments = useMemo(() => {
    const q = augSearch.trim().toLowerCase();
    return (catalog?.augments ?? []).filter((a) => {
      if (augRarity !== 'ALL' && a.rarity !== augRarity) return false;
      if (!q) return true;
      return a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q);
    });
  }, [catalog, augSearch, augRarity]);

  const runExplorerAi = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || aiLoading) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await askExplorerAi(plan, trimmed);
      setAiResult({
        answerMarkdown: res.answerMarkdown,
        referencedUnits: res.referencedUnits,
        referencedComps: res.referencedComps,
        referencedItems: res.referencedItems,
        modelUsed: res.modelUsed,
        providerUsed: res.providerUsed,
      });
      onQuotaUpdate(res.quota);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Không thể truy vấn AI Data Explorer.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleAiSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runExplorerAi(aiQuery);
  };

  // IME-safe Enter-to-submit
  const handleAiKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    }
  };

  return (
    <div className="page-container">
      {/* AI Natural-Language Data Explorer Bar */}
      <section className="panel-card explorer-ai-panel" aria-label="Hỏi số liệu Meta bằng tiếng Việt tự nhiên">
        <div className="panel-head">
          <span className="panel-title">
            <Compass size={15} style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <span>AI Data Explorer — Hỏi số liệu Meta D1 bằng tiếng Việt tự nhiên</span>
          </span>
          {quota && (
            <span className="panel-meta mono">
              Còn {quota.remaining}/{quota.dailyLimit} lượt AI hôm nay
            </span>
          )}
        </div>

        <div className="explorer-ai-body">
          <form ref={aiFormRef} className="explorer-ask-form" onSubmit={handleAiSubmit}>
            <div className="meta-search-box" style={{ flex: 1 }}>
              <Sparkles size={14} className="meta-search-icon" aria-hidden="true" />
              <label htmlFor="explorer-ai-input" className="sr-only">
                Nhập câu hỏi tra cứu số liệu tướng, trang bị, đội hình ĐTCL
              </label>
              <input
                id="explorer-ai-input"
                className="field-input meta-search-input"
                value={aiQuery}
                onChange={(e) => setAiQuery(e.target.value)}
                onKeyDown={handleAiKeyDown}
                placeholder="VD: Mở đầu Cung Gỗ + Gậy Quá Khổ đánh bài nào Top 4 cao nhất? Hoặc so sánh Jhin vs Ashe..."
              />
            </div>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={aiLoading || !aiQuery.trim()}
            >
              {aiLoading ? (
                <Loader2 size={14} className="spin" aria-hidden="true" />
              ) : (
                <Send size={14} aria-hidden="true" />
              )}
              <span>{aiLoading ? 'Đang truy vấn D1...' : 'Tra cứu AI'}</span>
            </button>
          </form>

          <div className="explorer-prompt-chips">
            {EXPLORER_STARTER_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="explorer-chip-btn"
                disabled={aiLoading}
                onClick={() => {
                  setAiQuery(prompt);
                  void runExplorerAi(prompt);
                }}
              >
                {prompt}
              </button>
            ))}
          </div>

          {aiError && <div className="alert-box danger">{aiError}</div>}

          {aiResult && (
            <div className="explorer-ai-answer">
              <div className="builder-ai-head">
                <strong>Kết quả đối chiếu từ Cloudflare D1</strong>
                <span className="panel-meta mono">
                  {aiResult.providerUsed} · {aiResult.modelUsed}
                </span>
              </div>
              <SafeMarkdown text={aiResult.answerMarkdown} />

              {(aiResult.referencedUnits.length > 0 ||
                aiResult.referencedComps.length > 0 ||
                aiResult.referencedItems.length > 0) && (
                <div className="explorer-ref-strip">
                  {aiResult.referencedUnits.length > 0 && (
                    <div className="explorer-ref-group">
                      <span className="meta-subhead" style={{ margin: 0 }}>
                        Tướng liên quan:
                      </span>
                      <div className="avatar-strip">
                        {aiResult.referencedUnits.map((u) => (
                          <ChampionAvatar
                            key={u.apiName}
                            catalog={catalog}
                            name={u.nameVi}
                            apiName={u.apiName}
                            cost={u.cost}
                            size="xs"
                            showName
                            onSelect={onSelectChampion}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {aiResult.referencedComps.length > 0 && (
                    <div className="explorer-ref-group">
                      <span className="meta-subhead" style={{ margin: 0 }}>
                        Đội hình tham chiếu:
                      </span>
                      <div className="toolbar-group">
                        {aiResult.referencedComps.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            className="btn btn-sm"
                            onClick={() => onOpenCompInMeta(c)}
                          >
                            <span className={`tier-badge tier-${c.tier.toLowerCase()}`}>{c.tier}</span>
                            <span>
                              {c.nameVi} (Avg {c.avgPlace.toFixed(2)})
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {aiResult.referencedItems.length > 0 && (
                    <div className="explorer-ref-group">
                      <span className="meta-subhead" style={{ margin: 0 }}>
                        Trang bị:
                      </span>
                      <div className="toolbar-group">
                        {aiResult.referencedItems.slice(0, 5).map((it) => (
                          <span key={it.apiName} className="bis-item-pair">
                            <ItemIcon catalog={catalog} nameOrId={it.nameVi} size="xs" />
                            <span>
                              {it.nameVi} ({it.avgPlace.toFixed(2)})
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Sub-tab Switcher */}
      <div className="explorer-subtabs" role="tablist" aria-label="Chuyên mục Data Explorer & Bách khoa">
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'units'}
          className={`subtab-btn ${activeSubTab === 'units' ? 'active' : ''}`}
          onClick={() => onSubTabChange('units')}
        >
          <Users size={14} aria-hidden="true" />
          <span>Bảng Tướng Meta ({unitRows.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'forge'}
          className={`subtab-btn ${activeSubTab === 'forge' ? 'active' : ''}`}
          onClick={() => onSubTabChange('forge')}
        >
          <Hammer size={14} aria-hidden="true" />
          <span>Xưởng Ghép Đồ &amp; Cố vấn AI</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'augments'}
          className={`subtab-btn ${activeSubTab === 'augments' ? 'active' : ''}`}
          onClick={() => onSubTabChange('augments')}
        >
          <BookOpen size={14} aria-hidden="true" />
          <span>Bách khoa Lõi Set 19 ({catalog?.augments?.length ?? 0})</span>
        </button>
      </div>

      {/* Sub-tab 1: D1 Meta Units Explorer */}
      {activeSubTab === 'units' && (
        <>
          <AdBannerSlot plan={plan} slotName="EXPLORER-UNITS" onUpgradeClick={onGoPricing} />
          <section className="panel-card" aria-label="Bảng thông số tướng Meta trên Cloudflare D1">
            <div className="panel-head builder-roster-head">
              <div className="toolbar-group">
                <span className="panel-title">Thống kê hiệu suất Tướng (D1 Meta Units)</span>
                <span className="panel-meta">Bấm mặt tướng để xem chi tiết &amp; đội hình chứa tướng</span>
              </div>

              <div className="toolbar-group">
                <div className="meta-search-box" style={{ minWidth: '210px' }}>
                  <Search size={13} className="meta-search-icon" aria-hidden="true" />
                  <input
                    className="field-input meta-search-input"
                    value={unitSearch}
                    onChange={(e) => setUnitSearch(e.target.value)}
                    placeholder="Tìm tên tướng, tộc/hệ hoặc đồ..."
                    aria-label="Tìm tướng trong bảng thống kê Meta"
                  />
                </div>
                <div className="cost-filter-group" role="group" aria-label="Lọc theo giá vàng">
                  {[0, 1, 2, 3, 4, 5].map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`cost-filter-btn ${unitCost === c ? 'active' : ''}`}
                      onClick={() => setUnitCost(c)}
                    >
                      {c === 0 ? 'Tất cả' : c === 5 ? '5G+' : `${c}G`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {loadingUnits ? (
              <div style={{ padding: '24px', textAlign: 'center' }} className="panel-meta">
                Đang tải thống kê tướng từ Cloudflare D1...
              </div>
            ) : unitRows.length === 0 ? (
              <div style={{ padding: '24px', textAlign: 'center' }} className="panel-meta">
                Không tìm thấy tướng khớp bộ lọc.
              </div>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Tướng</th>
                      <th>Giá</th>
                      <th>Tộc / Hệ</th>
                      <th className="num">Hạng TB</th>
                      <th className="num">Top 4%</th>
                      <th className="num">Win #1%</th>
                      <th className="num">Pick%</th>
                      <th>Trang bị chuẩn (BiS)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unitRows.map((u) => (
                      <tr key={u.apiName}>
                        <td>
                          <div className="toolbar-group" style={{ gap: '9px' }}>
                            <ChampionAvatar
                              catalog={catalog}
                              name={u.nameVi}
                              apiName={u.apiName}
                              cost={u.cost}
                              size="sm"
                              onSelect={onSelectChampion}
                            />
                            <button
                              type="button"
                              className="table-link-btn"
                              onClick={() => onSelectChampion(u.nameVi)}
                            >
                              {u.nameVi}
                            </button>
                          </div>
                        </td>
                        <td className="mono">{u.cost}G</td>
                        <td>
                          <div className="toolbar-group" style={{ gap: '4px' }}>
                            {u.traits.map((tr) => (
                              <span key={tr} className="trait-tag">
                                {tr}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="num mono">
                          <strong>{u.avgPlace.toFixed(2)}</strong>
                        </td>
                        <td className="num mono">{u.top4Rate}%</td>
                        <td className="num mono">{u.winRate}%</td>
                        <td className="num mono">{u.pickRate}%</td>
                        <td>
                          <div className="bis-icon-strip" style={{ marginTop: 0 }}>
                            {u.topItems.slice(0, 3).map((it, i) => (
                              <span key={`${it}-${i}`} className="bis-item-pair">
                                <ItemIcon catalog={catalog} nameOrId={it} size="xs" />
                                <span>{it}</span>
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* Sub-tab 2: Embedded Item Forge & Pre-Game Strategy Advisor */}
      {activeSubTab === 'forge' && (
        <ItemForgeCoachView
          plan={plan}
          catalog={catalog}
          quota={quota}
          targetRank={targetRank}
          comps={comps}
          items={items}
          focusedComp={focusedComp}
          messages={messages}
          loadingAsk={loadingAsk}
          onTargetRankChange={onTargetRankChange}
          onClearFocusedComp={onClearFocusedComp}
          onAskQuestion={onAskStrategyQuestion}
          onSelectChampion={onSelectChampion}
          onGoPricing={onGoPricing}
        />
      )}

      {/* Sub-tab 3: Set 19 Vietnamese Augments Atlas (Strictly Compliant — Descriptions Only, ZERO Winrates) */}
      {activeSubTab === 'augments' && (
        <section className="panel-card" aria-label="Bách khoa Lõi Công Nghệ Set 19">
          <div className="panel-head builder-roster-head">
            <div className="toolbar-group">
              <span className="panel-title">
                Bách khoa Lõi Công Nghệ Set 19 ({filteredAugments.length} lõi)
              </span>
              <span className="policy-clean-badge">
                <ShieldCheck size={12} aria-hidden="true" />
                <span>Chỉ mô tả Riot Data Dragon · Không hiển thị tỉ lệ thắng Lõi (Chuẩn Riot Policy)</span>
              </span>
            </div>

            <div className="toolbar-group">
              <div className="meta-search-box" style={{ minWidth: '220px' }}>
                <Search size={13} className="meta-search-icon" aria-hidden="true" />
                <input
                  className="field-input meta-search-input"
                  value={augSearch}
                  onChange={(e) => {
                    setAugSearch(e.target.value);
                    setAugVisibleCount(48);
                  }}
                  placeholder="Tìm tên lõi hoặc hiệu ứng (VD: vàng, trang bị, kinh nghiệm)..."
                  aria-label="Tìm kiếm Lõi Công Nghệ Set 19"
                />
              </div>
              <div className="cost-filter-group" role="group" aria-label="Lọc bậc Lõi Công Nghệ">
                {(['ALL', 'Silver', 'Gold', 'Prismatic'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`cost-filter-btn ${augRarity === r ? 'active' : ''}`}
                    onClick={() => {
                      setAugRarity(r);
                      setAugVisibleCount(48);
                    }}
                  >
                    {RARITY_LABELS[r]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="augments-atlas-grid">
            {filteredAugments.slice(0, augVisibleCount).map((aug) => (
              <article key={aug.id} className={`augment-card rarity-${aug.rarity.toLowerCase()}`}>
                <img
                  src={aug.iconUrl}
                  alt={aug.name}
                  loading="lazy"
                  decoding="async"
                  className="augment-icon"
                />
                <div className="augment-content">
                  <div className="augment-head">
                    <strong className="augment-name">{aug.name}</strong>
                    <span className={`augment-rarity-tag rarity-${aug.rarity.toLowerCase()}`}>
                      {RARITY_LABELS[aug.rarity]}
                    </span>
                  </div>
                  <p className="augment-desc">{aug.description}</p>
                </div>
              </article>
            ))}
          </div>

          {filteredAugments.length > augVisibleCount && (
            <div style={{ padding: '0 14px 14px', textAlign: 'center' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setAugVisibleCount((c) => c + 48)}
              >
                Xem thêm Lõi Công Nghệ ({filteredAugments.length - augVisibleCount} lõi còn lại)
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
