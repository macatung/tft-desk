import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Info,
  Layers,
  Loader2,
  PictureInPicture2,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  autoCompleteBoard,
  computeClientActiveTraits,
  normalizeClientKey,
  resolveChampionAsset,
  saveTeamBuild,
} from '../services/apiClient';
import { buildCompanionFromBuilder, openMiniCompanion } from '../services/companionPip';
import type {
  BuilderUnitPlacement,
  CatalogPayload,
  ChampionAsset,
  OwnedMetaItem,
  PlanMode,
  QuotaStatus,
  SavedBuildRecord,
  TargetClimbRank,
} from '../types/api';
import { AdBannerSlot } from './AdBannerSlot';
import { ChampionAvatar, costBorderClass } from './ChampionAvatar';
import { ItemIcon } from './ItemIcon';
import { SafeMarkdown } from './SafeMarkdown';

interface TeamBuilderViewProps {
  plan: PlanMode;
  catalog: CatalogPayload | null;
  items: OwnedMetaItem[];
  quota: QuotaStatus | null;
  targetRank: TargetClimbRank;
  seedBuild: SavedBuildRecord | null;
  onQuotaUpdate: (q: QuotaStatus) => void;
  onSelectChampion: (name: string) => void;
  onNotify: (msg: string) => void;
  onGoPricing: () => void;
}

const PLAYSTYLES = ['Fast 8', 'Fast 9', 'Slow Roll Lv6', 'Slow Roll Lv7', 'Reroll Lv5'];

function isLikelyFrontline(traits: string[]): boolean {
  return traits.some((t) => /vệ sĩ|dũng sĩ|đấu sĩ|đồ tể/i.test(t));
}

function findNextEmptyCell(
  board: BuilderUnitPlacement[],
  preferFrontline: boolean
): { row: number; col: number } | null {
  const occupied = new Set(board.map((u) => `${u.row}-${u.col}`));
  const rowOrder = preferFrontline ? [0, 1, 2, 3] : [3, 2, 1, 0];
  const colOrder = preferFrontline ? [3, 2, 4, 1, 5, 0, 6] : [6, 0, 5, 1, 4, 2, 3];
  for (const row of rowOrder) {
    for (const col of colOrder) {
      if (!occupied.has(`${row}-${col}`)) return { row, col };
    }
  }
  return null;
}

