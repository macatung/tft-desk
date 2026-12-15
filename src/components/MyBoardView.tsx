import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  Camera,
  Check,
  Hammer,
  ImagePlus,
  Layers,
  Loader2,
  Monitor,
  MonitorOff,
  PictureInPicture2,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { adviseMyBoardApi, normalizeClientKey, resolveChampionAsset } from '../services/apiClient';
import { buildCompanionFromBuilder, openMiniCompanion } from '../services/companionPip';
import { captureVideoFrameJpeg } from '../services/geminiLiveClient';
import { BASE_COMPONENTS, LIVE_STAGES } from '../services/liveMatchMath';
import { analyzeMyCurrentBoard } from '../services/myBoardSolver';
import type {
  BuilderUnitPlacement,
  CatalogPayload,
  ChampionAsset,
  LiveStageId,
  MyBoardBenchUnit,
  OwnedMetaComp,
  OwnedMetaItem,
  PlanMode,
  QuotaStatus,
} from '../types/api';
import { AdBannerSlot } from './AdBannerSlot';
import { ChampionAvatar, costBorderClass } from './ChampionAvatar';
import { ItemIcon } from './ItemIcon';
import { SafeMarkdown } from './SafeMarkdown';

interface MyBoardViewProps {
  plan: PlanMode;
  catalog: CatalogPayload | null;
  comps: OwnedMetaComp[];
  items: OwnedMetaItem[];
  quota: QuotaStatus | null;
  onQuotaUpdate: (q: QuotaStatus) => void;
  onPinToLiveCoach: (comp: OwnedMetaComp) => void;
  onSelectChampion: (name: string) => void;
  onNotify: (msg: string) => void;
  onGoPricing: () => void;
}

const STARTER_BOARD: BuilderUnitPlacement[] = [
  { unitName: 'Galio', apiName: 'DA_Galio19', cost: 4, row: 0, col: 2, stars: 2, items: ['Giáp Máu Warmog'] },
  { unitName: 'Thresh', apiName: 'DA_Thresh19', cost: 4, row: 0, col: 3, stars: 1, items: [] },
  { unitName: "K'Sante", apiName: 'DA_KSante19', cost: 2, row: 0, col: 4, stars: 2, items: [] },
  { unitName: 'Vladimir', apiName: 'DA_Vladimir19', cost: 3, row: 1, col: 3, stars: 2, items: [] },
  { unitName: 'Samira', apiName: 'DA_Samira19', cost: 2, row: 3, col: 0, stars: 2, items: [] },
  { unitName: 'Jhin', apiName: 'DA_Jhin19', cost: 4, row: 3, col: 6, stars: 1, items: ['Vô Cực Kiếm'] },
];

const STARTER_BENCH: MyBoardBenchUnit[] = [
  { id: 'bench-jhin-1', unitName: 'Jhin', apiName: 'DA_Jhin19', cost: 4, stars: 1 },
  { id: 'bench-nasus-1', unitName: 'Nasus', apiName: 'DA_Nasus19', cost: 3, stars: 1 },
];

const STARTER_LOOSE = ['Cung Gỗ', 'Găng Đấu Tập', 'Giáp Lưới', 'Áo Choàng Bạc'];

function isFrontlineTraits(traits: string[]): boolean {
  return traits.some((t) => /vệ sĩ|dũng sĩ|đấu sĩ|đồ tể/i.test(t));
}

function findNextFreeHex(
  board: BuilderUnitPlacement[],
  preferFrontline: boolean
): { row: number; col: number } | null {
  const occ = new Set(board.map((u) => `${u.row}-${u.col}`));
  const rows = preferFrontline ? [0, 1, 2, 3] : [3, 2, 1, 0];
  const cols = preferFrontline ? [3, 2, 4, 1, 5, 0, 6] : [6, 0, 5, 1, 4, 2, 3];
  for (const row of rows) {
    for (const col of cols) {
      if (!occ.has(`${row}-${col}`)) return { row, col };
    }
  }
  return null;
}

