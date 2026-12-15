import { useMemo, useRef, useState } from 'react';
import { Hammer, Loader2, RotateCcw, Send, Sparkles } from 'lucide-react';
import type {
  CatalogPayload,
  OwnedMetaComp,
  OwnedMetaItem,
  PlanMode,
  QuotaStatus,
  StrategyMessage,
  TargetClimbRank,
} from '../types/api';
import { AdBannerSlot } from './AdBannerSlot';
import { ChampionAvatar } from './ChampionAvatar';
import { ItemIcon } from './ItemIcon';
import { SafeMarkdown } from './SafeMarkdown';

interface ItemForgeCoachViewProps {
  plan: PlanMode;
  catalog: CatalogPayload | null;
  quota: QuotaStatus | null;
  targetRank: TargetClimbRank;
  comps: OwnedMetaComp[];
  items: OwnedMetaItem[];
  focusedComp: OwnedMetaComp | null;
  messages: StrategyMessage[];
  loadingAsk: boolean;
  onTargetRankChange: (rank: TargetClimbRank) => void;
  onClearFocusedComp: () => void;
  onAskQuestion: (question: string, selectedComponents: string[], compId?: string) => void;
  onSelectChampion: (name: string) => void;
  onGoPricing: () => void;
}

const BASE_COMPONENTS = [
  'Kiếm B.F.',
  'Cung Gỗ',
  'Gậy Quá Khổ',
  'Nước Mắt Nữ Thần',
  'Giáp Lưới',
  'Áo Choàng Bạc',
  'Đai Khổng Lồ',
  'Găng Đấu Tập',
];

const STARTER_QUESTIONS = [
  'Với các mảnh đồ mình chọn, nên ưu tiên ghép món nào giữ máu đầu trận?',
  'Sự khác nhau khi vận hành Fast 8 so với Slow Roll Lv6 ở rank Cao Thủ/Thách Đấu là gì?',
  'Khi bị 2 nhà tranh bài chủ lực ở Stage 3-2 thì xoay sang bài nào tối ưu nhất?',
  'Làm sao chuyển hóa thế bài Top 4 thành Top 1 bằng khung Lv9?',
];