export function TeamBuilderView({
  plan,
  catalog,
  items,
  quota,
  targetRank,
  seedBuild,
  onQuotaUpdate,
  onSelectChampion,
  onNotify,
  onGoPricing,
}: TeamBuilderViewProps) {
  const [title, setTitle] = useState('Khung bài ĐTCL tùy chỉnh');
  const [playstyle, setPlaystyle] = useState('Fast 8');
  const [targetLevel, setTargetLevel] = useState<8 | 9>(8);
  const [board, setBoard] = useState<BuilderUnitPlacement[]>([]);
  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number } | null>(null);

  // Roster & Item search filters
  const [champSearch, setChampSearch] = useState('');
  const [costFilter, setCostFilter] = useState<number>(0);
  const [itemSearch, setItemSearch] = useState('');

  // AI & D1 Save state
  const [aiLoading, setAiLoading] = useState(false);
  const [aiScore, setAiScore] = useState<number | null>(null);
  const [aiAdvice, setAiAdvice] = useState<string | null>(null);
  const [aiMeta, setAiMeta] = useState<{ model: string; provider: string; matched: string | null } | null>(
    null
  );
  const [saving, setSaving] = useState(false);
  const [savedSlug, setSavedSlug] = useState<string | null>(null);
  const [savedViews, setSavedViews] = useState<number | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Apply external seed build (from ?build=<slug> or "Mở trong Team Builder" on Meta tab)
  useEffect(() => {
    if (!seedBuild) return;
    setTitle(seedBuild.title);
    setPlaystyle(seedBuild.playstyle || 'Fast 8');
    setBoard(seedBuild.board);
    setAiScore(seedBuild.aiScore);
    setAiAdvice(seedBuild.aiSummary);
    setAiMeta(null);
    setSavedSlug(seedBuild.slug && !seedBuild.slug.startsWith('meta-') ? seedBuild.slug : null);
    setSavedViews(seedBuild.slug && !seedBuild.slug.startsWith('meta-') ? seedBuild.views : null);
    setSelectedCell(seedBuild.board[0] ? { row: seedBuild.board[0].row, col: seedBuild.board[0].col } : null);
  }, [seedBuild]);

  const cellMap = useMemo(() => {
    const map = new Map<string, BuilderUnitPlacement>();
    for (const u of board) {
      map.set(`${u.row}-${u.col}`, u);
    }
    return map;
  }, [board]);

  const selectedUnit = useMemo(() => {
    if (!selectedCell) return null;
    return cellMap.get(`${selectedCell.row}-${selectedCell.col}`) ?? null;
  }, [cellMap, selectedCell]);

  const activeTraits = useMemo(() => computeClientActiveTraits(board, catalog), [board, catalog]);

  const placedKeys = useMemo(
    () => new Set(board.map((u) => normalizeClientKey(u.unitName))),
    [board]
  );

  const filteredChampions = useMemo(() => {
    const q = champSearch.trim().toLowerCase();
    return (catalog?.champions ?? []).filter((c) => {
      if (costFilter > 0) {
        if (costFilter === 5 ? c.cost < 5 : c.cost !== costFilter) return false;
      }
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.traits ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [catalog, champSearch, costFilter]);

  const craftableItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return items
      .filter((it) => it.isCraftable)
      .filter((it) => !q || it.nameVi.toLowerCase().includes(q) || it.nameEn.toLowerCase().includes(q))
      .slice(0, 24);
  }, [items, itemSearch]);

  const handleCellClick = (row: number, col: number) => {
    const clickedUnit = cellMap.get(`${row}-${col}`);
    if (clickedUnit) {
      // Toggle selection or select clicked unit
      if (selectedCell && selectedCell.row === row && selectedCell.col === col) {
        setSelectedCell(null);
      } else {
        setSelectedCell({ row, col });
      }
      return;
    }

    // Empty cell clicked: if an occupied unit is currently selected, move it here!
    if (selectedUnit && selectedCell) {
      setBoard((prev) =>
        prev.map((u) =>
          u.row === selectedCell.row && u.col === selectedCell.col ? { ...u, row, col } : u
        )
      );
      setSelectedCell({ row, col });
      return;
    }

    // Otherwise select this empty cell as the placement target for the next roster click
    setSelectedCell({ row, col });
  };

  const handleRosterChampionClick = (champ: ChampionAsset) => {
    if (board.length >= 10) {
      onNotify('Bàn cờ đã đạt tối đa 10 tướng. Hãy gỡ bớt trước khi thêm.');
      return;
    }

    // Use currently selected empty cell if available; otherwise choose smart open hex
    let targetPos: { row: number; col: number } | null = null;
    if (selectedCell && !cellMap.has(`${selectedCell.row}-${selectedCell.col}`)) {
      targetPos = selectedCell;
    } else {
      targetPos = findNextEmptyCell(board, isLikelyFrontline(champ.traits ?? []));
    }

    if (!targetPos) return;

    const newUnit: BuilderUnitPlacement = {
      unitName: champ.name,
      apiName: champ.id,
      cost: champ.cost,
      row: targetPos.row,
      col: targetPos.col,
      stars: 2,
      items: [],
    };
    setBoard((prev) => [...prev, newUnit]);
    setSelectedCell(targetPos);
  };

  const handleSetStars = (stars: number) => {
    if (!selectedCell) return;
    setBoard((prev) =>
      prev.map((u) =>
        u.row === selectedCell.row && u.col === selectedCell.col ? { ...u, stars } : u
      )
    );
  };

  const handleAddItemToSelected = (itemName: string) => {
    if (!selectedCell) return;
    setBoard((prev) =>
      prev.map((u) => {
        if (u.row !== selectedCell.row || u.col !== selectedCell.col) return u;
        if (u.items.length >= 3) return u;
        return { ...u, items: [...u.items, itemName] };
      })
    );
  };

  const handleRemoveItemFromSelected = (idx: number) => {
    if (!selectedCell) return;
    setBoard((prev) =>
      prev.map((u) => {
        if (u.row !== selectedCell.row || u.col !== selectedCell.col) return u;
        return { ...u, items: u.items.filter((_, i) => i !== idx) };
      })
    );
  };

  const handleRemoveSelectedUnit = () => {
    if (!selectedCell) return;
    setBoard((prev) =>
      prev.filter((u) => !(u.row === selectedCell.row && u.col === selectedCell.col))
    );
    setSelectedCell(null);
  };

  const handleAiAutoComplete = async () => {
    setAiLoading(true);
    try {
      const res = await autoCompleteBoard(plan, {
        board,
        targetLevel,
        targetRank,
      });
      setTitle(res.title);
      setPlaystyle(res.playstyle);
      setBoard(res.board);
      setAiScore(res.boardScore);
      setAiAdvice(res.adviceMarkdown);
      setAiMeta({
        model: res.modelUsed,
        provider: res.providerUsed,
        matched: res.matchedMetaCompName,
      });
      onQuotaUpdate(res.quota);
      if (res.board[0]) {
        setSelectedCell({ row: res.board[0].row, col: res.board[0].col });
      }
      onNotify(`AI đã hoàn thiện khung ${res.board.length} tướng · Điểm khung ${res.boardScore}/100.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể chạy AI Team Builder.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSaveAndShare = async () => {
    if (board.length === 0) {
      onNotify('Hãy đặt ít nhất 1 tướng lên bàn cờ 4×7 trước khi lưu.');
      return;
    }
    setSaving(true);
    try {
      const { build } = await saveTeamBuild(plan, {
        title,
        playstyle,
        board,
        aiScore,
        aiSummary: aiAdvice,
      });
      setSavedSlug(build.slug);
      setSavedViews(build.views);
      const shareUrl = `${window.location.origin}/?build=${build.slug}`;
      window.history.replaceState(null, '', `/?build=${build.slug}`);
      try {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2600);
        onNotify(`Đã lưu vào Cloudflare D1 và sao chép link chia sẻ: /?build=${build.slug}`);
      } catch {
        onNotify(`Đã lưu vào Cloudflare D1! Mã chia sẻ: /?build=${build.slug}`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lưu đội hình thất bại.');
    } finally {
      setSaving(false);
    }
  };

  const handlePinMiniCompanion = async () => {
    if (board.length === 0) {
      onNotify('Hãy đặt tướng hoặc bấm "AI Hoàn thiện khung bài" trước khi ghim Mini Companion.');
      return;
    }
    const payload = buildCompanionFromBuilder(title, playstyle, board, activeTraits, catalog);
    const res = await openMiniCompanion(payload);
    if (res.ok) {
      onNotify(
        res.mode === 'pip'
          ? 'Đã mở cửa sổ nổi Mini Companion (Picture-in-Picture · Không quảng cáo).'
          : 'Đã mở cửa sổ Mini Companion (Không quảng cáo).'
      );
    } else if (res.error) {
      onNotify(res.error);
    }
  };

  const handleClearBoard = () => {
    setBoard([]);
    setSelectedCell(null);
    setAiScore(null);
    setAiAdvice(null);
    setAiMeta(null);
    setSavedSlug(null);
    setSavedViews(null);
    setTitle('Khung bài ĐTCL tùy chỉnh');
    if (window.location.search.includes('build=')) {
      window.history.replaceState(null, '', '/');
    }
  };

  const frontlineCount = board.filter((u) => u.row <= 1).length;
  const backlineCount = board.filter((u) => u.row >= 2).length;
  const selectedAsset = selectedUnit
    ? resolveChampionAsset(catalog, selectedUnit.apiName || selectedUnit.unitName)
    : null;

  return (
    <div className="page-container">
      <AdBannerSlot plan={plan} slotName="BUILDER-TOP" onUpgradeClick={onGoPricing} />

      {/* Builder Toolbar */}
      <section className="panel-card" aria-label="Thanh công cụ AI Team Builder 4x7">
        <div className="builder-toolbar">
          <div className="builder-title-group">
            <label htmlFor="builder-title-input" className="sr-only">
              Tên đội hình tùy chỉnh
            </label>
            <input
              id="builder-title-input"
              className="field-input builder-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Đặt tên khung bài của bạn..."
            />

            <select
              aria-label="Lối đánh khung bài"
              className="select-compact"
              value={playstyle}
              onChange={(e) => setPlaystyle(e.target.value)}
            >
              {PLAYSTYLES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <div className="level-toggle" role="group" aria-label="Cấp độ mục tiêu AI hoàn thiện">
              <button
                type="button"
                className={`level-toggle-btn ${targetLevel === 8 ? 'active' : ''}`}
                onClick={() => setTargetLevel(8)}
              >
                Lv8
              </button>
              <button
                type="button"
                className={`level-toggle-btn ${targetLevel === 9 ? 'active' : ''}`}
                onClick={() => setTargetLevel(9)}
              >
                Lv9
              </button>
            </div>
          </div>

          <div className="toolbar-group">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void handleAiAutoComplete()}
              disabled={aiLoading}
            >
              {aiLoading ? (
                <Loader2 size={14} className="spin" aria-hidden="true" />
              ) : (
                <Sparkles size={14} aria-hidden="true" />
              )}
              <span>{aiLoading ? 'AI đang xếp khung...' : 'AI Hoàn thiện khung bài & Xếp 4×7'}</span>
            </button>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void handleSaveAndShare()}
              disabled={saving || board.length === 0}
            >
              {saving ? (
                <Loader2 size={13} className="spin" aria-hidden="true" />
              ) : copiedLink ? (
                <Check size={13} aria-hidden="true" />
              ) : (
                <Save size={13} aria-hidden="true" />
              )}
              <span>{copiedLink ? 'Đã copy link!' : 'Lưu & Copy link'}</span>
            </button>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void handlePinMiniCompanion()}
              disabled={board.length === 0}
              title="Mở cửa sổ nổi Picture-in-Picture sạch quảng cáo để theo dõi ngoài game"
            >
              <PictureInPicture2 size={13} aria-hidden="true" />
              <span>Ghim Mini Companion</span>
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleClearBoard}
              disabled={board.length === 0}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>Xóa bàn</span>
            </button>
          </div>
        </div>

        {savedSlug && (
          <div className="builder-share-strip">
            <span className="mono">
              Đã lưu D1: <strong>/?build={savedSlug}</strong>
              {savedViews ? ` · ${savedViews} lượt xem` : ''}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                const url = `${window.location.origin}/?build=${savedSlug}`;
                void navigator.clipboard.writeText(url).then(() => {
                  onNotify(`Đã sao chép đường dẫn: ${url}`);
                });
              }}
            >
              <Copy size={12} aria-hidden="true" />
              <span>Copy lại URL</span>
            </button>
          </div>
        )}
      </section>

      {/* Main 2-Column Workspace: Live Traits + Interactive 4x7 Hex Board */}
      <div className="builder-workspace">
        {/* Left Sidebar: Live Traits & Composition Metrics */}
        <aside className="panel-card builder-traits-panel" aria-label="Tộc hệ đang kích hoạt">
          <div className="panel-head">
            <span className="panel-title">
              <Layers size={14} aria-hidden="true" />
              <span>Tộc / Hệ kích hoạt</span>
            </span>
            <span className="panel-meta mono">
              {board.length}/{targetLevel} tướng
            </span>
          </div>

          <div className="builder-traits-body">
            <div className="builder-mini-metrics mono">
              <span>Tuyến đầu: {frontlineCount}</span>
              <span>Tuyến sau: {backlineCount}</span>
              {aiScore !== null && <span className="score-pill">Điểm khung: {aiScore}/100</span>}
            </div>

            {activeTraits.length === 0 ? (
              <div className="builder-empty-traits">
                Chọn 2–3 tướng bất kỳ ở kho tướng bên dưới (hoặc bấm thẳng{' '}
                <strong>"AI Hoàn thiện khung bài"</strong>) để hệ thống tự kích Tộc/Hệ và xếp ô 4×7.
              </div>
            ) : (
              <div className="trait-live-list">
                {activeTraits.map((tr) => (
                  <div
                    key={tr.name}
                    className={`trait-live-row ${tr.count >= 4 ? 'tier-gold' : tr.count >= 2 ? 'tier-active' : ''}`}
                  >
                    <div className="toolbar-group" style={{ gap: '7px' }}>
                      {tr.iconUrl && (
                        <img
                          src={tr.iconUrl}
                          alt={tr.name}
                          className="trait-mini-icon"
                          loading="lazy"
                        />
                      )}
                      <span className="trait-live-name">{tr.name}</span>
                    </div>
                    <span className="trait-live-count mono">{tr.count}</span>
                  </div>
                ))}
              </div>
            )}

            {quota && (
              <div className="panel-meta" style={{ marginTop: 'auto', paddingTop: '8px' }}>
                Hạn mức AI hôm nay: {quota.remaining}/{quota.dailyLimit} lượt
              </div>
            )}
          </div>
        </aside>

        {/* Right: Interactive 4x7 Hex Board + Selected Unit Editor */}
        <section className="panel-card builder-board-panel" aria-label="Bàn cờ tương tác 4x7">
          <div className="panel-head">
            <span className="panel-title">Bàn cờ 4×7 tương tác (Hàng 1 Tuyến đầu → Hàng 4 Tuyến sau)</span>
            <span className="panel-meta">
              {selectedUnit
                ? `Đang chọn ${selectedUnit.unitName} · Bấm ô trống bất kỳ để di chuyển`
                : selectedCell
                  ? `Đang chọn ô H${selectedCell.row + 1}·${selectedCell.col + 1} · Bấm tướng bên dưới để đặt`
                  : 'Bấm tướng để xếp · Bấm tướng trên bàn để lắp đồ hoặc di chuyển'}
            </span>
          </div>

          <div className="builder-board-body">
            <div className="hex-board builder-hex-board" role="grid" aria-label="Bàn cờ Team Builder 4x7">
              {[0, 1, 2, 3].map((row) => (
                <div
                  key={row}
                  className={`hex-row ${row % 2 === 1 ? 'offset' : ''}`}
                  role="row"
                >
                  {[0, 1, 2, 3, 4, 5, 6].map((col) => {
                    const unit = cellMap.get(`${row}-${col}`);
                    const isSelected = selectedCell?.row === row && selectedCell?.col === col;
                    return (
                      <button
                        key={col}
                        type="button"
                        role="gridcell"
                        aria-selected={isSelected}
                        className={`hex-cell hex-cell-builder ${
                          unit ? `occupied ${costBorderClass(unit.cost)}` : ''
                        } ${isSelected ? 'selected-hex' : ''}`}
                        onClick={() => handleCellClick(row, col)}
                        title={
                          unit
                            ? `${unit.unitName} (${unit.stars}★) — Bấm chọn để sửa đồ hoặc di chuyển`
                            : `Ô trống H${row + 1}·${col + 1}`
                        }
                      >
                        {unit ? (
                          <ChampionAvatar
                            catalog={catalog}
                            name={unit.unitName}
                            apiName={unit.apiName}
                            cost={unit.cost}
                            stars={unit.stars}
                            items={unit.items}
                            size="xs"
                            showName
                          />
                        ) : (
                          <span className="hex-coord mono">
                            {row + 1}.{col + 1}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            {/* Selected Unit Inspector & Item Equipper */}
            {selectedUnit && (
              <div className="builder-unit-editor">
                <div className="builder-unit-editor-head">
                  <div className="toolbar-group" style={{ gap: '10px' }}>
                    <ChampionAvatar
                      catalog={catalog}
                      name={selectedUnit.unitName}
                      apiName={selectedUnit.apiName}
                      cost={selectedUnit.cost}
                      stars={selectedUnit.stars}
                      size="sm"
                    />
                    <div>
                      <div className="builder-editor-name">
                        {selectedUnit.unitName}{' '}
                        <span className="mono panel-meta">
                          ({selectedUnit.cost}G · H{selectedUnit.row + 1}·Ô{selectedUnit.col + 1})
                        </span>
                      </div>
                      <div className="panel-meta">
                        Tộc/Hệ: {(selectedAsset?.traits ?? []).join(' · ') || 'Set 19'}
                      </div>
                    </div>
                  </div>

                  <div className="toolbar-group">
                    <div className="level-toggle" role="group" aria-label="Cấp sao tướng">
                      {[1, 2, 3].map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={`level-toggle-btn ${selectedUnit.stars === st ? 'active' : ''}`}
                          onClick={() => handleSetStars(st)}
                        >
                          {st}★
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onSelectChampion(selectedUnit.unitName)}
                    >
                      <Info size={13} aria-hidden="true" />
                      <span>Chi tiết</span>
                    </button>

                    <button
                      type="button"
                      className="btn btn-ghost btn-sm text-danger"
                      onClick={handleRemoveSelectedUnit}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      <span>Gỡ</span>
                    </button>
                  </div>
                </div>

                {/* Equipped Items + Quick Picker */}
                <div className="builder-items-editor">
                  <div className="builder-equipped-row">
                    <span className="meta-subhead" style={{ margin: 0 }}>
                      Trang bị ({selectedUnit.items.length}/3):
                    </span>
                    {selectedUnit.items.length === 0 ? (
                      <span className="panel-meta">Chọn tối đa 3 trang bị bên dưới</span>
                    ) : (
                      <div className="toolbar-group">
                        {selectedUnit.items.map((itName, idx) => (
                          <button
                            key={`${itName}-${idx}`}
                            type="button"
                            className="equipped-item-chip"
                            onClick={() => handleRemoveItemFromSelected(idx)}
                            title="Bấm để tháo trang bị"
                          >
                            <ItemIcon catalog={catalog} nameOrId={itName} size="xs" />
                            <span>{itName}</span>
                            <span aria-hidden="true">×</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {selectedUnit.items.length < 3 && (
                    <div className="builder-item-picker">
                      <input
                        className="field-input builder-item-search"
                        value={itemSearch}
                        onChange={(e) => setItemSearch(e.target.value)}
                        placeholder="Lọc nhanh trang bị ghép (VD: Cuồng Đao, Vô Cực, Giáp Máu)..."
                        aria-label="Tìm trang bị để lắp cho tướng"
                      />
                      <div className="builder-item-grid">
                        {craftableItems.map((it) => (
                          <button
                            key={it.apiName}
                            type="button"
                            className="builder-item-btn"
                            onClick={() => handleAddItemToSelected(it.nameVi)}
                            title={`${it.nameVi} (${it.recipe.join(' + ')}) · Avg ${it.avgPlace.toFixed(2)}`}
                          >
                            <ItemIcon catalog={catalog} nameOrId={it.nameVi} size="sm" />
                            <span>{it.nameVi}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* AI Auto-Complete Evaluation Card */}
            {aiAdvice && (
              <div className="builder-ai-card">
                <div className="builder-ai-head">
                  <div className="toolbar-group">
                    <Sparkles size={14} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                    <strong>
                      Đánh giá khung bài từ AI
                      {aiScore !== null ? ` · ${aiScore}/100` : ''}
                    </strong>
                    {aiMeta?.matched && (
                      <span className="meta-style-tag">Khớp Meta: {aiMeta.matched}</span>
                    )}
                  </div>
                  {aiMeta && (
                    <span className="panel-meta mono">
                      {aiMeta.provider} · {aiMeta.model}
                    </span>
                  )}
                </div>
                <SafeMarkdown text={aiAdvice} />
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Bottom: Full 94 Set 19 Champion Portrait Roster */}
      <section className="panel-card" aria-label="Kho mặt tướng Set 19 Riot Data Dragon">
        <div className="panel-head builder-roster-head">
          <div className="toolbar-group">
            <span className="panel-title">
              Kho mặt tướng Set 19 ({filteredChampions.length}/{catalog?.champions.length ?? 0})
            </span>
            <span className="panel-meta">Bấm mặt tướng để đặt nhanh lên bàn cờ 4×7</span>
          </div>

          <div className="toolbar-group">
            <div className="meta-search-box" style={{ minWidth: '210px' }}>
              <Search size={13} className="meta-search-icon" aria-hidden="true" />
              <input
                className="field-input meta-search-input"
                value={champSearch}
                onChange={(e) => setChampSearch(e.target.value)}
                placeholder="Tìm tướng hoặc tộc/hệ..."
                aria-label="Tìm tướng trong kho Set 19"
              />
            </div>

            <div className="cost-filter-group" role="group" aria-label="Lọc tướng theo giá vàng">
              {[0, 1, 2, 3, 4, 5].map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`cost-filter-btn ${costFilter === c ? 'active' : ''}`}
                  onClick={() => setCostFilter(c)}
                >
                  {c === 0 ? 'Tất cả' : c === 5 ? '5G+' : `${c}G`}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="builder-roster-grid">
          {filteredChampions.map((champ) => {
            const onBoard = placedKeys.has(normalizeClientKey(champ.name));
            return (
              <button
                key={champ.id}
                type="button"
                className={`roster-champ-tile ${onBoard ? 'on-board' : ''}`}
                onClick={() => handleRosterChampionClick(champ)}
                title={`${champ.name} (${champ.cost}G · ${(champ.traits ?? []).join(', ') || 'Set 19'}) — Bấm đặt lên bàn`}
              >
                <div className={`champ-avatar-frame avatar-sm ${costBorderClass(champ.cost)}`}>
                  <img
                    src={champ.iconUrl}
                    alt={champ.name}
                    loading="lazy"
                    decoding="async"
                    className="champ-avatar-img"
                  />
                </div>
                <span className="roster-champ-name">{champ.name}</span>
                <span className="roster-champ-cost mono">{champ.cost}G</span>
                {onBoard && <span className="roster-placed-dot" aria-label="Đã có trên bàn" />}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