export function MyBoardView({
  plan,
  catalog,
  comps,
  items,
  quota,
  onQuotaUpdate,
  onPinToLiveCoach,
  onSelectChampion,
  onNotify,
  onGoPricing,
}: MyBoardViewProps) {
  const [stage, setStage] = useState<LiveStageId>('3-2');
  const [level, setLevel] = useState<number>(6);
  const [gold, setGold] = useState<number>(30);
  const [hp, setHp] = useState<number>(76);

  const [board, setBoard] = useState<BuilderUnitPlacement[]>(STARTER_BOARD);
  const [bench, setBench] = useState<MyBoardBenchUnit[]>(STARTER_BENCH);
  const [looseComponents, setLooseComponents] = useState<string[]>(STARTER_LOOSE);

  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number } | null>({
    row: 3,
    col: 6,
  });
  const [addTarget, setAddTarget] = useState<'board' | 'bench'>('board');
  const [champSearch, setChampSearch] = useState('');
  const [costFilter, setCostFilter] = useState<number>(0);
  const [itemSearch, setItemSearch] = useState('');

  // DeepSeek AI Advisor & Optional Screen Capture
  const [aiNote, setAiNote] = useState('');
  const [sessionApiKey, setSessionApiKey] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<{
    markdown: string;
    meta: string;
    recommendedCompId: string | null;
  } | null>(null);

  const [screenActive, setScreenActive] = useState(false);
  const [capturedBoardImg, setCapturedBoardImg] = useState<string | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (screenStreamRef.current) {
        for (const t of screenStreamRef.current.getTracks()) t.stop();
      }
    };
  }, []);

  const report = useMemo(
    () =>
      analyzeMyCurrentBoard({
        board,
        bench,
        looseComponents,
        level,
        gold,
        hp,
        stage,
        catalog,
        comps,
        items,
      }),
    [board, bench, looseComponents, level, gold, hp, stage, catalog, comps, items]
  );

  const cellMap = useMemo(() => {
    const map = new Map<string, BuilderUnitPlacement>();
    for (const u of board) map.set(`${u.row}-${u.col}`, u);
    return map;
  }, [board]);

  const selectedUnit = useMemo(() => {
    if (!selectedCell) return null;
    return cellMap.get(`${selectedCell.row}-${selectedCell.col}`) ?? null;
  }, [cellMap, selectedCell]);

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
      .filter((it) => it.isCraftable && !it.isEmblem)
      .filter((it) => !q || it.nameVi.toLowerCase().includes(q) || it.nameEn.toLowerCase().includes(q))
      .slice(0, 20);
  }, [items, itemSearch]);

  const addUnitToBoard = useCallback(
    (champ: ChampionAsset, preferredCell?: { row: number; col: number } | null) => {
      if (board.length >= 10) {
        onNotify('Sân đấu đã đầy 10 tướng. Hãy kéo bớt xuống hàng chờ hoặc bán bớt.');
        return;
      }
      const pos =
        preferredCell && !cellMap.has(`${preferredCell.row}-${preferredCell.col}`)
          ? preferredCell
          : findNextFreeHex(board, isFrontlineTraits(champ.traits ?? []));
      if (!pos) return;

      const placed: BuilderUnitPlacement = {
        unitName: champ.name,
        apiName: champ.id,
        cost: champ.cost,
        row: pos.row,
        col: pos.col,
        stars: 1,
        items: [],
      };
      setBoard((prev) => [...prev, placed]);
      setSelectedCell(pos);
    },
    [board, cellMap, onNotify]
  );

  const handleRosterClick = (champ: ChampionAsset) => {
    if (addTarget === 'bench') {
      if (bench.length >= 9) {
        onNotify('Hàng chờ đã đủ 9 ô.');
        return;
      }
      setBench((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          unitName: champ.name,
          apiName: champ.id,
          cost: champ.cost,
          stars: 1,
        },
      ]);
      return;
    }
    addUnitToBoard(champ, selectedCell);
  };

  const handleCellClick = (row: number, col: number) => {
    const hit = cellMap.get(`${row}-${col}`);
    if (hit) {
      if (selectedCell?.row === row && selectedCell?.col === col) {
        setSelectedCell(null);
      } else {
        setSelectedCell({ row, col });
      }
      return;
    }
    // Move currently selected board unit to clicked empty cell
    if (selectedUnit && selectedCell) {
      setBoard((prev) =>
        prev.map((u) =>
          u.row === selectedCell.row && u.col === selectedCell.col ? { ...u, row, col } : u
        )
      );
      setSelectedCell({ row, col });
      return;
    }
    setSelectedCell({ row, col });
  };

  const handleMoveBenchToBoard = (b: MyBoardBenchUnit) => {
    const asset = resolveChampionAsset(catalog, b.apiName || b.unitName);
    const pos = findNextFreeHex(board, isFrontlineTraits(asset?.traits ?? []));
    if (!pos || board.length >= 10) {
      onNotify('Không còn ô trống trên sân.');
      return;
    }
    setBench((prev) => prev.filter((x) => x.id !== b.id));
    setBoard((prev) => [
      ...prev,
      {
        unitName: b.unitName,
        apiName: b.apiName,
        cost: b.cost,
        row: pos.row,
        col: pos.col,
        stars: b.stars,
        items: [],
      },
    ]);
    setSelectedCell(pos);
  };

  const handleSendSelectedToBench = () => {
    if (!selectedUnit || !selectedCell) return;
    if (bench.length >= 9) {
      onNotify('Hàng chờ đã đầy 9 ô.');
      return;
    }
    setBoard((prev) =>
      prev.filter((u) => !(u.row === selectedCell.row && u.col === selectedCell.col))
    );
    setBench((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        unitName: selectedUnit.unitName,
        apiName: selectedUnit.apiName,
        cost: selectedUnit.cost,
        stars: selectedUnit.stars,
      },
    ]);
    setSelectedCell(null);
  };

  const handleSetStars = (stars: number) => {
    if (!selectedCell) return;
    setBoard((prev) =>
      prev.map((u) =>
        u.row === selectedCell.row && u.col === selectedCell.col ? { ...u, stars } : u
      )
    );
  };

  const handleEquipItem = (itemName: string) => {
    if (!selectedCell) return;
    setBoard((prev) =>
      prev.map((u) => {
        if (u.row !== selectedCell.row || u.col !== selectedCell.col) return u;
        if (u.items.length >= 3) return u;
        return { ...u, items: [...u.items, itemName] };
      })
    );
  };

  const handleUnequipItem = (idx: number) => {
    if (!selectedCell) return;
    setBoard((prev) =>
      prev.map((u) => {
        if (u.row !== selectedCell.row || u.col !== selectedCell.col) return u;
        return { ...u, items: u.items.filter((_, i) => i !== idx) };
      })
    );
  };

  const handleDeleteSelected = () => {
    if (!selectedCell) return;
    setBoard((prev) =>
      prev.filter((u) => !(u.row === selectedCell.row && u.col === selectedCell.col))
    );
    setSelectedCell(null);
  };

  const toggleLooseComponent = (name: string) => {
    const count = looseComponents.filter((c) => c === name).length;
    if (count >= 2) {
      setLooseComponents((prev) => prev.filter((c) => c !== name));
    } else {
      setLooseComponents((prev) => [...prev, name]);
    }
  };

  // 1-Click Slam: consume the 2 loose components and equip the completed item straight onto the target unit!
  const handleApplySlamOntoBoard = (item: OwnedMetaItem, target: BuilderUnitPlacement) => {
    // Remove 1 copy of each recipe component from looseComponents
    const nextLoose = [...looseComponents];
    for (const comp of item.recipe) {
      const idx = nextLoose.indexOf(comp);
      if (idx !== -1) nextLoose.splice(idx, 1);
    }
    setLooseComponents(nextLoose);
    setBoard((prev) =>
      prev.map((u) => {
        if (u.row === target.row && u.col === target.col && u.items.length < 3) {
          return { ...u, items: [...u.items, item.nameVi] };
        }
        return u;
      })
    );
    setSelectedCell({ row: target.row, col: target.col });
    onNotify(`Đã ghép ${item.nameVi} và lắp ngay lên ${target.unitName}!`);
  };

  const handleClearMyBoard = () => {
    setBoard([]);
    setBench([]);
    setLooseComponents([]);
    setSelectedCell(null);
    setAiResult(null);
    setCapturedBoardImg(null);
    onNotify('Đã xóa sạch bàn cờ — bấm chọn tướng bên dưới để nhập bàn hiện tại của bạn.');
  };

  const handleLoadSampleBoard = () => {
    setStage('3-2');
    setLevel(6);
    setGold(30);
    setHp(76);
    setBoard(STARTER_BOARD);
    setBench(STARTER_BENCH);
    setLooseComponents(STARTER_LOOSE);
    setSelectedCell({ row: 3, col: 6 });
    setAiResult(null);
  };

  const handlePinMyBoardToPip = async () => {
    if (board.length === 0) {
      onNotify('Hãy xếp ít nhất 1 tướng trên bàn để ghim lên cửa sổ nổi PiP.');
      return;
    }
    const topCompName = report.transitionPaths[0]?.comp.nameVi;
    const payload = buildCompanionFromBuilder(
      `Bàn của tôi (${stage} · Lv${level})${topCompName ? ` → ${topCompName}` : ''}`,
      `${gold}G · ${hp} HP`,
      board,
      report.activeTraits,
      catalog
    );
    const res = await openMiniCompanion(payload);
    if (res.ok) {
      onNotify('Đã ghim Bàn Cờ Của Tôi lên cửa sổ nổi PiP (0 Ads).');
    } else if (res.error) {
      onNotify(res.error);
    }
  };

  const stopScreenShare = useCallback(() => {
    if (screenStreamRef.current) {
      for (const t of screenStreamRef.current.getTracks()) t.stop();
      screenStreamRef.current = null;
    }
    if (screenVideoRef.current) screenVideoRef.current.srcObject = null;
    setScreenActive(false);
  }, []);

  const handleToggleScreenShare = async () => {
    if (screenActive) {
      stopScreenShare();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      onNotify('Trình duyệt không hỗ trợ chia sẻ màn hình.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 2, max: 5 } },
        audio: false,
      });
      screenStreamRef.current = stream;
      setScreenActive(true);
      stream.getVideoTracks()[0]?.addEventListener('ended', stopScreenShare);
      window.setTimeout(() => {
        if (screenVideoRef.current) {
          screenVideoRef.current.srcObject = stream;
          void screenVideoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      onNotify('Đã hủy chọn cửa sổ chia sẻ màn hình.');
    }
  };

  const handleUploadBoardScreenshot = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const b64 = dataUrl.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
      if (b64) {
        setCapturedBoardImg(b64);
        onNotify(`Đã đính kèm ảnh "${file.name}" — bấm "AI DeepSeek Phân Tích Bàn Này" để soi trực tiếp!`);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAskDeepSeekAdvise = async (useLiveScreenFrame = false) => {
    setAiLoading(true);
    try {
      let imgB64 = capturedBoardImg ?? undefined;
      if (useLiveScreenFrame && screenActive && screenVideoRef.current) {
        const fresh = captureVideoFrameJpeg(screenVideoRef.current, 768, 0.72);
        if (fresh) {
          imgB64 = fresh;
          setCapturedBoardImg(fresh);
        }
      }

      const res = await adviseMyBoardApi(plan, {
        stage,
        level,
        gold,
        hp,
        board,
        bench,
        looseComponents,
        targetCompId: report.transitionPaths[0]?.comp.id,
        note: aiNote.trim() || undefined,
        imageBase64: imgB64,
        sessionApiKey: sessionApiKey.trim() || undefined,
      });
      onQuotaUpdate(res.quota);
      setAiResult({
        markdown: res.adviceMarkdown,
        meta: `${res.providerUsed} · ${res.modelUsed}`,
        recommendedCompId: res.recommendedCompId,
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể gọi AI phân tích bàn cờ.');
    } finally {
      setAiLoading(false);
    }
  };

  const selectedAsset = selectedUnit
    ? resolveChampionAsset(catalog, selectedUnit.apiName || selectedUnit.unitName)
    : null;
  const aiRecommendedComp = aiResult?.recommendedCompId
    ? comps.find((c) => c.id === aiResult.recommendedCompId) ?? null
    : null;

  return (
    <div className="page-container">
      {/* Top Telemetry & Action Bar */}
      <section className="panel-card live-mode-bar" aria-label="Thanh theo dõi trạng thái bàn cờ hiện tại">
        <div className="live-mode-left">
          <div className="toolbar-group">
            <Activity size={16} style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <strong>Bàn Cờ Của Tôi (My Board Tracker)</strong>
            <span className="score-pill mono">Sức mạnh bàn: {report.boardStrengthScore}/100</span>
            <span className="panel-meta mono">
              Giá trị sân: {report.boardGoldValue}G · {board.length}/{level} tướng
            </span>
          </div>
        </div>

        <div className="toolbar-group">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void handleAskDeepSeekAdvise(screenActive)}
            disabled={aiLoading}
          >
            {aiLoading ? (
              <Loader2 size={14} className="spin" aria-hidden="true" />
            ) : (
              <Sparkles size={14} aria-hidden="true" />
            )}
            <span>{aiLoading ? 'DeepSeek đang soi bàn...' : 'AI DeepSeek Phân Tích Bàn Này'}</span>
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handlePinMyBoardToPip()}
            disabled={board.length === 0}
          >
            <PictureInPicture2 size={13} aria-hidden="true" />
            <span>Ghim PiP (0 Ads)</span>
          </button>

          <button type="button" className="btn btn-ghost btn-sm" onClick={handleLoadSampleBoard}>
            Bàn mẫu Lv6
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleClearMyBoard}>
            <RotateCcw size={13} aria-hidden="true" />
            <span>Xóa bàn</span>
          </button>
        </div>
      </section>

      <AdBannerSlot plan={plan} slotName="MYBOARD-TOP" onUpgradeClick={onGoPricing} />

      {/* Stage / Level / Gold / HP Strip + Live Board Alerts */}
      <section className="panel-card live-stage-card" aria-label="Thông số hiện tại của ván đấu">
        <div className="live-stage-top">
          <div className="stage-pills-row" role="group" aria-label="Vòng đấu hiện tại">
            {LIVE_STAGES.map((st) => (
              <button
                key={st}
                type="button"
                className={`stage-chip-btn mono ${stage === st ? 'active' : ''}`}
                onClick={() => setStage(st)}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="live-telemetry-controls">
            <label className="telemetry-field">
              <span>Cấp</span>
              <select
                aria-label="Cấp hiện tại của tôi"
                className="select-compact mono"
                value={level}
                onChange={(e) => setLevel(Number(e.target.value))}
              >
                {[4, 5, 6, 7, 8, 9, 10].map((lv) => (
                  <option key={lv} value={lv}>
                    Lv{lv}
                  </option>
                ))}
              </select>
            </label>
            <label className="telemetry-field">
              <span>Vàng</span>
              <select
                aria-label="Vàng hiện tại của tôi"
                className="select-compact mono"
                value={gold}
                onChange={(e) => setGold(Number(e.target.value))}
              >
                {[0, 10, 20, 30, 40, 50, 60, 70].map((g) => (
                  <option key={g} value={g}>
                    {g}G
                  </option>
                ))}
              </select>
            </label>
            <label className="telemetry-field">
              <span>Máu</span>
              <select
                aria-label="Máu hiện tại của tôi"
                className="select-compact mono"
                value={hp}
                onChange={(e) => setHp(Number(e.target.value))}
              >
                {[100, 88, 76, 60, 45, 30, 20, 10].map((h) => (
                  <option key={h} value={h}>
                    {h} HP
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {report.boardAlerts.length > 0 && (
          <div className="myboard-alerts-row">
            {report.boardAlerts.map((alert, i) => (
              <div key={i} className="myboard-alert-pill">
                <AlertTriangle size={13} style={{ color: 'var(--accent)', flexShrink: 0 }} aria-hidden="true" />
                <span>{alert}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Main 2-Column Workspace: Left = MY LIVE BOARD + BENCH + LOOSE ITEMS | Right = LIVE RECOMMENDATIONS */}
      <div className="myboard-grid">
        {/* LEFT (54%): Interactive 4x7 My Board + Bench + Loose Items + Roster */}
        <div className="live-col-left">
          <section className="panel-card" aria-label="Sân đấu 4x7 hiện tại của bạn">
            <div className="panel-head builder-roster-head">
              <span className="panel-title">
                <Layers size={14} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                <span>Sân đấu hiện tại ({board.length}/{level} tướng · Tuyến đầu {report.frontlineCount} / Sau {report.backlineCount})</span>
              </span>
              <span className="panel-meta">
                {selectedUnit
                  ? `Đang chọn ${selectedUnit.unitName} · Bấm ô trống để di chuyển`
                  : 'Bấm tướng trên sân để sửa sao/đồ hoặc di chuyển'}
              </span>
            </div>

            <div className="live-card-body">
              {/* Compact Active Traits Row */}
              <div className="myboard-traits-strip">
                {report.activeTraits.length === 0 ? (
                  <span className="panel-meta">Chưa có tộc/hệ kích hoạt — hãy xếp tướng lên bàn.</span>
                ) : (
                  report.activeTraits.map((tr) => (
                    <span
                      key={tr.name}
                      className={`myboard-trait-chip ${tr.count >= 4 ? 'gold' : tr.count >= 2 ? 'active' : ''}`}
                    >
                      {tr.iconUrl && (
                        <img src={tr.iconUrl} alt={tr.name} className="trait-mini-icon" loading="lazy" />
                      )}
                      <span>{tr.name}</span>
                      <strong className="mono">{tr.count}</strong>
                    </span>
                  ))
                )}
              </div>

              {/* Interactive 4x7 Hex Board */}
              <div className="hex-board builder-hex-board" role="grid" aria-label="Bàn cờ hiện tại của tôi 4x7">
                {[0, 1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className={`hex-row ${row % 2 === 1 ? 'offset' : ''}`}
                    role="row"
                  >
                    {[0, 1, 2, 3, 4, 5, 6].map((col) => {
                      const unit = cellMap.get(`${row}-${col}`);
                      const isSel = selectedCell?.row === row && selectedCell?.col === col;
                      return (
                        <button
                          key={col}
                          type="button"
                          role="gridcell"
                          aria-selected={isSel}
                          className={`hex-cell hex-cell-builder ${
                            unit ? `occupied ${costBorderClass(unit.cost)}` : ''
                          } ${isSel ? 'selected-hex' : ''}`}
                          onClick={() => handleCellClick(row, col)}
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

              {/* Selected Unit Quick Editor */}
              {selectedUnit && (
                <div className="builder-unit-editor">
                  <div className="builder-unit-editor-head">
                    <div className="toolbar-group" style={{ gap: '9px' }}>
                      <ChampionAvatar
                        catalog={catalog}
                        name={selectedUnit.unitName}
                        apiName={selectedUnit.apiName}
                        cost={selectedUnit.cost}
                        stars={selectedUnit.stars}
                        size="sm"
                        onSelect={onSelectChampion}
                      />
                      <div>
                        <div className="builder-editor-name">
                          {selectedUnit.unitName}{' '}
                          <span className="mono panel-meta">({selectedUnit.cost}G)</span>
                        </div>
                        <div className="panel-meta">
                          {(selectedAsset?.traits ?? []).join(' · ') || 'Set 19'}
                        </div>
                      </div>
                    </div>

                    <div className="toolbar-group">
                      <div className="level-toggle" role="group" aria-label="Cấp sao">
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
                        onClick={handleSendSelectedToBench}
                        title="Kéo tướng này xuống Hàng chờ"
                      >
                        Xuống Bench
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm text-danger"
                        onClick={handleDeleteSelected}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        <span>Bán</span>
                      </button>
                    </div>
                  </div>

                  <div className="builder-items-editor">
                    <div className="builder-equipped-row">
                      <span className="meta-subhead" style={{ margin: 0 }}>
                        Đồ đang mang ({selectedUnit.items.length}/3):
                      </span>
                      {selectedUnit.items.length === 0 ? (
                        <span className="panel-meta">Chọn trang bị bên dưới hoặc dùng nút Slam 1-click bên phải</span>
                      ) : (
                        <div className="toolbar-group">
                          {selectedUnit.items.map((itName, idx) => (
                            <button
                              key={`${itName}-${idx}`}
                              type="button"
                              className="equipped-item-chip"
                              onClick={() => handleUnequipItem(idx)}
                            >
                              <ItemIcon catalog={catalog} nameOrId={itName} size="xs" />
                              <span>{itName} ×</span>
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
                          placeholder="Tìm đồ đã ghép để gắn lên tướng này..."
                        />
                        <div className="builder-item-grid">
                          {craftableItems.map((it) => (
                            <button
                              key={it.apiName}
                              type="button"
                              className="builder-item-btn"
                              onClick={() => handleEquipItem(it.nameVi)}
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

              {/* 9-Slot Bench (Hàng chờ) */}
              <div className="myboard-bench-box">
                <div className="meta-subhead" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Hàng chờ — Bench ({bench.length}/9 · bấm tướng để đẩy lên sân)</span>
                  {bench.length > 0 && (
                    <button
                      type="button"
                      className="table-link-btn panel-meta"
                      onClick={() => setBench([])}
                    >
                      Xóa Bench
                    </button>
                  )}
                </div>
                <div className="myboard-bench-row">
                  {bench.map((b) => (
                    <div key={b.id} className="bench-slot occupied">
                      <button
                        type="button"
                        className="bench-unit-btn"
                        onClick={() => handleMoveBenchToBoard(b)}
                        title={`Đẩy ${b.unitName} (${b.stars}★) lên sân đấu`}
                      >
                        <ChampionAvatar
                          catalog={catalog}
                          name={b.unitName}
                          apiName={b.apiName}
                          cost={b.cost}
                          stars={b.stars}
                          size="xs"
                          showName
                        />
                      </button>
                      <button
                        type="button"
                        className="staged-snap-del"
                        onClick={() => setBench((prev) => prev.filter((x) => x.id !== b.id))}
                        aria-label={`Bán ${b.unitName} khỏi hàng chờ`}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {Array.from({ length: Math.max(0, 9 - bench.length) }).map((_, i) => (
                    <div key={`empty-${i}`} className="bench-slot empty mono">
                      B{bench.length + i + 1}
                    </div>
                  ))}
                </div>
              </div>

              {/* Loose Components Held (Kho mảnh đồ rời) */}
              <div>
                <div className="meta-subhead" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Kho mảnh đồ rời đang dư ({looseComponents.length} mảnh)</span>
                  {looseComponents.length > 0 && (
                    <button
                      type="button"
                      className="table-link-btn panel-meta"
                      onClick={() => setLooseComponents([])}
                    >
                      Xóa mảnh
                    </button>
                  )}
                </div>
                <div className="myboard-loose-grid">
                  {BASE_COMPONENTS.map((compName) => {
                    const count = looseComponents.filter((x) => x === compName).length;
                    return (
                      <button
                        key={compName}
                        type="button"
                        className={`component-btn live-comp-btn ${count > 0 ? 'selected' : ''}`}
                        onClick={() => toggleLooseComponent(compName)}
                      >
                        <span className="toolbar-group" style={{ gap: '5px' }}>
                          <ItemIcon catalog={catalog} nameOrId={compName} size="xs" />
                          <span>{compName}</span>
                        </span>
                        {count > 0 && <span className="comp-count mono">×{count}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Compact 94-Champion Quick Picker (Target: Board or Bench) */}
          <section className="panel-card" aria-label="Chọn nhanh tướng thêm vào Sân hoặc Hàng chờ">
            <div className="panel-head builder-roster-head">
              <div className="toolbar-group">
                <span className="panel-title">Thêm tướng Set 19</span>
                <div className="level-toggle" role="group" aria-label="Nơi thêm tướng">
                  <button
                    type="button"
                    className={`level-toggle-btn ${addTarget === 'board' ? 'active' : ''}`}
                    onClick={() => setAddTarget('board')}
                  >
                    Lên Sân
                  </button>
                  <button
                    type="button"
                    className={`level-toggle-btn ${addTarget === 'bench' ? 'active' : ''}`}
                    onClick={() => setAddTarget('bench')}
                  >
                    Vào Bench
                  </button>
                </div>
              </div>

              <div className="toolbar-group">
                <div className="meta-search-box" style={{ minWidth: '175px' }}>
                  <Search size={13} className="meta-search-icon" aria-hidden="true" />
                  <input
                    className="field-input meta-search-input"
                    value={champSearch}
                    onChange={(e) => setChampSearch(e.target.value)}
                    placeholder="Tìm tướng / tộc..."
                    aria-label="Tìm tướng thêm vào bàn của tôi"
                  />
                </div>
                <div className="cost-filter-group">
                  {[0, 1, 2, 3, 4, 5].map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`cost-filter-btn ${costFilter === c ? 'active' : ''}`}
                      onClick={() => setCostFilter(c)}
                    >
                      {c === 0 ? 'All' : c === 5 ? '5G+' : `${c}G`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="builder-roster-grid" style={{ maxHeight: '220px' }}>
              {filteredChampions.map((champ) => {
                const onBoard = placedKeys.has(normalizeClientKey(champ.name));
                return (
                  <button
                    key={champ.id}
                    type="button"
                    className={`roster-champ-tile ${onBoard ? 'on-board' : ''}`}
                    onClick={() => handleRosterClick(champ)}
                    title={`Thêm ${champ.name} (${champ.cost}G) vào ${addTarget === 'board' ? 'Sân' : 'Bench'}`}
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
                    {onBoard && <span className="roster-placed-dot" aria-label="Đang trên sân" />}
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* RIGHT (46%): LIVE TAILORED RECOMMENDATIONS FOR MY EXACT BOARD */}
        <div className="live-col-right">
          {/* 1. DeepSeek AI Immediate 3-Action Coach + Optional Screen Capture */}
          <section className="panel-card" aria-label="Đề xuất 3 hành động ngay từ DeepSeek AI">
            <div className="panel-head builder-roster-head">
              <span className="panel-title">
                <Sparkles size={14} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                <span>AI DeepSeek Chốt 3 Việc Làm Ngay (Cho Đúng Bàn Này)</span>
              </span>
              <div className="toolbar-group">
                <button
                  type="button"
                  className={`btn btn-sm ${screenActive ? 'btn-primary' : ''}`}
                  onClick={() => void handleToggleScreenShare()}
                  title="Tùy chọn: chia sẻ màn hình để AI nhìn trực tiếp bàn của bạn"
                >
                  {screenActive ? <MonitorOff size={12} aria-hidden="true" /> : <Monitor size={12} aria-hidden="true" />}
                  <span>{screenActive ? 'Dừng màn hình' : 'Chia sẻ màn hình'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => uploadInputRef.current?.click()}
                >
                  <ImagePlus size={12} aria-hidden="true" />
                  <span>Đính ảnh</span>
                </button>
                <input
                  ref={uploadInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={handleUploadBoardScreenshot}
                />
              </div>
            </div>

            <div className="live-card-body">
              {screenActive && (
                <div className="practice-preview-row">
                  <video ref={screenVideoRef} muted playsInline className="practice-video-preview" />
                  <div className="panel-meta">
                    Đang kết nối luồng màn hình — khi bấm <strong>&quot;AI DeepSeek Phân Tích Bàn Này&quot;</strong>,
                    hệ thống sẽ tự chụp khung hình mới nhất kèm danh sách tướng &amp; đồ trên sân.
                  </div>
                </div>
              )}

              {capturedBoardImg && !screenActive && (
                <div className="toolbar-group">
                  <span className="policy-clean-badge">Đã đính kèm 1 ảnh bàn cờ cho DeepSeek Vision</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setCapturedBoardImg(null)}
                  >
                    Gỡ ảnh
                  </button>
                </div>
              )}

              <div className="voice-controls-row">
                <input
                  className="field-input"
                  style={{ flex: 1 }}
                  value={aiNote}
                  onChange={(e) => setAiNote(e.target.value)}
                  placeholder="Hỏi thêm cho bàn này (VD: Có nên xả tiền tìm Jhin 2★ ngay bây giờ không?)..."
                  aria-label="Câu hỏi thêm cho bàn cờ hiện tại"
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleAskDeepSeekAdvise(screenActive)}
                  disabled={aiLoading}
                >
                  {aiLoading ? <Loader2 size={13} className="spin" aria-hidden="true" /> : <Camera size={13} aria-hidden="true" />}
                  <span>Phân tích ngay</span>
                </button>
              </div>

              {!quota?.aiConfigured && (
                <input
                  type="password"
                  className="field-input builder-item-search"
                  value={sessionApiKey}
                  onChange={(e) => setSessionApiKey(e.target.value)}
                  placeholder="Tùy chọn: dán khóa DeepSeek sk-... tạm thời để gọi AI thật"
                  aria-label="Khóa DeepSeek phiên tạm"
                />
              )}

              {aiResult ? (
                <div className="builder-ai-card">
                  <div className="builder-ai-head">
                    <strong>Đề xuất cho bàn Lv{level} · Vòng {stage}</strong>
                    <span className="panel-meta mono">{aiResult.meta}</span>
                  </div>
                  <SafeMarkdown text={aiResult.markdown} />
                  {aiRecommendedComp && (
                    <div className="toolbar-group" style={{ marginTop: '6px' }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onPinToLiveCoach(aiRecommendedComp)}
                      >
                        Ghim {aiRecommendedComp.nameVi} sang Live Coach
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="panel-meta">
                  Bấm <strong>&quot;Phân tích ngay&quot;</strong> để nhận 3 hành động tức thì từ DeepSeek AI, hoặc xem ngay 3 bảng đề xuất <strong>0ms tự động</strong> bên dưới!
                </div>
              )}
            </div>
          </section>

          {/* 2. Best +1 Spike Units (0ms across all 94 champions) */}
          <section className="panel-card" aria-label="Đề xuất tướng +1 mạnh nhất nên thêm tiếp theo">
            <div className="panel-head">
              <span className="panel-title">
                <TrendingUp size={14} style={{ color: 'var(--success)' }} aria-hidden="true" />
                <span>Tướng +1 Mạnh Nhất Nên Thêm Tiếp Theo (0ms)</span>
              </span>
              <span className="panel-meta">Lọc theo tỉ lệ cửa hàng Lv{level}</span>
            </div>
            <div className="live-card-body">
              <div className="plusone-grid">
                {report.bestPlusOneUnits.map((opt) => (
                  <article key={opt.champion.id} className="plusone-card">
                    <div className="toolbar-group" style={{ gap: '8px', flex: 1, minWidth: 0 }}>
                      <ChampionAvatar
                        catalog={catalog}
                        name={opt.champion.name}
                        apiName={opt.champion.id}
                        cost={opt.champion.cost}
                        size="sm"
                        onSelect={onSelectChampion}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div className="pivot-comp-name">
                          {opt.champion.name}{' '}
                          <span className="mono panel-meta">
                            ({opt.champion.cost}G · {opt.roleTag})
                          </span>
                        </div>
                        <div className="panel-meta">{opt.reason}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        addUnitToBoard(opt.champion, null);
                        onNotify(`Đã thêm ${opt.champion.name} lên sân đấu của bạn!`);
                      }}
                    >
                      <Plus size={12} aria-hidden="true" />
                      <span>Thêm</span>
                    </button>
                  </article>
                ))}
              </div>
            </div>
          </section>

          {/* 3. Best Item Slam Targets on YOUR Current Board (1-Click Craft & Equip!) */}
          <section className="panel-card" aria-label="Đề xuất ghép mảnh đồ rời và lắp lên đúng tướng">
            <div className="panel-head">
              <span className="panel-title">
                <Hammer size={14} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                <span>Ghép Mảnh Rời &amp; Lắp Lên Tướng Trên Sân (1-Click)</span>
              </span>
              <span className="panel-meta mono">{report.slamRecommendations.length} gợi ý</span>
            </div>
            <div className="live-card-body">
              {report.slamRecommendations.length === 0 ? (
                <div className="panel-meta">
                  Chọn ít nhất 2 mảnh đồ rời bên trái để nhận đề xuất món Slam và tướng cầm phù hợp nhất trên sân.
                </div>
              ) : (
                <div className="pivot-list">
                  {report.slamRecommendations.map((rec) => (
                    <div key={rec.item.apiName} className="slam-target-row">
                      <div className="toolbar-group" style={{ gap: '8px', flex: 1, minWidth: 0 }}>
                        <ItemIcon catalog={catalog} nameOrId={rec.item.nameVi} size="md" />
                        <div style={{ minWidth: 0 }}>
                          <div className="pivot-comp-name">
                            {rec.item.nameVi}{' '}
                            {rec.isBisMatch && <span className="uncontested-badge">Chuẩn BiS</span>}
                          </div>
                          <div className="panel-meta">
                            {rec.item.recipe.join(' + ')} · {rec.reason}
                          </div>
                        </div>
                      </div>

                      {rec.targetUnit && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleApplySlamOntoBoard(rec.item, rec.targetUnit!)}
                        >
                          <Check size={12} aria-hidden="true" />
                          <span>Lắp cho {rec.targetUnit.unitName}</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 4. Top 3 Transition Diff Paths: Keep / Replace / Missing */}
          <section className="panel-card" aria-label="Lộ trình giữ bán và thay tướng lên khung Top 4">
            <div className="panel-head">
              <span className="panel-title">
                <ArrowRightLeft size={14} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                <span>Lộ Trình Nâng Cấp Từ Bàn Hiện Tại (Giữ / Thay / Tìm)</span>
              </span>
            </div>
            <div className="live-card-body">
              <div className="pivot-list">
                {report.transitionPaths.map((path) => (
                  <article key={path.comp.id} className="transition-diff-card">
                    <div className="pivot-card-head">
                      <div className="toolbar-group" style={{ gap: '7px' }}>
                        <span className={`tier-badge tier-${path.comp.tier.toLowerCase()}`}>
                          {path.comp.tier}
                        </span>
                        <div>
                          <div className="pivot-comp-name">{path.comp.nameVi}</div>
                          <div className="panel-meta mono">
                            Khớp {path.matchScore}% · {path.comp.playstyle} · Top4 {path.comp.top4Rate}%
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onPinToLiveCoach(path.comp)}
                      >
                        Theo bài này
                      </button>
                    </div>

                    <div className="diff-rows">
                      <div className="diff-group">
                        <span className="diff-badge keep">Giữ ({path.keepUnits.length})</span>
                        <div className="diff-names">
                          {path.keepUnits.length > 0
                            ? path.keepUnits
                                .map((u) => `${u.name}${u.fromBench ? ' (Bench)' : ''}`)
                                .join(', ')
                            : 'Chưa có tướng khớp'}
                        </div>
                      </div>

                      {path.replaceUnits.length > 0 && (
                        <div className="diff-group">
                          <span className="diff-badge replace">Bán thay ({path.replaceUnits.length})</span>
                          <div className="diff-names">
                            {path.replaceUnits.map((u) => u.unitName).join(', ')}
                          </div>
                        </div>
                      )}

                      <div className="diff-group">
                        <span className="diff-badge missing">Cần tìm ({path.missingUnits.length})</span>
                        <div className="diff-names">
                          {path.missingUnits.slice(0, 6).map((u) => u.name).join(', ')}
                        </div>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
