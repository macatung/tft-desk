import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Camera,
  Check,
  Hammer,
  ImagePlus,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Monitor,
  MonitorOff,
  PictureInPicture2,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Store,
  Trash2,
  TrendingUp,
  Unlock,
  UserPlus,
} from 'lucide-react';
import {
  adviseMyBoardApi,
  normalizeClientKey,
  resolveChampionAsset,
  sendRewardFeedback,
} from '../services/apiClient';
import { buildCompanionFromBuilder, openMiniCompanion } from '../services/companionPip';
import { captureVideoFrameJpeg } from '../services/geminiLiveClient';
import { BASE_COMPONENTS } from '../services/liveMatchMath';
import { analyzeMyCurrentBoard } from '../services/myBoardSolver';
import {
  evaluateShopAndBoardRewards,
  type RewardActionCandidate,
} from '../services/rewardEngine';
import { getSet19UnlockRule } from '../services/set19Unlocks';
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
  RewardWeightsProfile,
  ScanBoardResult,
} from '../types/api';
import { AdBannerSlot } from './AdBannerSlot';
import { ChampionAvatar, costBorderClass } from './ChampionAvatar';
import { ItemIcon } from './ItemIcon';
import { LocalShopScannerPanel } from './LocalShopScannerPanel';
import { RealtimeMatchBar, type HeroActionSpec } from './RealtimeMatchBar';
import { SafeMarkdown } from './SafeMarkdown';

interface MyBoardViewProps {
  plan: PlanMode;
  catalog: CatalogPayload | null;
  comps: OwnedMetaComp[];
  items: OwnedMetaItem[];
  quota: QuotaStatus | null;
  rewardWeights: RewardWeightsProfile | null;
  onQuotaUpdate: (q: QuotaStatus) => void;
  onPinToLiveCoach: (comp: OwnedMetaComp) => void;
  onSelectChampion: (name: string) => void;
  onNotify: (msg: string) => void;
  onGoPricing: () => void;
}

type LeftTrayTab = 'loose' | 'roster' | 'shop';
type RightCoachTab = 'actions' | 'paths' | 'unlocks' | 'ai';

const STORAGE_KEY = 'tactician-desk-myboard-v2';

const SHORT_COMPONENT_LABELS: Record<string, string> = {
  'Kiếm B.F.': 'Kiếm B.F.',
  'Cung Gỗ': 'Cung Gỗ',
  'Gậy Quá Khổ': 'Gậy',
  'Nước Mắt Nữ Thần': 'Nước Mắt',
  'Giáp Lưới': 'Giáp Lưới',
  'Áo Choàng Bạc': 'Áo Choàng',
  'Đai Khổng Lồ': 'Đai Máu',
  'Găng Đấu Tập': 'Găng',
};

interface PersistedBoardState {
  stage: LiveStageId;
  level: number;
  gold: number;
  hp: number;
  streak: number;
  board: BuilderUnitPlacement[];
  bench: MyBoardBenchUnit[];
  looseComponents: string[];
  shopUnits: string[];
  unlockedKeys: string[];
}