export function ItemForgeCoachView({
  plan,
  catalog,
  quota,
  targetRank,
  comps,
  items,
  focusedComp,
  messages,
  loadingAsk,
  onTargetRankChange,
  onClearFocusedComp,
  onAskQuestion,
  onSelectChampion,
  onGoPricing,
}: ItemForgeCoachViewProps) {
  const [selectedComponents, setSelectedComponents] = useState<string[]>([
    'Cung Gỗ',
    'Gậy Quá Khổ',
    'Kiếm B.F.',
    'Găng Đấu Tập',
  ]);
  const [question, setQuestion] = useState('');
  const formRef = useRef<HTMLFormElement | null>(null);

  const toggleComponent = (compName: string) => {
    setSelectedComponents((prev) => {
      const count = prev.filter((x) => x === compName).length;
      if (count >= 2) {
        return prev.filter((x) => x !== compName);
      }
      return [...prev, compName];
    });
  };

  const craftableMatches = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of selectedComponents) {
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }

    return items
      .filter((it) => {
        if (!it.isCraftable || it.recipe.length !== 2) return false;
        const [a, b] = it.recipe;
        if (a === b) return (counts.get(a) ?? 0) >= 2;
        return (counts.get(a) ?? 0) >= 1 && (counts.get(b) ?? 0) >= 1;
      })
      .sort((a, b) => a.avgPlace - b.avgPlace);
  }, [items, selectedComponents]);

  const matchingComps = useMemo(() => {
    if (craftableMatches.length === 0) return comps.slice(0, 3);
    const matchNames = new Set(craftableMatches.map((m) => m.nameVi));
    return [...comps]
      .map((c) => {
        const hits = c.bisBuilds.reduce(
          (acc, b) => acc + b.items.filter((it) => matchNames.has(it)).length,
          0
        );
        return { comp: c, hits };
      })
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits || a.comp.avgPlace - b.comp.avgPlace)
      .slice(0, 4)
      .map((x) => x.comp);
  }, [comps, craftableMatches]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || loadingAsk) return;
    onAskQuestion(trimmed, selectedComponents, focusedComp?.id);
    setQuestion('');
  };

  // IME-safe Enter-to-submit (per Modern Web Guidance)
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
      formRef.current?.requestSubmit();
    }
  };

  return (
    <div className="page-container">
      <AdBannerSlot plan={plan} slotName="FORGE-TOP" onUpgradeClick={onGoPricing} />

      <div className="forge-grid">
        {/* Left: Interactive Component Forge with Real Riot Icons */}
        <section className="panel-card" aria-label="Xưởng mô phỏng ghép mảnh trang bị">
          <div className="panel-head">
            <span className="panel-title">
              <Hammer size={14} aria-hidden="true" />
              <span>Xưởng ghép mảnh đồ (chọn 1–2 mảnh giống nhau)</span>
            </span>
            {selectedComponents.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedComponents([])}
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>Xóa chọn</span>
              </button>
            )}
          </div>

          <div className="forge-body">
            <div className="component-grid">
              {BASE_COMPONENTS.map((comp) => {
                const count = selectedComponents.filter((x) => x === comp).length;
                return (
                  <button
                    key={comp}
                    type="button"
                    className={`component-btn ${count > 0 ? 'selected' : ''}`}
                    onClick={() => toggleComponent(comp)}
                  >
                    <span className="toolbar-group" style={{ gap: '7px' }}>
                      <ItemIcon catalog={catalog} nameOrId={comp} size="sm" />
                      <span>{comp}</span>
                    </span>
                    {count > 0 && <span className="comp-count mono">×{count}</span>}
                  </button>
                );
              })}
            </div>

            <div className="meta-subhead" style={{ marginTop: '14px' }}>
              <span>Trang bị ghép được ({craftableMatches.length}) · xếp theo Avg D1</span>
            </div>

            {craftableMatches.length === 0 ? (
              <div className="panel-meta" style={{ padding: '12px 0' }}>
                Chọn ít nhất 2 mảnh trang bị bên trên để xem các món ghép được và đội hình phù hợp.
              </div>
            ) : (
              <div className="craft-list">
                {craftableMatches.map((it) => (
                  <div key={it.apiName} className="craft-row">
                    <div className="toolbar-group">
                      <span className={`tier-badge tier-${it.tier.toLowerCase()}`}>{it.tier}</span>
                      <ItemIcon catalog={catalog} nameOrId={it.nameVi} size="md" />
                      <div>
                        <div className="craft-name">{it.nameVi}</div>
                        <div className="craft-recipe-icons">
                          {it.recipe.map((r, i) => (
                            <span key={`${r}-${i}`} className="bis-item-pair">
                              <ItemIcon catalog={catalog} nameOrId={r} size="xs" />
                              <span>{r}</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="mono craft-stats">
                      <span>Avg {it.avgPlace.toFixed(2)}</span>
                      <span>Top4 {it.top4Rate}%</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="meta-subhead" style={{ marginTop: '14px' }}>
              <span>Đội hình Meta hợp các mảnh đồ này</span>
            </div>
            <div className="forge-comp-list">
              {matchingComps.map((c) => (
                <div key={c.id} className="forge-comp-visual-card">
                  <div className="forge-comp-top">
                    <div className="toolbar-group">
                      <span className={`tier-badge tier-${c.tier.toLowerCase()}`}>{c.tier}</span>
                      <div>
                        <strong>{c.nameVi}</strong>
                        <div className="panel-meta">
                          {c.playstyle} · Avg {c.avgPlace.toFixed(2)} · Top4 {c.top4Rate}%
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={loadingAsk}
                      onClick={() =>
                        onAskQuestion(
                          `Tôi đang nghiên cứu bài ${c.nameVi} với các mảnh đồ đã chọn (${selectedComponents.join(', ')}). Nên ưu tiên ghép món nào trước và vận hành từng giai đoạn ra sao?`,
                          selectedComponents,
                          c.id
                        )
                      }
                    >
                      Hỏi AI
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
                        size="xs"
                        onSelect={onSelectChampion}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Right: Riot-Compliant Pre-Game & Learning AI Strategy Advisor */}
        <section className="panel-card advisor-card" aria-label="Hỏi đáp chiến thuật ĐTCL với AI">
          <div className="panel-head">
            <span className="panel-title">
              <Sparkles size={14} aria-hidden="true" />
              <span>Cố vấn chiến thuật theo Mục tiêu Rank</span>
            </span>

            <div className="toolbar-group">
              <select
                aria-label="Mục tiêu rank cho cố vấn AI"
                className="select-compact"
                value={targetRank}
                onChange={(e) => onTargetRankChange(e.target.value as TargetClimbRank)}
              >
                <option value="PLATINUM">Mục tiêu: Bạch Kim</option>
                <option value="DIAMOND">Mục tiêu: Kim Cương</option>
                <option value="MASTER">Mục tiêu: Cao Thủ</option>
                <option value="GRANDMASTER">Mục tiêu: Đại Cao Thủ</option>
                <option value="CHALLENGER">Mục tiêu: Thách Đấu</option>
              </select>
              {quota && (
                <span className="panel-meta">
                  Còn {quota.remaining}/{quota.dailyLimit}
                </span>
              )}
            </div>
          </div>

          {focusedComp && (
            <div className="focused-comp-bar">
              <span>
                Đang nghiên cứu: <strong>[{focusedComp.tier}] {focusedComp.nameVi}</strong> (
                {focusedComp.playstyle})
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onClearFocusedComp}
              >
                Bỏ chọn
              </button>
            </div>
          )}

          <div className="advisor-feed scroller">
            {messages.length === 0 ? (
              <div className="advisor-empty">
                <h3>Học cách ghép đồ, giữ kinh tế &amp; xoay bài theo chuẩn Top Rank</h3>
                <p>
                  AI điều chỉnh chiều sâu tư duy theo đúng mục tiêu rank bạn chọn và đối chiếu bảng
                  Meta D1. Hoàn toàn hợp lệ chính sách Riot Games.
                </p>
                <div className="starter-q-list">
                  {STARTER_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      className="starter-q-btn"
                      disabled={loadingAsk}
                      onClick={() => onAskQuestion(q, selectedComponents, focusedComp?.id)}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <article
                  key={m.id}
                  className={`msg-card ${m.role} ${m.isError ? 'error' : ''}`}
                >
                  <div className="msg-meta">
                    <strong>{m.role === 'user' ? 'Bạn' : 'AI Strategy Coach'}</strong>
                    <span className="mono">
                      {m.modelUsed ? `${m.providerUsed} · ${m.modelUsed}` : ''}
                    </span>
                  </div>
                  {m.role === 'assistant' && !m.isError ? (
                    <SafeMarkdown text={m.text} />
                  ) : (
                    <p style={{ margin: 0 }}>{m.text}</p>
                  )}
                </article>
              ))
            )}
          </div>

          <form ref={formRef} className="advisor-composer" onSubmit={handleSubmit}>
            <label htmlFor="strategy-input" className="sr-only">
              Nhập câu hỏi chiến thuật ĐTCL
            </label>
            <textarea
              id="strategy-input"
              className="composer-input"
              rows={2}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Hỏi về cách ghép đồ, nhịp lên cấp, điều kiện xoay bài... (Enter để gửi)"
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={loadingAsk || !question.trim()}
            >
              {loadingAsk ? (
                <Loader2 size={14} className="spin" aria-hidden="true" />
              ) : (
                <Send size={14} aria-hidden="true" />
              )}
              <span>{loadingAsk ? 'Đang trả lời...' : 'Gửi'}</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