function loadPersistedBoard(): PersistedBoardState | null {
  try {
    // Clear legacy v1 storage that may contain old starter mock units
    window.localStorage.removeItem('tactician-desk-myboard-v1');
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedBoardState>;
    if (!Array.isArray(parsed.board) || !Array.isArray(parsed.bench)) return null;
    return {
      stage: (parsed.stage as LiveStageId) || '2-1',
      level: typeof parsed.level === 'number' ? parsed.level : 4,
      gold: typeof parsed.gold === 'number' ? parsed.gold : 10,
      hp: typeof parsed.hp === 'number' ? parsed.hp : 100,
      streak: typeof parsed.streak === 'number' ? parsed.streak : 0,
      board: parsed.board,
      bench: parsed.bench,
      looseComponents: Array.isArray(parsed.looseComponents) ? parsed.looseComponents : [],
      shopUnits: Array.isArray(parsed.shopUnits) ? parsed.shopUnits.slice(0, 5) : [],
      unlockedKeys: Array.isArray(parsed.unlockedKeys) ? parsed.unlockedKeys : [],
    };
  } catch {
    return null;
  }
}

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
  rewardWeights,
  onQuotaUpdate,
  onPinToLiveCoach,
  onSelectChampion,
  onNotify,
  onGoPricing,
}: MyBoardViewProps) {
  const initial = useMemo(() => loadPersistedBoard(), []);

  const [stage, setStage] = useState<LiveStageId>(initial?.stage ?? '2-1');
  const [level, setLevel] = useState<number>(initial?.level ?? 4);
  const [gold, setGold] = useState<number>(initial?.gold ?? 10);
  const [hp, setHp] = useState<number>(initial?.hp ?? 100);
  const [streak, setStreak] = useState<number>(initial?.streak ?? 0);

  const [board, setBoard] = useState<BuilderUnitPlacement[]>(initial?.board ?? []);
  const [bench, setBench] = useState<MyBoardBenchUnit[]>(initial?.bench ?? []);
  const [looseComponents, setLooseComponents] = useState<string[]>(initial?.looseComponents ?? []);
  const [shopUnits, setShopUnits] = useState<string[]>(initial?.shopUnits ?? []);
  const [unlockedKeys, setUnlockedKeys] = useState<string[]>(initial?.unlockedKeys ?? []);
  const [unlockFilterCost, setUnlockFilterCost] = useState<number>(0);

  const [leftTrayTab, setLeftTrayTab] = useState<LeftTrayTab>(
    (initial?.board?.length ?? 0) === 0 ? 'roster' : 'loose'
  );
  const [rightTab, setRightTab] = useState<RightCoachTab>('actions');

  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number } | null>(null);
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

  // Auto-save current match board so F5 never wipes progress
  useEffect(() => {
    try {
      const payload: PersistedBoardState = {
        stage,
        level,
        gold,
        hp,
        streak,
        board,
        bench,
        looseComponents,
        shopUnits,
        unlockedKeys,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [stage, level, gold, hp, streak, board, bench, looseComponents, shopUnits, unlockedKeys]);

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
        streak,
        unlockedKeys,
        catalog,
        comps,
        items,
      }),
    [board, bench, looseComponents, level, gold, hp, stage, streak, unlockedKeys, catalog, comps, items]
  );

  const rewardReport = useMemo(
    () =>
      evaluateShopAndBoardRewards({
        stage,
        level,
        gold,
        hp,
        streak,
        board,
        bench,
        looseComponents,
        shopUnits,
        unlockedKeys,
        catalog,
        comps,
        items,
        weightsProfile: rewardWeights,
      }),
    [
      stage,
      level,
      gold,
      hp,
      streak,
      board,
      bench,
      looseComponents,
      shopUnits,
      unlockedKeys,
      catalog,
      comps,
      items,
      rewardWeights,
    ]
  );

  const toggleUnlockKey = (key: string) => {
    setUnlockedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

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
      .slice(0, 16);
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

  // 1-Click Slam: consume the 2 loose components and equip the completed item onto target unit
  const handleApplySlamOntoBoard = useCallback(
    (item: OwnedMetaItem, target: BuilderUnitPlacement) => {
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
      onNotify(`Đã ghép ${item.nameVi} và lắp ngay cho ${target.unitName}!`);
    },
    [looseComponents, onNotify]
  );

  const handleApplyScannedBoard = useCallback(
    (res: ScanBoardResult) => {
      if (res.stage) setStage(res.stage);
      if (typeof res.level === 'number') setLevel(res.level);
      if (typeof res.gold === 'number') setGold(res.gold);
      if (typeof res.hp === 'number') setHp(res.hp);
      if (res.board.length > 0) setBoard(res.board);
      if (res.bench.length > 0) setBench(res.bench);
      if (res.looseComponents.length > 0) setLooseComponents(res.looseComponents);
      setSelectedCell(null);
      setRightTab('actions');
      onNotify(
        `Đã tự điền Bàn 4×7: ${res.board.length} tướng sân · ${res.bench.length} hàng chờ · ${res.looseComponents.length} mảnh đồ!`
      );
    },
    [onNotify]
  );

  const handleAddToShop = (champName: string, copies = 1) => {
    setShopUnits((prev) => {
      if (copies >= 3) {
        const remainingSlots = Math.max(0, 5 - 3);
        return [...prev.slice(0, remainingSlots), champName, champName, champName].slice(0, 5);
      }
      if (prev.length >= 5) {
        onNotify('Cửa hàng đã đủ 5 ô (bấm vào thẻ trong Shop để xóa bớt).');
        return prev;
      }
      return [...prev, champName];
    });
    setRightTab('actions');
  };

  const handleExecuteRewardAction = useCallback(
    (action: RewardActionCandidate) => {
      // Record lightweight calibration telemetry in background (0 AI quota!)
      void sendRewardFeedback(plan, {
        patchVersion: rewardReport.patchVersion,
        stage,
        streak,
        actionType: action.actionType,
        predictedEv: action.totalEv,
        followed: true,
        features: {
          ...action.breakdown,
          goldBefore: gold,
          goldAfter: action.goldAfter,
          hp,
          level,
        },
      }).catch(() => {});

      if (action.actionType === 'HOLD') {
        setShopUnits([]);
        onNotify(`Đã chốt BỎ QUA — giữ nguyên ${gold}G & mốc lợi tức.`);
        return;
      }

      if (action.actionType === 'PUSH_LEVEL') {
        setLevel((lv) => Math.min(10, lv + 1));
        setGold(action.goldAfter);
        if (bench.length > 0) {
          const strongest = [...bench].sort((a, b) => b.stars - a.stars || b.cost - a.cost)[0];
          if (strongest) {
            const asset = resolveChampionAsset(catalog, strongest.apiName || strongest.unitName);
            const pos = findNextFreeHex(board, isFrontlineTraits(asset?.traits ?? []));
            if (pos) {
              setBench((prev) => prev.filter((x) => x.id !== strongest.id));
              setBoard((prev) => [
                ...prev,
                {
                  unitName: strongest.unitName,
                  apiName: strongest.apiName,
                  cost: strongest.cost,
                  row: pos.row,
                  col: pos.col,
                  stars: strongest.stars,
                  items: [],
                },
              ]);
            }
          }
        }
        onNotify(`Đã đẩy lên Lv${Math.min(10, level + 1)} (-4G) và đưa tướng mạnh nhất lên sân!`);
        return;
      }

      const champ = action.targetChampion;
      if (!champ) return;
      const copiesToBuy = action.copiesToBuy ?? 1;
      const champKey = normalizeClientKey(champ.name);

      // Remove bought copies from Shop
      setShopUnits((prev) => {
        const next = [...prev];
        let removed = 0;
        for (let i = next.length - 1; i >= 0 && removed < copiesToBuy; i--) {
          if (normalizeClientKey(next[i]) === champKey) {
            next.splice(i, 1);
            removed++;
          }
        }
        return next;
      });

      setGold(action.goldAfter);

      if (action.actionType === 'BUY_PAIR') {
        const added: MyBoardBenchUnit[] = Array.from({ length: copiesToBuy }).map(() => ({
          id: crypto.randomUUID(),
          unitName: champ.name,
          apiName: champ.id,
          cost: champ.cost,
          stars: 1,
        }));
        setBench((prev) => [...prev, ...added].slice(0, 9));
        onNotify(`Đã mua ${copiesToBuy}× ${champ.name} cất lên Hàng chờ (còn ${action.goldAfter}G).`);
        return;
      }

      // BUY_SHOP_2STAR or BUY_2STAR_SELL_BENCH
      const sellIds = new Set((action.sellBenchUnits ?? []).map((b) => b.id));
      const existingBoardMatch = board.find(
        (u) => normalizeClientKey(u.unitName) === champKey && u.stars === 1
      );
      let fusedFromBenchNeeded = Math.max(0, 3 - copiesToBuy - (existingBoardMatch ? 1 : 0));

      setBench((prev) => {
        const next: MyBoardBenchUnit[] = [];
        for (const b of prev) {
          if (sellIds.has(b.id)) continue;
          if (fusedFromBenchNeeded > 0 && normalizeClientKey(b.unitName) === champKey && b.stars === 1) {
            fusedFromBenchNeeded--;
            continue;
          }
          next.push(b);
        }
        if (action.replaceBoardUnit && next.length < 9) {
          next.push({
            id: crypto.randomUUID(),
            unitName: action.replaceBoardUnit.unitName,
            apiName: action.replaceBoardUnit.apiName,
            cost: action.replaceBoardUnit.cost,
            stars: action.replaceBoardUnit.stars,
          });
        }
        return next;
      });

      if (existingBoardMatch) {
        setBoard((prev) =>
          prev.map((u) =>
            u.row === existingBoardMatch.row && u.col === existingBoardMatch.col
              ? { ...u, stars: 2 }
              : u
          )
        );
      } else if (action.replaceBoardUnit) {
        const rep = action.replaceBoardUnit;
        setBoard((prev) =>
          prev.map((u) =>
            u.row === rep.row && u.col === rep.col
              ? {
                  unitName: champ.name,
                  apiName: champ.id,
                  cost: champ.cost,
                  row: isFrontlineTraits(champ.traits ?? []) ? 0 : 3,
                  col: u.col,
                  stars: 2,
                  items: [...rep.items],
                }
              : u
          )
        );
      } else {
        const pos = findNextFreeHex(board, isFrontlineTraits(champ.traits ?? []));
        if (pos) {
          setBoard((prev) => [
            ...prev,
            {
              unitName: champ.name,
              apiName: champ.id,
              cost: champ.cost,
              row: pos.row,
              col: pos.col,
              stars: 2,
              items: [],
            },
          ]);
        }
      }

      onNotify(`Đã thực thi: ${action.title} (còn ${action.goldAfter}G)!`);
    },
    [plan, rewardReport.patchVersion, stage, streak, gold, hp, level, bench, board, catalog, onNotify]
  );

  // Single Hero Action Callout — 1 glance tells you the #1 strongest upgrade for YOUR exact board!
  const heroAction = useMemo<HeroActionSpec>(() => {
    if (shopUnits.length > 0 && rewardReport.candidates.length > 1) {
      const best = rewardReport.bestAction;
      const isBuyOrLevel = best.actionType !== 'HOLD' && best.totalEv > 0;
      return {
        urgency: isBuyOrLevel ? 'calm' : streak <= -2 ? 'critical' : 'warning',
        badge: isBuyOrLevel
          ? `REWARD +${best.totalEv.toFixed(1)}G EV`
          : 'REWARD: BỎ QUA',
        headline: best.title,
        subtext: `${best.subtitle} · Tỉ lệ thắng vòng: ${best.winProbBefore}% → ${best.winProbAfter}%`,
        ctaLabel: isBuyOrLevel ? 'Thực thi 1 chạm' : 'Bỏ qua & Xóa Shop',
        onCtaClick: () => handleExecuteRewardAction(best),
      };
    }

    if (board.length === 0 && bench.length === 0 && looseComponents.length === 0) {
      return {
        urgency: 'normal',
        badge: 'BÀN TRỐNG',
        headline: 'Bấm chọn tướng bạn đang có ở bên dưới (hoặc thử tab Shop & Reward)',
        subtext: `Vòng ${stage} · Lv${level} · ${gold}G · ${hp} HP`,
      };
    }

    if (hp <= 25 && gold >= 20) {
      return {
        urgency: 'critical',
        badge: `MÁU THẤP ${hp} HP`,
        headline: `Xả tiền ngay (${gold}G → 0G) nâng cấp 2★ giữ Top 4`,
        subtext: report.boardAlerts[0] || `Sức mạnh bàn hiện tại: ${report.boardStrengthScore}/100`,
      };
    }

    const topSlam = report.slamRecommendations[0];
    if (topSlam && topSlam.targetUnit) {
      return {
        urgency: 'calm',
        badge: topSlam.isBisMatch ? 'GHÉP CHUẨN BiS' : 'SLAM GIỮ MÁU',
        headline: `Ghép ngay ${topSlam.item.nameVi} (${topSlam.item.recipe.join(' + ')}) cho ${topSlam.targetUnit.unitName}`,
        subtext: topSlam.reason,
        ctaLabel: `Lắp cho ${topSlam.targetUnit.unitName}`,
        onCtaClick: () => handleApplySlamOntoBoard(topSlam.item, topSlam.targetUnit!),
      };
    }

    const bestPlus = report.bestPlusOneUnits[0];
    if (board.length > 0 && board.length < level && bestPlus) {
      return {
        urgency: 'warning',
        badge: `THIẾU ${level - board.length} Ô`,
        headline: `Thêm ngay ${bestPlus.champion.name} (${bestPlus.champion.cost}G · ${bestPlus.roleTag})`,
        subtext: bestPlus.reason,
        ctaLabel: `+ Thêm ${bestPlus.champion.name}`,
        onCtaClick: () => {
          addUnitToBoard(bestPlus.champion, null);
          onNotify(`Đã thêm ${bestPlus.champion.name} lên sân đấu!`);
        },
      };
    }

    if (report.boardAlerts.length > 0) {
      return {
        urgency: 'warning',
        badge: 'LƯU Ý BÀN',
        headline: report.boardAlerts[0],
        subtext: report.transitionPaths[0]
          ? `Hướng mạnh nhất: [${report.transitionPaths[0].comp.tier}] ${report.transitionPaths[0].comp.nameVi} (Khớp ${report.transitionPaths[0].matchScore}%)`
          : undefined,
      };
    }

    const topPath = report.transitionPaths[0];
    return {
      urgency: 'calm',
      badge: `SỨC MẠNH ${report.boardStrengthScore}/100`,
      headline: topPath
        ? `Khung gần nhất: [${topPath.comp.tier}] ${topPath.comp.nameVi} (${topPath.comp.playstyle})`
        : 'Xếp tướng lên sân hoặc thêm mảnh đồ rời để nhận đề xuất 0ms',
      subtext: bestPlus ? `Tướng +1 mạnh nhất tiếp theo: ${bestPlus.champion.name}` : undefined,
    };
  }, [
    shopUnits.length,
    rewardReport,
    streak,
    handleExecuteRewardAction,
    board.length,
    bench.length,
    looseComponents.length,
    stage,
    hp,
    gold,
    report,
    level,
    handleApplySlamOntoBoard,
    addUnitToBoard,
    onNotify,
  ]);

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

  const handleClearMyBoard = () => {
    setStage('2-1');
    setLevel(4);
    setGold(10);
    setHp(100);
    setStreak(0);
    setBoard([]);
    setBench([]);
    setLooseComponents([]);
    setShopUnits([]);
    setUnlockedKeys([]);
    setSelectedCell(null);
    setAiResult(null);
    setCapturedBoardImg(null);
    setLeftTrayTab('roster');
    onNotify('Đã đặt lại bàn trống (Vòng 2-1 · Lv4 · 10G · 100 HP).');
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
        onNotify(`Đã đính ảnh "${file.name}" — bấm "Phân tích ngay" để AI soi!`);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAskDeepSeekAdvise = async (useLiveScreenFrame = false) => {
    setRightTab('ai');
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

      const unlockParts: string[] = [];
      if (report.unlockReport.readyWanted.length > 0) {
        unlockParts.push(
          `Sẵn sàng mở khóa: ${report.unlockReport.readyWanted.map((x) => x.rule.name).join(', ')}`
        );
      }
      if (report.unlockReport.readyDilutionRisks.length > 0) {
        unlockParts.push(
          `Cảnh báo loãng bể Shop: ${report.unlockReport.readyDilutionRisks.map((x) => x.rule.name).join(', ')}`
        );
      }

      const res = await adviseMyBoardApi(plan, {
        stage,
        level,
        gold,
        hp,
        streak,
        shopUnits: shopUnits.length > 0 ? shopUnits : undefined,
        rewardSummary: shopUnits.length > 0 ? rewardReport.compactSummary : undefined,
        unlockSummary: unlockParts.length > 0 ? unlockParts.join(' | ') : undefined,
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
    <div className="page-container cockpit-page">
      {/* Shared Compact Realtime Command Bar + Hero Action */}
      <RealtimeMatchBar
        stage={stage}
        level={level}
        gold={gold}
        hp={hp}
        streak={streak}
        onStageChange={setStage}
        onLevelChange={setLevel}
        onGoldChange={setGold}
        onHpChange={setHp}
        onStreakChange={setStreak}
        heroAction={heroAction}
        extraBadges={
          <span className="score-pill mono" title="Điểm sức mạnh bàn hiện tại và tổng vàng trên sân">
            {report.boardStrengthScore}/100 · {report.boardGoldValue}G
          </span>
        }
        rightControls={
          <>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void handleAskDeepSeekAdvise(screenActive)}
              disabled={aiLoading}
            >
              {aiLoading ? (
                <Loader2 size={13} className="spin" aria-hidden="true" />
              ) : (
                <Sparkles size={13} aria-hidden="true" />
              )}
              <span>{aiLoading ? 'Đang soi...' : 'Hỏi AI'}</span>
            </button>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void handlePinMyBoardToPip()}
              disabled={board.length === 0}
            >
              <PictureInPicture2 size={13} aria-hidden="true" />
              <span>PiP</span>
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleClearMyBoard}
              title="Đặt lại bàn trống về Vòng 2-1"
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>Ván mới</span>
            </button>
          </>
        }
      />

      {/* Clean 2-Column 1-Viewport Workspace */}
      <div className="myboard-grid">
        {/* LEFT (55%): Interactive 4x7 My Board + Bench + Compact 2-Tab Input Tray */}
        <section className="panel-card cockpit-panel" aria-label="Sân đấu 4x7 hiện tại của bạn">
          <div className="panel-head builder-roster-head">
            <span className="panel-title">
              <Layers size={14} style={{ color: 'var(--accent)' }} aria-hidden="true" />
              <span>
                Sân đấu ({board.length}/{level} · Đầu {report.frontlineCount} / Sau {report.backlineCount})
              </span>
            </span>
            <span className="panel-meta">
              {selectedUnit
                ? `Đang chọn ${selectedUnit.unitName} · Bấm ô trống để đổi chỗ`
                : 'Bấm tướng để chỉnh ★/đồ · tự lưu tự động'}
            </span>
          </div>

          <div className="cockpit-panel-body">
            {/* Active Traits Compact Strip */}
            <div className="myboard-traits-strip">
              {report.activeTraits.length === 0 ? (
                <span className="panel-meta">Chưa có tộc/hệ kích hoạt — chuyển tab &quot;Thêm tướng&quot; bên dưới.</span>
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
            <div className="hex-board compact-hex builder-hex-board" role="grid" aria-label="Bàn cờ hiện tại của tôi 4x7">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className={`hex-row ${row % 2 === 1 ? 'offset' : ''}`} role="row">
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

            {/* Compact Selected Unit Inspector (appears ONLY when a unit is clicked!) */}
            {selectedUnit && (
              <div className="builder-unit-editor compact-editor">
                <div className="builder-unit-editor-head">
                  <div className="toolbar-group" style={{ gap: '8px' }}>
                    <ChampionAvatar
                      catalog={catalog}
                      name={selectedUnit.unitName}
                      apiName={selectedUnit.apiName}
                      cost={selectedUnit.cost}
                      stars={selectedUnit.stars}
                      size="xs"
                      onSelect={onSelectChampion}
                    />
                    <div>
                      <div className="builder-editor-name">
                        {selectedUnit.unitName}{' '}
                        <span className="mono panel-meta">
                          ({selectedUnit.cost}G · {(selectedAsset?.traits ?? []).join(' / ') || 'Set 19'})
                        </span>
                      </div>
                      <div className="toolbar-group" style={{ gap: '4px', marginTop: '3px' }}>
                        {selectedUnit.items.map((itName, idx) => (
                          <button
                            key={`${itName}-${idx}`}
                            type="button"
                            className="equipped-item-chip"
                            onClick={() => handleUnequipItem(idx)}
                            title="Bấm để tháo trang bị"
                          >
                            <ItemIcon catalog={catalog} nameOrId={itName} size="xs" />
                            <span>{itName} ×</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="toolbar-group" style={{ gap: '5px' }}>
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
                    >
                      Xuống Bench
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm text-danger"
                      onClick={handleDeleteSelected}
                      aria-label={`Bán ${selectedUnit.unitName}`}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {selectedUnit.items.length < 3 && (
                  <details className="cockpit-disclosure">
                    <summary>
                      <span>+ Gắn trang bị đã ghép ({selectedUnit.items.length}/3)</span>
                    </summary>
                    <div className="cockpit-disclosure-body">
                      <input
                        className="field-input builder-item-search"
                        value={itemSearch}
                        onChange={(e) => setItemSearch(e.target.value)}
                        placeholder="Tìm đồ gắn lên tướng..."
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
                  </details>
                )}
              </div>
            )}

            {/* Compact 9-Slot Bench */}
            <div className="myboard-bench-box">
              <div className="cockpit-sec-head">
                <span className="meta-subhead">
                  Hàng chờ — Bench ({bench.length}/9 · bấm đẩy lên sân)
                </span>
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

            {/* Compact 2-Tab Input Tray: Loose Components OR 94-Champion Roster */}
            <div className="myboard-tray">
              <div className="cockpit-tablist" role="tablist" aria-label="Nhập mảnh đồ hoặc thêm tướng">
                <button
                  type="button"
                  role="tab"
                  id="myboard-tray-loose"
                  className="cockpit-tab"
                  aria-selected={leftTrayTab === 'loose'}
                  onClick={() => setLeftTrayTab('loose')}
                >
                  <Hammer size={13} aria-hidden="true" />
                  <span>Mảnh đồ rời</span>
                  <span className="cockpit-badge mono">{looseComponents.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  id="myboard-tray-roster"
                  className="cockpit-tab"
                  aria-selected={leftTrayTab === 'roster'}
                  onClick={() => setLeftTrayTab('roster')}
                >
                  <UserPlus size={13} aria-hidden="true" />
                  <span>Thêm tướng Set 19</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  id="myboard-tray-shop"
                  className="cockpit-tab"
                  aria-selected={leftTrayTab === 'shop'}
                  onClick={() => setLeftTrayTab('shop')}
                >
                  <Store size={13} aria-hidden="true" />
                  <span>Quét &amp; Shop</span>
                  {shopUnits.length > 0 && (
                    <span className="cockpit-badge mono">{shopUnits.length}/5</span>
                  )}
                </button>
              </div>

              <div
                role="tabpanel"
                aria-labelledby="myboard-tray-loose"
                hidden={leftTrayTab !== 'loose'}
                className="myboard-tray-body"
              >
                <div className="cockpit-sec-head" style={{ marginBottom: '6px' }}>
                  <span className="meta-subhead">Bấm mảnh đồ đang dư (1× / 2×)</span>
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
                <div className="compact-comp-grid">
                  {BASE_COMPONENTS.map((compName) => {
                    const count = looseComponents.filter((x) => x === compName).length;
                    return (
                      <button
                        key={compName}
                        type="button"
                        className={`compact-comp-btn ${count > 0 ? 'selected' : ''}`}
                        onClick={() => toggleLooseComponent(compName)}
                      >
                        <ItemIcon catalog={catalog} nameOrId={compName} size="xs" />
                        <span className="compact-comp-lbl">
                          {SHORT_COMPONENT_LABELS[compName] ?? compName}
                        </span>
                        {count > 0 && <span className="comp-count mono">×{count}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                role="tabpanel"
                aria-labelledby="myboard-tray-roster"
                hidden={leftTrayTab !== 'roster'}
                className="myboard-tray-body"
              >
                <div className="toolbar-group" style={{ justifyContent: 'space-between', marginBottom: '6px' }}>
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

                  <div className="toolbar-group" style={{ gap: '6px' }}>
                    <div className="meta-search-box" style={{ minWidth: '140px' }}>
                      <Search size={12} className="meta-search-icon" aria-hidden="true" />
                      <input
                        className="field-input meta-search-input"
                        value={champSearch}
                        onChange={(e) => setChampSearch(e.target.value)}
                        placeholder="Tìm tướng..."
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
                          {c === 0 ? 'All' : `${c}G`}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="builder-roster-grid" style={{ maxHeight: '190px', padding: 0 }}>
                  {filteredChampions.map((champ) => {
                    const onBoard = placedKeys.has(normalizeClientKey(champ.name));
                    const lockRule = getSet19UnlockRule(champ.name);
                    const isStillLocked = Boolean(
                      lockRule && !onBoard && !unlockedKeys.includes(lockRule.key)
                    );
                    return (
                      <button
                        key={champ.id}
                        type="button"
                        className={`roster-champ-tile ${onBoard ? 'on-board' : ''}`}
                        onClick={() => handleRosterClick(champ)}
                        title={
                          isStillLocked && lockRule
                            ? `${champ.name} (${champ.cost}G · 🔒 Mở khóa: ${lockRule.conditionVi})`
                            : `Thêm ${champ.name} (${champ.cost}G) vào ${addTarget === 'board' ? 'Sân' : 'Bench'}`
                        }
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
                        {isStillLocked && (
                          <span className="unlock-corner-badge" aria-label="Tướng mở khóa">
                            <Lock size={8} aria-hidden="true" />
                          </span>
                        )}
                        {onBoard && <span className="roster-placed-dot" aria-label="Đang trên sân" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* TAB 3: 5-Slot Shop Input for 0ms Reward Engine */}
              <div
                role="tabpanel"
                aria-labelledby="myboard-tray-shop"
                hidden={leftTrayTab !== 'shop'}
                className="myboard-tray-body"
              >
                <div className="cockpit-sec-head" style={{ marginBottom: '6px' }}>
                  <span className="meta-subhead">
                    Cửa hàng hiện tại ({shopUnits.length}/5 · bấm tướng để thêm hoặc bấm ×3 lên 2★)
                  </span>
                  {shopUnits.length > 0 && (
                    <button
                      type="button"
                      className="table-link-btn panel-meta"
                      onClick={() => setShopUnits([])}
                    >
                      Xóa Shop
                    </button>
                  )}
                </div>

                <div className="shop-slots-row">
                  {Array.from({ length: 5 }).map((_, idx) => {
                    const unitName = shopUnits[idx];
                    const asset = unitName ? resolveChampionAsset(catalog, unitName) : null;
                    return unitName ? (
                      <button
                        key={`shop-${idx}`}
                        type="button"
                        className={`shop-slot occupied ${costBorderClass(asset?.cost ?? 1)}`}
                        onClick={() =>
                          setShopUnits((prev) => prev.filter((__, i) => i !== idx))
                        }
                        title={`Bấm bỏ ${unitName} khỏi Shop`}
                      >
                        <ChampionAvatar
                          catalog={catalog}
                          name={unitName}
                          apiName={asset?.id}
                          cost={asset?.cost ?? 1}
                          size="xs"
                          showName
                        />
                        <span className="shop-slot-cost mono">{asset?.cost ?? 1}G ×</span>
                      </button>
                    ) : (
                      <div key={`shop-empty-${idx}`} className="shop-slot empty mono">
                        Shop {idx + 1}
                      </div>
                    );
                  })}
                </div>

                {/* Browser-Native 3-Mode Scanner: Shop (0đ) + 3 Augments (0đ) + Auto-Fill 4×7 Board (AI) */}
                <div style={{ marginTop: '7px' }}>
                  <LocalShopScannerPanel
                    plan={plan}
                    catalog={catalog}
                    stage={stage}
                    hp={hp}
                    gold={gold}
                    streak={streak}
                    activeTraits={report.activeTraits}
                    equippedItemCount={report.equippedItemCount}
                    looseComponentsCount={looseComponents.length}
                    boardUnitNames={board.map((u) => u.unitName)}
                    targetComp={report.transitionPaths[0]?.comp ?? null}
                    onDetectedShopUnits={(names) => {
                      setShopUnits(names.slice(0, 5));
                      setRightTab('actions');
                    }}
                    onApplyScannedBoard={handleApplyScannedBoard}
                    onQuotaUpdate={onQuotaUpdate}
                    onNotify={onNotify}
                  />
                </div>

                <div className="toolbar-group" style={{ justifyContent: 'space-between', margin: '7px 0 6px' }}>
                  <div className="meta-search-box" style={{ minWidth: '150px', flex: 1 }}>
                    <Search size={12} className="meta-search-icon" aria-hidden="true" />
                    <input
                      className="field-input meta-search-input"
                      value={champSearch}
                      onChange={(e) => setChampSearch(e.target.value)}
                      placeholder="Tìm tướng đang ra trong Shop..."
                      aria-label="Tìm tướng đang ra trong cửa hàng"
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
                        {c === 0 ? 'All' : `${c}G`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="builder-roster-grid" style={{ maxHeight: '150px', padding: 0 }}>
                  {filteredChampions.map((champ) => (
                    <div key={`shop-pick-${champ.id}`} className="shop-picker-wrap">
                      <button
                        type="button"
                        className="roster-champ-tile"
                        style={{ width: '100%' }}
                        onClick={() => handleAddToShop(champ.name, 1)}
                        title={`Thêm 1× ${champ.name} (${champ.cost}G) vào Shop`}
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
                      </button>
                      <button
                        type="button"
                        className="shop-triple-btn mono"
                        onClick={() => handleAddToShop(champ.name, 3)}
                        title={`Đặt nhanh 3× ${champ.name} trong Shop để chấm điểm Reward lên 2★`}
                      >
                        ×3
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT (45%): Clean 3-Tab Recommendations Dock (0ms Actions | Paths | DeepSeek AI) */}
        <section className="panel-card cockpit-panel" aria-label="Đề xuất tức thì cho bàn cờ của tôi">
          <div className="cockpit-tablist" role="tablist" aria-label="Các bảng đề xuất cho bàn cờ">
            <button
              type="button"
              role="tab"
              id="myboard-tab-actions"
              className="cockpit-tab"
              aria-selected={rightTab === 'actions'}
              onClick={() => setRightTab('actions')}
            >
              <TrendingUp size={13} aria-hidden="true" />
              <span>Hành động 0ms</span>
            </button>

            <button
              type="button"
              role="tab"
              id="myboard-tab-paths"
              className="cockpit-tab"
              aria-selected={rightTab === 'paths'}
              onClick={() => setRightTab('paths')}
            >
              <ArrowRightLeft size={13} aria-hidden="true" />
              <span>Lộ trình bài</span>
              {(board.length > 0 || looseComponents.length > 0) && report.transitionPaths[0] && (
                <span className="cockpit-badge mono">{report.transitionPaths[0].matchScore}%</span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              id="myboard-tab-unlocks"
              className="cockpit-tab"
              aria-selected={rightTab === 'unlocks'}
              onClick={() => setRightTab('unlocks')}
            >
              <Lock size={13} aria-hidden="true" />
              <span>Mở khóa</span>
              {report.unlockReport.readyDilutionRisks.length > 0 ? (
                <span className="cockpit-badge danger mono">
                  !{report.unlockReport.readyDilutionRisks.length}
                </span>
              ) : report.unlockReport.readyWanted.length > 0 ? (
                <span className="cockpit-badge mono" style={{ background: 'var(--success)', color: '#0c1218' }}>
                  {report.unlockReport.readyWanted.length}
                </span>
              ) : (
                <span className="cockpit-badge mono">
                  {report.unlockReport.unlockedCount}/{report.unlockReport.totalUnlockables}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              id="myboard-tab-ai"
              className="cockpit-tab"
              aria-selected={rightTab === 'ai'}
              onClick={() => setRightTab('ai')}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>AI DeepSeek</span>
              {aiResult && <span className="live-dot-pulse" aria-label="Đã có kết quả AI" />}
            </button>
          </div>

          {/* RIGHT TAB 1: Instant 0ms Reward Decision + Slam + Best +1 Spike Units */}
          <div
            role="tabpanel"
            aria-labelledby="myboard-tab-actions"
            hidden={rightTab !== 'actions'}
            className="cockpit-panel-body"
          >
            {/* 0ms Patch-Adaptive Reward Engine Verdict Card (lights up whenever Shop has units!) */}
            {shopUnits.length > 0 && (
              <div
                className={`reward-card ${
                  rewardReport.bestAction.actionType === 'HOLD' ? 'verdict-hold' : 'verdict-buy'
                }`}
              >
                <div className="reward-card-head">
                  <div className="toolbar-group" style={{ gap: '6px' }}>
                    <span
                      className={`reward-ev-pill mono ${
                        rewardReport.bestAction.totalEv > 0 ? 'pos' : 'neg'
                      }`}
                    >
                      {rewardReport.bestAction.actionType === 'HOLD'
                        ? 'BỎ QUA · 0.0G'
                        : `MUA · +${rewardReport.bestAction.totalEv.toFixed(1)}G EV`}
                    </span>
                    <strong style={{ fontSize: '12.5px' }}>{rewardReport.bestAction.title}</strong>
                  </div>
                  <span
                    className="panel-meta mono"
                    title="Trọng số Patch tự hiệu chỉnh bằng Bayesian Shrinkage từ D1"
                  >
                    Patch {rewardReport.patchVersion} · {rewardReport.calibratedUnits} tướng
                  </span>
                </div>

                <div className="panel-meta" style={{ fontSize: '12px' }}>
                  {rewardReport.bestAction.subtitle} · Tỉ lệ thắng vòng:{' '}
                  <strong className="mono">
                    {rewardReport.bestAction.winProbBefore}% → {rewardReport.bestAction.winProbAfter}%
                  </strong>
                </div>

                {/* Transparent 5-Component EV Breakdown */}
                {(() => {
                  const activeToBreak =
                    rewardReport.bestAction.actionType === 'HOLD' && rewardReport.candidates[1]
                      ? rewardReport.candidates[1]
                      : rewardReport.bestAction;
                  const b = activeToBreak.breakdown;
                  const chips: Array<{ lbl: string; val: number }> = [
                    { lbl: 'Sức mạnh', val: b.combatEv },
                    { lbl: 'Lãi/Vốn', val: b.econEv },
                    { lbl: 'Chuỗi', val: b.streakEv },
                    { lbl: 'Máu', val: b.hpEv },
                    { lbl: 'Cầm đồ', val: b.flexEv },
                  ];
                  if (Math.abs(b.unlockEv) >= 0.05) {
                    chips.push({ lbl: 'Mở khóa', val: b.unlockEv });
                  }
                  return (
                    <div className="reward-breakdown-row">
                      {chips.map((ch) => (
                        <span
                          key={ch.lbl}
                          className={`reward-metric-chip mono ${
                            ch.val > 0.05 ? 'pos' : ch.val < -0.05 ? 'neg' : ''
                          }`}
                        >
                          {ch.lbl}: {ch.val >= 0 ? `+${ch.val.toFixed(1)}` : ch.val.toFixed(1)}G
                        </span>
                      ))}
                    </div>
                  );
                })()}

                {/* Candidate Comparison List + 1-Click Execute */}
                <div className="reward-options-list">
                  {rewardReport.candidates.slice(0, 3).map((cand, idx) => (
                    <div
                      key={cand.id}
                      className={`reward-option-row ${idx === 0 ? 'is-best' : ''}`}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="pivot-comp-name" style={{ fontSize: '12px' }}>
                          <span
                            className={`mono ${
                              cand.totalEv > 0
                                ? 'text-success'
                                : cand.totalEv < 0
                                  ? 'text-danger'
                                  : ''
                            }`}
                          >
                            {cand.totalEv >= 0 ? `+${cand.totalEv.toFixed(1)}G` : `${cand.totalEv.toFixed(1)}G`}
                          </span>{' '}
                          <span>{cand.title}</span>
                        </div>
                        <div className="panel-meta">
                          {cand.notes[0] || cand.subtitle}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-sm ${idx === 0 && cand.totalEv > 0 ? 'btn-primary' : ''}`}
                        onClick={() => handleExecuteRewardAction(cand)}
                      >
                        {cand.actionType === 'HOLD' ? 'Bỏ qua' : 'Chọn'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {board.length === 0 && bench.length === 0 && looseComponents.length === 0 && shopUnits.length === 0 ? (
              <div className="cockpit-empty-state">
                <Layers size={28} style={{ color: 'var(--accent)', opacity: 0.7 }} aria-hidden="true" />
                <strong>Bàn cờ của bạn hiện đang trống</strong>
                <p className="panel-meta" style={{ maxWidth: '380px', margin: 0, lineHeight: 1.55 }}>
                  Bấm chọn tướng bạn đang có trong khung <strong>Thêm tướng Set 19</strong>, nhập mảnh đồ rời, hoặc mở tab <strong>Shop &amp; Reward</strong> (bấm <code>×3</code>) để hệ thống tính toán EV mua 2★ vs giữ lợi tức &amp; chuỗi tức thì!
                </p>
              </div>
            ) : (
              <>
                {report.boardAlerts.length > 0 && (
                  <div className="myboard-alerts-row">
                    {report.boardAlerts.map((alert, i) => (
                      <div key={i} className="myboard-alert-pill">
                        <AlertTriangle size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} aria-hidden="true" />
                        <span>{alert}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* 1-Click Slam Targets */}
                <div>
                  <div className="cockpit-sec-head" style={{ marginBottom: '6px' }}>
                    <span className="meta-subhead">
                      Ghép mảnh rời &amp; Lắp lên sân (1-Click)
                    </span>
                    <span className="panel-meta mono">{report.slamRecommendations.length} gợi ý</span>
                  </div>

                  {report.slamRecommendations.length === 0 ? (
                    <div className="panel-meta" style={{ fontSize: '12px' }}>
                      Chọn ít nhất 2 mảnh đồ rời bên trái để nhận gợi ý ghép đồ Slam ngay.
                    </div>
                  ) : (
                    <div className="pivot-list">
                      {report.slamRecommendations.slice(0, 3).map((rec) => (
                        <div key={rec.item.apiName} className="slam-target-row compact">
                          <div className="toolbar-group" style={{ gap: '8px', flex: 1, minWidth: 0 }}>
                            <ItemIcon catalog={catalog} nameOrId={rec.item.nameVi} size="sm" />
                            <div style={{ minWidth: 0 }}>
                              <div className="pivot-comp-name">
                                {rec.item.nameVi}{' '}
                                {rec.isBisMatch && <span className="uncontested-badge">BiS</span>}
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

                {/* Top 4 Best +1 Spike Units */}
                {board.length > 0 && (
                  <div style={{ marginTop: '4px' }}>
                    <div className="cockpit-sec-head" style={{ marginBottom: '6px' }}>
                      <span className="meta-subhead">Tướng +1 mạnh nhất nên thêm tiếp theo</span>
                      <span className="panel-meta mono">Shop Lv{level}</span>
                    </div>

                    <div className="plusone-grid">
                      {report.bestPlusOneUnits.map((opt) => (
                        <article key={opt.champion.id} className="plusone-card compact">
                          <div className="toolbar-group" style={{ gap: '8px', flex: 1, minWidth: 0 }}>
                            <ChampionAvatar
                              catalog={catalog}
                              name={opt.champion.name}
                              apiName={opt.champion.id}
                              cost={opt.champion.cost}
                              size="xs"
                              onSelect={onSelectChampion}
                            />
                            <div style={{ minWidth: 0 }}>
                              <div className="pivot-comp-name">
                                {opt.champion.name}{' '}
                                <span className="mono panel-meta">
                                  ({opt.champion.cost}G · {opt.roleTag})
                                </span>
                                {opt.isLocked && (
                                  <span className="unlock-pill-mini" title={opt.unlockShortTag}>
                                    🔒 Khóa
                                  </span>
                                )}
                              </div>
                              <div className="panel-meta">{opt.reason}</div>
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => {
                              addUnitToBoard(opt.champion, null);
                              onNotify(`Đã thêm ${opt.champion.name} lên sân đấu!`);
                            }}
                          >
                            <Plus size={12} aria-hidden="true" />
                            <span>Thêm</span>
                          </button>
                        </article>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* RIGHT TAB 2: Top 3 Transition Diff Paths (Keep / Replace / Missing) */}
          <div
            role="tabpanel"
            aria-labelledby="myboard-tab-paths"
            hidden={rightTab !== 'paths'}
            className="cockpit-panel-body"
          >
            <div className="meta-subhead">
              Lộ trình nâng cấp từ bàn hiện tại (Giữ / Bán thay / Cần tìm)
            </div>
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
                        <span className="diff-badge replace">
                          Bán thay ({path.replaceUnits.length})
                        </span>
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

          {/* RIGHT TAB 3: Set 19 — 32 Unlockable Champions Tracker & Pool Dilution Guard */}
          <div
            role="tabpanel"
            aria-labelledby="myboard-tab-unlocks"
            hidden={rightTab !== 'unlocks'}
            className="cockpit-panel-body"
          >
            <div className="cockpit-sec-head">
              <span className="meta-subhead">
                32 Tướng Mở Khóa Mùa 19 ({report.unlockReport.unlockedCount}/32 đã mở)
              </span>
              <div className="cost-filter-group">
                {[0, 1, 4, 5, 7].map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`cost-filter-btn ${unlockFilterCost === c ? 'active' : ''}`}
                    onClick={() => setUnlockFilterCost(c)}
                  >
                    {c === 0 ? 'All' : c === 1 ? '1–3G' : `${c}G`}
                  </button>
                ))}
              </div>
            </div>

            {report.unlockReport.readyDilutionRisks.length > 0 && (
              <div className="unlock-alert-box danger">
                <strong>⚠ Cảnh báo Loãng bể Shop (Pool Dilution):</strong>
                {report.unlockReport.readyDilutionRisks.map((d) => (
                  <div key={d.rule.key} style={{ fontSize: '12px', marginTop: '3px' }}>
                    • <strong>{d.rule.name} ({d.rule.cost}G)</strong> đang đủ điều kiện mở ({d.rule.shortTag}) nhưng không nằm trong khung bài mục tiêu — tránh kích mở nhầm làm giảm tỉ lệ roll chủ lực!
                  </div>
                ))}
              </div>
            )}

            {report.unlockReport.readyWanted.length > 0 && (
              <div className="unlock-alert-box ready">
                <strong>✓ Sẵn sàng xuất hiện ở ô cuối cửa hàng kế tiếp:</strong>
                {report.unlockReport.readyWanted.map((item) => (
                  <div key={item.rule.key} className="unlock-ready-row">
                    <span>
                      <strong>{item.rule.name} ({item.rule.cost}G)</strong> — {item.progressLabel}
                    </span>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => toggleUnlockKey(item.rule.key)}
                    >
                      Đánh dấu đã mở
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="unlock-list-scroll">
              {report.unlockReport.allItems
                .filter((it) => {
                  if (unlockFilterCost === 0) return true;
                  if (unlockFilterCost === 1) return it.rule.cost <= 3;
                  return it.rule.cost === unlockFilterCost;
                })
                .sort((a, b) => {
                  const rank = (s: string) =>
                    s === 'ready' ? 0 : s === 'near' ? 1 : s === 'locked' ? 2 : 3;
                  return (
                    rank(a.status) - rank(b.status) ||
                    Number(b.isWantedByTargetComp) - Number(a.isWantedByTargetComp) ||
                    a.rule.cost - b.rule.cost
                  );
                })
                .map((it) => (
                  <div
                    key={it.rule.key}
                    className={`unlock-item-row status-${it.status} ${
                      it.isDilutionRisk ? 'is-dilution' : ''
                    }`}
                  >
                    <div className="toolbar-group" style={{ gap: '8px', flex: 1, minWidth: 0 }}>
                      <ChampionAvatar
                        catalog={catalog}
                        name={it.rule.name.replace(/\s*\(.*\)$/, '')}
                        cost={it.rule.cost}
                        size="xs"
                        onSelect={onSelectChampion}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div className="pivot-comp-name" style={{ fontSize: '12px' }}>
                          <span>{it.rule.name}</span>
                          <span className="mono panel-meta">({it.rule.cost}G)</span>
                          {it.isWantedByTargetComp && (
                            <span className="uncontested-badge">Cần cho bài</span>
                          )}
                          {it.status === 'ready' && !it.isDilutionRisk && (
                            <span className="uncontested-badge">Sẵn sàng!</span>
                          )}
                          {it.isDilutionRisk && (
                            <span className="contested-badge">Loãng bể!</span>
                          )}
                        </div>
                        <div className="panel-meta">
                          {it.status === 'near' || it.status === 'ready'
                            ? it.progressLabel
                            : it.rule.conditionVi}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      className={`btn btn-sm ${it.status === 'unlocked' ? 'btn-primary' : 'btn-ghost'}`}
                      onClick={() => toggleUnlockKey(it.rule.key)}
                      title={
                        it.status === 'unlocked'
                          ? 'Bỏ đánh dấu đã mở khóa'
                          : 'Đánh dấu đã mở khóa tướng này trong trận'
                      }
                    >
                      {it.status === 'unlocked' ? (
                        <>
                          <Unlock size={11} aria-hidden="true" />
                          <span>Đã mở</span>
                        </>
                      ) : (
                        <>
                          <Lock size={11} aria-hidden="true" />
                          <span>Mở</span>
                        </>
                      )}
                    </button>
                  </div>
                ))}
            </div>
          </div>

          {/* RIGHT TAB 4: DeepSeek AI 3-Action Coach + Screen Capture */}
          <div
            role="tabpanel"
            aria-labelledby="myboard-tab-ai"
            hidden={rightTab !== 'ai'}
            className="cockpit-panel-body"
          >
            <div className="cockpit-sec-head">
              <span className="meta-subhead">DeepSeek chốt 3 việc làm ngay cho đúng bàn này</span>
              <div className="toolbar-group" style={{ gap: '5px' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${screenActive ? 'btn-primary' : ''}`}
                  onClick={() => void handleToggleScreenShare()}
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

            {screenActive && (
              <div className="practice-preview-row">
                <video ref={screenVideoRef} muted playsInline className="practice-video-preview" />
                <div className="panel-meta">
                  Đang kết nối luồng màn hình — bấm <strong>Phân tích ngay</strong> để gửi ảnh kèm danh sách tướng &amp; đồ trên sân.
                </div>
              </div>
            )}

            {capturedBoardImg && !screenActive && (
              <div className="toolbar-group">
                <span className="policy-clean-badge">Đã đính 1 ảnh bàn cờ cho DeepSeek Vision</span>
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
                placeholder="Hỏi thêm cho bàn này (VD: Nên xả tiền tìm Jhin 2★ không?)..."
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

            {aiResult ? (
              <div className="builder-ai-card">
                <div className="builder-ai-head">
                  <strong>
                    Đề xuất cho bàn Lv{level} · Vòng {stage}
                  </strong>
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
              <div className="panel-meta" style={{ fontSize: '12.5px' }}>
                Bấm <strong>Phân tích ngay</strong> để nhận đúng 3 việc làm tức thì (Nâng cấp, Ghép đồ, Kinh tế) theo đúng máu và vàng hiện tại.
              </div>
            )}

            {!quota?.aiConfigured && (
              <details className="cockpit-disclosure">
                <summary>
                  <KeyRound size={12} aria-hidden="true" />
                  <span>Cài khóa DeepSeek sk-... tạm thời (tùy chọn)</span>
                </summary>
                <div className="cockpit-disclosure-body">
                  <input
                    type="password"
                    className="field-input builder-item-search"
                    value={sessionApiKey}
                    onChange={(e) => setSessionApiKey(e.target.value)}
                    placeholder="sk-... (DeepSeek Vision, chỉ giữ tạm trong trình duyệt)"
                    aria-label="Khóa DeepSeek phiên tạm"
                  />
                </div>
              </details>
            )}
          </div>
        </section>
      </div>

      {/* Subtle Web-Only Ad Slot placed cleanly BELOW the coaching workspace */}
      <AdBannerSlot plan={plan} slotName="MYBOARD-BOTTOM" onUpgradeClick={onGoPricing} />
    </div>
  );
}
