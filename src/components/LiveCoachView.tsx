import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Crosshair,
  Dices,
  Eye,
  Hammer,
  ImagePlus,
  KeyRound,
  LayoutGrid,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  PictureInPicture2,
  Plus,
  Radio,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  analyzePracticeScreenSnapshot,
  askLiveQuickLookup,
  requestLiveToken,
} from '../services/apiClient';
import { buildCompanionFromComp, LivePipController } from '../services/companionPip';
import {
  captureVideoFrameJpeg,
  GeminiLiveSessionManager,
  isBrowserSpeechSupported,
  listenOnceVietnameseSpeech,
  speakShortVietnamese,
} from '../services/geminiLiveClient';
import {
  applyCounterPositionPreset,
  BASE_COMPONENTS,
  calculateRollOdds,
  COUNTER_PRESET_OPTIONS,
  getStageTempoAdvice,
  LIVE_STAGES,
  rankInstantPivotOptions,
} from '../services/liveMatchMath';
import { getSet19UnlockRule } from '../services/set19Unlocks';
import type {
  CatalogPayload,
  CounterPositionPreset,
  LiveCoachMode,
  LiveStageId,
  OwnedMetaComp,
  OwnedMetaItem,
  PlanMode,
  PracticeSnapshotFocus,
  QuotaStatus,
} from '../types/api';
import { AdBannerSlot } from './AdBannerSlot';
import { ChampionAvatar, costBorderClass } from './ChampionAvatar';
import { ItemIcon } from './ItemIcon';
import { RealtimeMatchBar, type HeroActionSpec } from './RealtimeMatchBar';
import { SafeMarkdown } from './SafeMarkdown';

interface LiveCoachViewProps {
  plan: PlanMode;
  catalog: CatalogPayload | null;
  comps: OwnedMetaComp[];
  items: OwnedMetaItem[];
  quota: QuotaStatus | null;
  activeCompId: string | null;
  stage: LiveStageId;
  selectedComponents: string[];
  checkedUnitNames: string[];
  onSelectCompId: (compId: string) => void;
  onStageChange: (stage: LiveStageId) => void;
  onSelectedComponentsChange: (next: string[]) => void;
  onCheckedUnitNamesChange: (next: string[]) => void;
  onOpenCompInBuilder: (comp: OwnedMetaComp) => void;
  onSelectChampion: (name: string) => void;
  onQuotaUpdate: (q: QuotaStatus) => void;
  onNotify: (msg: string) => void;
  onGoPricing: () => void;
}

interface QuickLogEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  meta?: string;
}

interface StagedSnapshot {
  id: string;
  dataUrl: string;
  base64: string;
  label: string;
}

type LeftDockTab = 'items' | 'scout' | 'roll';
type RightDockTab = 'board' | 'ai';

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

const QUICK_REFERENCE_CHIPS = [
  'Đồ chuẩn Carry?',
  'Mốc lên cấp vòng này?',
  'Mảnh hiện tại Slam gì?',
  'Bị tranh thì xoay bài nào?',
];

export function LiveCoachView({
  plan,
  catalog,
  comps,
  items,
  quota,
  activeCompId,
  stage,
  selectedComponents,
  checkedUnitNames,
  onSelectCompId,
  onStageChange,
  onSelectedComponentsChange,
  onCheckedUnitNamesChange,
  onOpenCompInBuilder,
  onSelectChampion,
  onQuotaUpdate,
  onNotify,
  onGoPricing,
}: LiveCoachViewProps) {
  // Focused 1-viewport sub-tabs (eliminates vertical clutter!)
  const [leftTab, setLeftTab] = useState<LeftDockTab>('items');
  const [rightTab, setRightTab] = useState<RightDockTab>('board');

  // Mode & Riot compliance confirmation dialog
  const [mode, setMode] = useState<LiveCoachMode>('ranked_reference');
  const [pendingScreenShareAfterConfirm, setPendingScreenShareAfterConfirm] = useState(false);
  const practiceDialogRef = useRef<HTMLDialogElement | null>(null);

  // Match telemetry & Lobby Scout / Counter Positioning state (clean match start at 2-1!)
  const [level, setLevel] = useState<number>(4);
  const [gold, setGold] = useState<number>(10);
  const [hp, setHp] = useState<number>(100);
  const [counterPreset, setCounterPreset] = useState<CounterPositionPreset>('default');
  const [contestedCompIds, setContestedCompIds] = useState<string[]>([]);
  const [ownedUnitFilter, setOwnedUnitFilter] = useState<string[]>([]);
  const [unitQuickQuery, setUnitQuickQuery] = useState('');

  // Roll Odds Calculator state (auto-syncs Level & Gold from RealtimeMatchBar)
  const [rollLevel, setRollLevel] = useState<number>(5);
  const [rollCost, setRollCost] = useState<number>(4);
  const [rollGold, setRollGold] = useState<number>(10);
  const [rollOwned, setRollOwned] = useState<number>(0);
  const [rollContested, setRollContested] = useState<number>(0);

  // Quick Voice / Text Reference state
  const [quickInput, setQuickInput] = useState('');
  const [quickLoading, setQuickLoading] = useState(false);
  const [listeningSpeech, setListeningSpeech] = useState(false);
  const [ttsMuted, setTtsMuted] = useState(false);
  const [logs, setLogs] = useState<QuickLogEntry[]>([]);
  const quickFormRef = useRef<HTMLFormElement | null>(null);

  // Gemini 4 Live + Practice Multi-Snapshot Vision state
  const [sessionApiKey, setSessionApiKey] = useState('');
  const [liveStatus, setLiveStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [liveDetail, setLiveDetail] = useState('');
  const [pttActive, setPttActive] = useState(false);
  const liveManagerRef = useRef<GeminiLiveSessionManager | null>(null);

  const [screenActive, setScreenActive] = useState(false);
  const [stagedSnapshots, setStagedSnapshots] = useState<StagedSnapshot[]>([]);
  const [snapLoadingFocus, setSnapLoadingFocus] = useState<PracticeSnapshotFocus | null>(null);
  const [snapNote, setSnapNote] = useState('');
  const [snapAnalysis, setSnapAnalysis] = useState<{
    markdown: string;
    meta: string;
    focus: PracticeSnapshotFocus;
    framesAnalyzed: number;
    recommendedPreset: CounterPositionPreset | null;
    recommendedCompId: string | null;
  } | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  // 2-Way Live PiP Controller
  const pipRef = useRef<LivePipController | null>(null);
  const [pipOpen, setPipOpen] = useState(false);

  useEffect(() => {
    pipRef.current = new LivePipController();
    liveManagerRef.current = new GeminiLiveSessionManager();
    return () => {
      pipRef.current?.close();
      liveManagerRef.current?.disconnect();
      if (screenStreamRef.current) {
        for (const t of screenStreamRef.current.getTracks()) t.stop();
      }
    };
  }, []);

  useEffect(() => {
    liveManagerRef.current?.setMuted(ttsMuted);
  }, [ttsMuted]);

  const handleLevelChange = useCallback((lv: number) => {
    setLevel(lv);
    if (lv >= 5 && lv <= 9) setRollLevel(lv);
  }, []);

  const handleGoldChange = useCallback((g: number) => {
    setGold(g);
    const snapped = Math.max(10, Math.min(50, Math.round(g / 10) * 10 || 10));
    setRollGold(snapped);
  }, []);

  const activeComp = useMemo(() => {
    if (!activeCompId) return null;
    return comps.find((c) => c.id === activeCompId) ?? null;
  }, [comps, activeCompId]);

  const { craftableSlams, topPivots, uncontestedPivots } = useMemo(
    () =>
      rankInstantPivotOptions(
        selectedComponents,
        ownedUnitFilter,
        comps,
        items,
        contestedCompIds
      ),
    [selectedComponents, ownedUnitFilter, comps, items, contestedCompIds]
  );

  const isActiveCompContested = Boolean(activeComp && contestedCompIds.includes(activeComp.id));
  const bestUncontestedPivot = uncontestedPivots.find((p) => p.comp.id !== activeComp?.id) ?? null;

  const stageAdvice = useMemo(
    () => getStageTempoAdvice(stage, level, gold, hp, activeComp),
    [stage, level, gold, hp, activeComp]
  );

  const rollOdds = useMemo(
    () =>
      calculateRollOdds({
        level: rollLevel,
        unitCost: rollCost,
        goldToSpend: rollGold,
        copiesOwned: rollOwned,
        copiesOutOfPool: rollContested,
      }),
    [rollLevel, rollCost, rollGold, rollOwned, rollContested]
  );

  const activePresetMeta = useMemo(
    () => COUNTER_PRESET_OPTIONS.find((p) => p.id === counterPreset) ?? COUNTER_PRESET_OPTIONS[0],
    [counterPreset]
  );

  const displayPositioning = useMemo(
    () => applyCounterPositionPreset(activeComp?.positioning ?? [], counterPreset),
    [activeComp, counterPreset]
  );

  const hexMap = useMemo(() => {
    const map = new Map<string, (typeof displayPositioning)[number]>();
    for (const p of displayPositioning) {
      map.set(`${p.row}-${p.col}`, p);
    }
    return map;
  }, [displayPositioning]);

  const craftableNameSet = useMemo(
    () => new Set(craftableSlams.map((s) => s.nameVi.toLowerCase())),
    [craftableSlams]
  );

  const quickUnitPool = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ name: string; cost: number; apiName: string }> = [];
    for (const c of comps) {
      for (const u of c.units) {
        const key = u.name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({ name: u.name, cost: u.cost, apiName: u.apiName });
      }
    }
    const q = unitQuickQuery.trim().toLowerCase();
    return list
      .filter((u) => !q || u.name.toLowerCase().includes(q))
      .sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name, 'vi'))
      .slice(0, 12);
  }, [comps, unitQuickQuery]);

  // Single Hero Action Callout — 1 glance tells you THE most important move right now!
  const heroAction = useMemo<HeroActionSpec>(() => {
    if (isActiveCompContested && bestUncontestedPivot) {
      return {
        urgency: 'critical',
        badge: 'BỊ TRANH BÀI',
        headline: `Xoay ngay sang [${bestUncontestedPivot.comp.tier}] ${bestUncontestedPivot.comp.nameVi}`,
        subtext: bestUncontestedPivot.reason,
        ctaLabel: 'Xoay bài 1 chạm',
        onCtaClick: () => {
          onSelectCompId(bestUncontestedPivot.comp.id);
          onNotify(`Đã xoay sang bài rảnh "${bestUncontestedPivot.comp.nameVi}"!`);
        },
      };
    }

    if (hp <= 25 && gold >= 20) {
      return {
        urgency: 'critical',
        badge: `MÁU THẤP ${hp} HP`,
        headline: `Xả tiền ngay (${gold}G → 0G) nâng cấp 2★ giữ Top 4`,
        subtext: stageAdvice.actionBullets[0],
        ctaLabel: 'Xem tỉ lệ Roll',
        onCtaClick: () => setLeftTab('roll'),
      };
    }

    if (selectedComponents.length === 0 && !activeComp) {
      return {
        urgency: 'normal',
        badge: `VÒNG ${stage}`,
        headline: 'Chưa có dữ liệu trận — bấm mảnh đồ bạn vừa nhặt bên trái hoặc ghim 1 bài Meta',
        subtext: stageAdvice.headline,
      };
    }

    const bestSlam = craftableSlams[0];
    return {
      urgency: stageAdvice.urgency,
      badge: `VÒNG ${stage}`,
      headline: stageAdvice.actionBullets[0] || stageAdvice.headline,
      subtext: bestSlam
        ? `Ghép ngay: ${bestSlam.nameVi} (Avg ${bestSlam.avgPlace.toFixed(2)})`
        : stageAdvice.headline,
    };
  }, [
    isActiveCompContested,
    bestUncontestedPivot,
    hp,
    gold,
    stage,
    stageAdvice,
    craftableSlams,
    selectedComponents.length,
    activeComp,
    onSelectCompId,
    onNotify,
  ]);

  const toggleComponent = (compName: string) => {
    const count = selectedComponents.filter((c) => c === compName).length;
    if (count >= 2) {
      onSelectedComponentsChange(selectedComponents.filter((c) => c !== compName));
    } else {
      onSelectedComponentsChange([...selectedComponents, compName]);
    }
  };

  const toggleOwnedUnitFilter = (name: string) => {
    setOwnedUnitFilter((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  };

  const toggleContestedComp = (compId: string) => {
    setContestedCompIds((prev) => {
      const exists = prev.includes(compId);
      const next = exists ? prev.filter((id) => id !== compId) : [...prev, compId];
      if (!exists && activeComp?.id === compId) {
        setRollContested((c) => Math.min(20, Math.max(c, 3)));
      }
      return next;
    });
  };

  const toggleCheckedUnit = useCallback(
    (unitName: string) => {
      onCheckedUnitNamesChange(
        checkedUnitNames.includes(unitName)
          ? checkedUnitNames.filter((x) => x !== unitName)
          : [...checkedUnitNames, unitName]
      );
    },
    [checkedUnitNames, onCheckedUnitNamesChange]
  );

  const stepStage = useCallback(
    (delta: -1 | 1) => {
      const idx = LIVE_STAGES.indexOf(stage);
      const nextIdx = Math.max(0, Math.min(LIVE_STAGES.length - 1, idx + delta));
      onStageChange(LIVE_STAGES[nextIdx]);
    },
    [stage, onStageChange]
  );

  const cycleCounterPreset = useCallback(() => {
    setCounterPreset((prev) => {
      const idx = COUNTER_PRESET_OPTIONS.findIndex((p) => p.id === prev);
      return COUNTER_PRESET_OPTIONS[(idx + 1) % COUNTER_PRESET_OPTIONS.length].id;
    });
  }, []);

  const runQuickAsk = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      if (!trimmed || quickLoading) return;

      setRightTab('ai');
      setLogs((prev) => [
        ...prev.slice(-6),
        { id: crypto.randomUUID(), role: 'user', text: trimmed },
      ]);

      if (liveManagerRef.current?.connected) {
        liveManagerRef.current.sendTextTurn(trimmed);
        return;
      }

      setQuickLoading(true);
      try {
        const res = await askLiveQuickLookup(plan, {
          question: trimmed,
          mode,
          stage,
          selectedComponents,
          activeCompId: activeComp?.id,
        });
        onQuotaUpdate(res.quota);
        setLogs((prev) => [
          ...prev.slice(-6),
          {
            id: crypto.randomUUID(),
            role: 'assistant',
            text: res.answerMarkdown,
            meta: `${res.providerUsed} · ${res.modelUsed}`,
          },
        ]);
        if (!ttsMuted) {
          speakShortVietnamese(res.answerText);
        }
      } catch (err) {
        setLogs((prev) => [
          ...prev.slice(-6),
          {
            id: crypto.randomUUID(),
            role: 'assistant',
            text: err instanceof Error ? err.message : 'Không thể tra cứu nhanh.',
          },
        ]);
      } finally {
        setQuickLoading(false);
      }
    },
    [quickLoading, plan, mode, stage, selectedComponents, activeComp?.id, onQuotaUpdate, ttsMuted]
  );

  const handleOneShotVoice = useCallback(async () => {
    setRightTab('ai');
    if (liveManagerRef.current?.connected) {
      if (pttActive) {
        liveManagerRef.current.stopPushToTalk();
        setPttActive(false);
      } else {
        try {
          await liveManagerRef.current.startPushToTalk();
          setPttActive(true);
        } catch (err) {
          onNotify(err instanceof Error ? err.message : 'Không mở được Micro.');
        }
      }
      return;
    }

    if (!isBrowserSpeechSupported()) {
      onNotify('Trình duyệt chưa hỗ trợ Web Speech — hãy gõ câu hỏi nhanh ở ô bên cạnh.');
      return;
    }

    setListeningSpeech(true);
    try {
      const transcript = await listenOnceVietnameseSpeech();
      setListeningSpeech(false);
      await runQuickAsk(transcript);
    } catch (err) {
      setListeningSpeech(false);
      onNotify(err instanceof Error ? err.message : 'Không nhận diện được giọng nói.');
    }
  }, [pttActive, onNotify, runQuickAsk]);

  const latestAssistantPlain = useMemo(() => {
    const last = [...logs].reverse().find((l) => l.role === 'assistant');
    if (!last) return undefined;
    return last.text.replace(/[*_`#>-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
  }, [logs]);

  const pipPayload = useMemo(() => {
    if (!activeComp) return null;
    return buildCompanionFromComp(activeComp, catalog, {
      stage,
      stageTip: heroAction.headline,
      mirrored: counterPreset === 'mirror',
      counterPresetLabel: activePresetMeta.shortLabel,
      positioning: displayPositioning,
      checkedUnitNames,
      craftableBisSet: craftableSlams.map((s) => s.nameVi),
      latestVoiceReply: latestAssistantPlain,
    });
  }, [
    activeComp,
    catalog,
    stage,
    heroAction.headline,
    counterPreset,
    activePresetMeta.shortLabel,
    displayPositioning,
    checkedUnitNames,
    craftableSlams,
    latestAssistantPlain,
  ]);

  const pipHandlers = useMemo(
    () => ({
      onPrevStage: () => stepStage(-1),
      onNextStage: () => stepStage(1),
      onCyclePreset: cycleCounterPreset,
      onToggleUnitChecked: (unitName: string) => toggleCheckedUnit(unitName),
      onQuickVoiceTrigger: () => void handleOneShotVoice(),
      onClose: () => setPipOpen(false),
    }),
    [stepStage, cycleCounterPreset, toggleCheckedUnit, handleOneShotVoice]
  );

  useEffect(() => {
    if (pipOpen && pipPayload && pipRef.current?.isOpen) {
      pipRef.current.sync(pipPayload, pipHandlers);
    }
  }, [pipOpen, pipPayload, pipHandlers]);

  const handleOpenOrSyncPip = async () => {
    if (!pipPayload || !pipRef.current) return;
    const res = await pipRef.current.openOrUpdate(pipPayload, pipHandlers);
    if (res.ok) {
      setPipOpen(true);
      onNotify(
        res.mode === 'pip'
          ? 'Đã mở & đồng bộ 2 chiều Live PiP HUD (0 Ads).'
          : 'Đã mở cửa sổ nổi Live HUD (0 Ads).'
      );
    } else if (res.error) {
      onNotify(res.error);
    }
  };

  const handleConnectGeminiLive = async () => {
    if (liveManagerRef.current?.connected) {
      liveManagerRef.current.disconnect();
      setLiveStatus('idle');
      setLiveDetail('');
      setPttActive(false);
      return;
    }

    setLiveStatus('connecting');
    setLiveDetail('Đang xin Ephemeral Token từ Cloudflare Worker...');
    try {
      const tokenRes = await requestLiveToken(plan, {
        mode,
        stage,
        activeCompId: activeComp?.id,
        sessionApiKey: sessionApiKey.trim() || undefined,
      });
      onQuotaUpdate(tokenRes.quota);

      if (!tokenRes.supported || !tokenRes.token) {
        setLiveStatus('idle');
        setLiveDetail(tokenRes.fallbackReason || 'Đang dùng chế độ Voice D1 dự phòng.');
        onNotify(
          tokenRes.fallbackReason ||
            'Chưa có GEMINI_API_KEY — bạn vẫn dùng được nút Mic tiếng Việt + D1 ngay.'
        );
        return;
      }

      await liveManagerRef.current?.connect(tokenRes.token, tokenRes.model, {
        onStatusChange: (st, detail) => {
          setLiveStatus(st);
          if (detail) setLiveDetail(detail);
        },
        onUserTranscript: (text) => {
          setLogs((prev) => [
            ...prev.slice(-6),
            { id: crypto.randomUUID(), role: 'user', text },
          ]);
        },
        onModelTranscript: (text, isFinal) => {
          if (!isFinal) return;
          setLogs((prev) => [
            ...prev.slice(-6),
            {
              id: crypto.randomUUID(),
              role: 'assistant',
              text,
              meta: 'Gemini 4 Live (Voice)',
            },
          ]);
        },
      });
    } catch (err) {
      setLiveStatus('error');
      const msg = err instanceof Error ? err.message : 'Không thể kết nối Gemini 4 Live.';
      setLiveDetail(msg);
      onNotify(msg);
    }
  };

  const stopScreenShare = useCallback(() => {
    if (screenStreamRef.current) {
      for (const track of screenStreamRef.current.getTracks()) track.stop();
      screenStreamRef.current = null;
    }
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
    }
    setScreenActive(false);
  }, []);

  const startScreenShareDirect = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      onNotify('Trình duyệt không hỗ trợ chia sẻ màn hình (getDisplayMedia).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 2, max: 5 } },
        audio: false,
      });
      screenStreamRef.current = stream;
      setScreenActive(true);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        stopScreenShare();
      });
      window.setTimeout(() => {
        if (screenVideoRef.current) {
          screenVideoRef.current.srcObject = stream;
          void screenVideoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      onNotify('Đã hủy chọn cửa sổ chia sẻ màn hình.');
    }
  }, [onNotify, stopScreenShare]);

  const handleToggleScreenShare = async () => {
    if (screenActive) {
      stopScreenShare();
      return;
    }
    if (mode !== 'practice_vision') {
      if (quota && !quota.practiceVisionEnabled) {
        onNotify('Chế độ Practice Vision đang tắt trên cấu hình máy chủ.');
        return;
      }
      setPendingScreenShareAfterConfirm(true);
      practiceDialogRef.current?.showModal();
      return;
    }
    await startScreenShareDirect();
  };

  const handleStageCurrentFrame = () => {
    if (!screenVideoRef.current) {
      onNotify('Hãy bật "Chia sẻ màn hình" trước khi gom ảnh bàn địch.');
      return;
    }
    const b64 = captureVideoFrameJpeg(screenVideoRef.current, 768, 0.72);
    if (!b64) {
      onNotify('Chưa đọc được khung hình từ cửa sổ chia sẻ.');
      return;
    }
    setStagedSnapshots((prev) => {
      if (prev.length >= 3) {
        onNotify('Tối đa 3 ảnh trong hàng đợi (bấm × để bỏ bớt).');
        return prev;
      }
      return [
        ...prev,
        {
          id: crypto.randomUUID(),
          base64: b64,
          dataUrl: `data:image/jpeg;base64,${b64}`,
          label: `Ảnh #${prev.length + 1} (${stage})`,
        },
      ];
    });
  };

  const handleUploadPracticeImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (stagedSnapshots.length >= 3) {
      onNotify('Tối đa 3 ảnh cho mỗi lần phân tích Vision.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
      if (!base64) return;
      if (mode !== 'practice_vision') setMode('practice_vision');
      setStagedSnapshots((prev) => [
        ...prev.slice(0, 2),
        {
          id: crypto.randomUUID(),
          base64,
          dataUrl,
          label: file.name.slice(0, 18),
        },
      ]);
    };
    reader.readAsDataURL(file);
  };

  const handleRunVisionSnapshot = async (focus: PracticeSnapshotFocus) => {
    let imagesToSend = stagedSnapshots.map((s) => s.base64);
    if (imagesToSend.length === 0 && screenActive && screenVideoRef.current) {
      const fresh = captureVideoFrameJpeg(screenVideoRef.current, 768, 0.72);
      if (fresh) imagesToSend = [fresh];
    }

    if (imagesToSend.length === 0) {
      onNotify('Hãy bấm "Chia sẻ màn hình" hoặc "Tải ảnh" bàn cờ trước khi nhờ AI soi!');
      return;
    }

    if (liveManagerRef.current?.connected) {
      for (const b64 of imagesToSend) {
        liveManagerRef.current.sendJpegFrame(b64);
      }
      const focusInstruction =
        focus === 'scout_contested'
          ? 'Soi các bàn đối thủ trong ảnh: địch đang chơi bài gì, có tranh bài mình không và nên xoay bài nào giữ đồ?'
          : focus === 'counter_position'
            ? 'Soi vị trí xếp quân địch trong ảnh và chỉ mình nên đặt Carry góc nào, xếp Counter thế nào?'
            : 'Phân tích nhanh kinh tế, máu và món đồ nên Slam từ bàn của mình.';
      liveManagerRef.current.sendTextTurn(
        `Vòng ${stage}. ${focusInstruction}${snapNote.trim() ? ` Ghi chú: ${snapNote.trim()}` : ''}`
      );
      onNotify(`Đã gửi ${imagesToSend.length} ảnh vào Gemini 4 Live!`);
      return;
    }

    setSnapLoadingFocus(focus);
    try {
      const contestedNames = comps
        .filter((c) => contestedCompIds.includes(c.id))
        .map((c) => c.nameVi);

      const res = await analyzePracticeScreenSnapshot(plan, {
        images: imagesToSend,
        mimeType: 'image/jpeg',
        focus,
        stage,
        note: snapNote.trim() || undefined,
        activeCompId: activeComp?.id,
        selectedComponents,
        contestedCompNames: contestedNames,
        sessionApiKey: sessionApiKey.trim() || undefined,
      });
      onQuotaUpdate(res.quota);
      setSnapAnalysis({
        markdown: res.analysisMarkdown,
        meta: `${res.providerUsed} · ${res.modelUsed}`,
        focus: res.focus,
        framesAnalyzed: res.framesAnalyzed,
        recommendedPreset: res.recommendedPreset,
        recommendedCompId: res.recommendedCompId,
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể phân tích khung hình.');
    } finally {
      setSnapLoadingFocus(null);
    }
  };

  const handleSwitchMode = (target: LiveCoachMode) => {
    if (target === mode) return;
    if (target === 'ranked_reference') {
      stopScreenShare();
      liveManagerRef.current?.disconnect();
      setLiveStatus('idle');
      setMode('ranked_reference');
      onNotify('Đã chuyển về Ranked Safe HUD (100% chuẩn Riot Policy).');
      return;
    }
    if (quota && !quota.practiceVisionEnabled) {
      onNotify('Chế độ Practice Vision đang tắt trên máy chủ.');
      return;
    }
    setPendingScreenShareAfterConfirm(false);
    practiceDialogRef.current?.showModal();
  };

  const handleConfirmPracticeMode = () => {
    const shouldStartScreen = pendingScreenShareAfterConfirm;
    setPendingScreenShareAfterConfirm(false);
    practiceDialogRef.current?.close();
    setMode('practice_vision');
    setRightTab('ai');
    onNotify('Đã bật Chế độ Luyện tập AI Live (tắt quảng cáo trong phiên luyện tập).');
    if (shouldStartScreen) {
      void startScreenShareDirect();
    }
  };

  const handleResetMatch = () => {
    onSelectCompId('');
    onStageChange('2-1');
    handleLevelChange(4);
    handleGoldChange(10);
    setHp(100);
    setCounterPreset('default');
    setContestedCompIds([]);
    onSelectedComponentsChange([]);
    onCheckedUnitNamesChange([]);
    setOwnedUnitFilter([]);
    setStagedSnapshots([]);
    setLogs([]);
    setSnapAnalysis(null);
    onNotify('Đã đặt lại bàn trống cho ván đấu mới (Vòng 2-1).');
  };

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickInput.trim()) return;
    const q = quickInput;
    setQuickInput('');
    void runQuickAsk(q);
  };

  const handleQuickKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    }
  };

  const recommendedPivotComp = snapAnalysis?.recommendedCompId
    ? comps.find((c) => c.id === snapAnalysis.recommendedCompId) ?? null
    : null;
  const recommendedPresetObj = snapAnalysis?.recommendedPreset
    ? COUNTER_PRESET_OPTIONS.find((p) => p.id === snapAnalysis.recommendedPreset) ?? null
    : null;

  return (
    <div className="page-container cockpit-page">
      {/* Compact 2-Line Realtime Match Bar + Single Hero Action Callout */}
      <RealtimeMatchBar
        stage={stage}
        level={level}
        gold={gold}
        hp={hp}
        onStageChange={onStageChange}
        onLevelChange={handleLevelChange}
        onGoldChange={handleGoldChange}
        onHpChange={setHp}
        heroAction={heroAction}
        rightControls={
          <>
            <button
              type="button"
              className={`mode-pill-compact ${
                mode === 'practice_vision' ? 'active-practice' : 'active-safe'
              }`}
              onClick={() =>
                handleSwitchMode(
                  mode === 'ranked_reference' ? 'practice_vision' : 'ranked_reference'
                )
              }
              title={
                mode === 'ranked_reference'
                  ? 'Đang ở Ranked Safe HUD (Chuẩn Riot) — bấm để chuyển sang Luyện tập AI'
                  : 'Đang ở Practice AI Live — bấm để quay về Ranked Safe HUD'
              }
            >
              {mode === 'ranked_reference' ? (
                <>
                  <ShieldCheck size={13} aria-hidden="true" />
                  <span>Ranked Safe</span>
                </>
              ) : (
                <>
                  <Radio size={13} aria-hidden="true" />
                  <span>Luyện tập AI</span>
                </>
              )}
            </button>

            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void handleOpenOrSyncPip()}
              disabled={!activeComp}
              title="Mở cửa sổ nổi luôn hiện đè lên game (0 quảng cáo)"
            >
              <PictureInPicture2 size={14} aria-hidden="true" />
              <span>{pipOpen ? 'PiP ✓' : 'PiP HUD'}</span>
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleResetMatch}
              title="Đặt lại toàn bộ cho ván đấu mới (Vòng 2-1)"
              aria-label="Ván mới"
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>Ván mới</span>
            </button>
          </>
        }
      />

      {/* Focused 1-Viewport 2-Column Cockpit (Zero Vertical Clutter!) */}
      <div className="cockpit-grid">
        {/* LEFT DOCK (39%): Tabbed Input & Decision Tools */}
        <section className="panel-card cockpit-panel" aria-label="Công cụ chốt bài, né tranh và tỉ lệ Roll">
          <div className="cockpit-tablist" role="tablist" aria-label="Công cụ hỗ trợ trong trận">
            <button
              type="button"
              role="tab"
              id="live-left-tab-items"
              className="cockpit-tab"
              aria-selected={leftTab === 'items'}
              onClick={() => setLeftTab('items')}
            >
              <Hammer size={13} aria-hidden="true" />
              <span>Đồ &amp; Chốt</span>
              {selectedComponents.length > 0 && (
                <span className="cockpit-badge mono">{selectedComponents.length}</span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              id="live-left-tab-scout"
              className="cockpit-tab"
              aria-selected={leftTab === 'scout'}
              onClick={() => setLeftTab('scout')}
            >
              <Eye size={13} aria-hidden="true" />
              <span>Né tranh</span>
              {contestedCompIds.length > 0 && (
                <span className="cockpit-badge danger mono">{contestedCompIds.length}</span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              id="live-left-tab-roll"
              className="cockpit-tab"
              aria-selected={leftTab === 'roll'}
              onClick={() => setLeftTab('roll')}
            >
              <Dices size={13} aria-hidden="true" />
              <span>Tỉ lệ Roll</span>
              <span className="cockpit-badge mono">{rollOdds.probAtLeast1}%</span>
            </button>
          </div>

          {/* LEFT TAB 1: Items + Slam + Top 3 Instant Pivots */}
          <div
            role="tabpanel"
            aria-labelledby="live-left-tab-items"
            hidden={leftTab !== 'items'}
            className="cockpit-panel-body"
          >
            <div className="cockpit-sec-head">
              <span className="meta-subhead">Mảnh đồ rời (bấm 1× / 2×)</span>
              {(selectedComponents.length > 0 || ownedUnitFilter.length > 0) && (
                <button
                  type="button"
                  className="table-link-btn panel-meta"
                  onClick={() => {
                    onSelectedComponentsChange([]);
                    setOwnedUnitFilter([]);
                  }}
                >
                  Xóa mảnh
                </button>
              )}
            </div>

            <div className="compact-comp-grid">
              {BASE_COMPONENTS.map((compName) => {
                const count = selectedComponents.filter((x) => x === compName).length;
                return (
                  <button
                    key={compName}
                    type="button"
                    className={`compact-comp-btn ${count > 0 ? 'selected' : ''}`}
                    onClick={() => toggleComponent(compName)}
                    title={`${compName} (bấm để thêm, bấm 3 lần để bỏ)`}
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

            {craftableSlams.length > 0 && (
              <div className="compact-slam-strip">
                <span className="compact-slam-lbl">Slam ngay:</span>
                <div className="early-slam-list">
                  {craftableSlams.slice(0, 4).map((sl) => (
                    <span key={sl.apiName} className="slam-pill">
                      <ItemIcon catalog={catalog} nameOrId={sl.nameVi} size="xs" />
                      <strong>{sl.nameVi}</strong>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="cockpit-sec-head" style={{ marginTop: '2px' }}>
              <span className="meta-subhead">
                {contestedCompIds.length > 0
                  ? 'Top 3 bài Rảnh bài giữ nguyên đồ'
                  : 'Top 3 bài hợp đồ nhất (bấm để ghim)'}
              </span>
            </div>

            <div className="compact-pivot-list">
              {topPivots.map((cand) => {
                const isPinned = activeComp?.id === cand.comp.id;
                return (
                  <article
                    key={cand.comp.id}
                    className={`compact-pivot-card ${isPinned ? 'pinned' : ''} ${
                      cand.isContested ? 'contested-card' : ''
                    }`}
                    onClick={() => onSelectCompId(cand.comp.id)}
                  >
                    <div className="compact-pivot-top">
                      <div className="toolbar-group" style={{ gap: '6px', minWidth: 0 }}>
                        <span className={`tier-badge tier-${cand.comp.tier.toLowerCase()}`}>
                          {cand.comp.tier}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div className="pivot-comp-name">
                            <span>{cand.comp.nameVi}</span>
                            {!cand.isContested && contestedCompIds.length > 0 && (
                              <span className="uncontested-badge">Rảnh</span>
                            )}
                            {cand.isContested && <span className="contested-badge">Tranh</span>}
                          </div>
                          <div className="panel-meta mono">
                            Khớp {cand.matchScore}% · Avg {cand.comp.avgPlace.toFixed(2)} ·{' '}
                            {cand.comp.playstyle}
                          </div>
                        </div>
                      </div>

                      <div
                        className="toolbar-group"
                        style={{ gap: '4px', flexShrink: 0 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className={`btn btn-ghost btn-sm ${cand.isContested ? 'text-danger' : ''}`}
                          onClick={() => toggleContestedComp(cand.comp.id)}
                          title={cand.isContested ? 'Bỏ đánh dấu bị tranh' : 'Đánh dấu nhà khác đang tranh'}
                          aria-label={`Đánh dấu tranh bài ${cand.comp.nameVi}`}
                        >
                          <Swords size={12} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${isPinned ? 'btn-primary' : ''}`}
                          onClick={() => onSelectCompId(cand.comp.id)}
                        >
                          {isPinned ? <Check size={12} aria-hidden="true" /> : null}
                          <span>{isPinned ? 'Đang ghim' : 'Ghim'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="avatar-strip">
                      {cand.comp.units.slice(0, 6).map((u, i) => (
                        <ChampionAvatar
                          key={`${u.apiName}-${i}`}
                          catalog={catalog}
                          name={u.name}
                          apiName={u.apiName}
                          cost={u.cost}
                          size="xs"
                          onSelect={onSelectChampion}
                        />
                      ))}
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Collapsible optional Shop Unit filter (noise hidden until needed!) */}
            <details className="cockpit-disclosure">
              <summary>
                <span>
                  Lọc thêm theo tướng ra Shop
                  {ownedUnitFilter.length > 0 ? ` (${ownedUnitFilter.length} đã chọn)` : ''}
                </span>
              </summary>
              <div className="cockpit-disclosure-body">
                <input
                  className="field-input builder-item-search"
                  value={unitQuickQuery}
                  onChange={(e) => setUnitQuickQuery(e.target.value)}
                  placeholder="Tìm nhanh tên tướng (Jhin, Ashe, Ahri)..."
                  aria-label="Lọc nhanh tướng vừa ra ở cửa hàng"
                />
                <div className="live-unit-chips">
                  {quickUnitPool.map((u) => {
                    const active = ownedUnitFilter.includes(u.name);
                    return (
                      <button
                        key={u.name}
                        type="button"
                        className={`live-unit-chip ${active ? 'active' : ''}`}
                        onClick={() => toggleOwnedUnitFilter(u.name)}
                      >
                        <ChampionAvatar
                          catalog={catalog}
                          name={u.name}
                          apiName={u.apiName}
                          cost={u.cost}
                          size="xs"
                        />
                        <span>{u.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </details>
          </div>

          {/* LEFT TAB 2: Focused Lobby Scout (Contested -> Uncontested Same-Item Pivot) */}
          <div
            role="tabpanel"
            aria-labelledby="live-left-tab-scout"
            hidden={leftTab !== 'scout'}
            className="cockpit-panel-body"
          >
            <div className="cockpit-sec-head">
              <span className="meta-subhead">
                Bấm tích bài đối thủ đang chơi ({contestedCompIds.length} bị tranh)
              </span>
              {contestedCompIds.length > 0 && (
                <button
                  type="button"
                  className="table-link-btn panel-meta"
                  onClick={() => setContestedCompIds([])}
                >
                  Xóa hết
                </button>
              )}
            </div>

            <div className="contested-chips-row">
              {comps.slice(0, 8).map((c) => {
                const contested = contestedCompIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`contested-chip ${contested ? 'is-contested' : ''}`}
                    onClick={() => toggleContestedComp(c.id)}
                  >
                    <span>{c.nameVi}</span>
                    <span className="contested-tag">{contested ? 'Bị tranh ×' : '+ Tranh'}</span>
                  </button>
                );
              })}
            </div>

            <div className="meta-subhead" style={{ marginTop: '4px' }}>
              Đề xuất xoay bài Rảnh bài giữ nguyên đồ
            </div>
            <div className="compact-pivot-list">
              {uncontestedPivots.slice(0, 3).map((cand) => {
                const isPinned = activeComp?.id === cand.comp.id;
                return (
                  <article key={cand.comp.id} className={`compact-pivot-card ${isPinned ? 'pinned' : ''}`}>
                    <div className="compact-pivot-top">
                      <div className="toolbar-group" style={{ gap: '6px' }}>
                        <span className={`tier-badge tier-${cand.comp.tier.toLowerCase()}`}>
                          {cand.comp.tier}
                        </span>
                        <div>
                          <div className="pivot-comp-name">
                            {cand.comp.nameVi} <span className="uncontested-badge">Rảnh bài</span>
                          </div>
                          <div className="panel-meta mono">
                            Khớp {cand.matchScore}% · Avg {cand.comp.avgPlace.toFixed(2)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-sm ${isPinned ? 'btn-primary' : ''}`}
                        onClick={() => onSelectCompId(cand.comp.id)}
                      >
                        {isPinned ? 'Đang đánh' : 'Xoay sang'}
                      </button>
                    </div>
                    <div className="pivot-reason">{cand.reason}</div>
                  </article>
                );
              })}
            </div>
          </div>

          {/* LEFT TAB 3: Clean Roll Odds Calculator (auto-synced with Level & Gold!) */}
          <div
            role="tabpanel"
            aria-labelledby="live-left-tab-roll"
            hidden={leftTab !== 'roll'}
            className="cockpit-panel-body"
          >
            <div className="cockpit-sec-head">
              <span className="meta-subhead">Xác suất Roll bể tướng Set 19</span>
              <span className="panel-meta mono">
                Ô {rollCost}G tại Lv{rollLevel}: {rollOdds.shopTierPct}%
              </span>
            </div>

            <div className="roll-controls-grid">
              <div>
                <div className="field-label">Cấp độ</div>
                <div className="cost-filter-group">
                  {[5, 6, 7, 8, 9].map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      className={`cost-filter-btn ${rollLevel === lv ? 'active' : ''}`}
                      onClick={() => setRollLevel(lv)}
                    >
                      Lv{lv}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="field-label">Giá tướng</div>
                <div className="cost-filter-group">
                  {[1, 2, 3, 4, 5].map((cost) => (
                    <button
                      key={cost}
                      type="button"
                      className={`cost-filter-btn ${rollCost === cost ? 'active' : ''}`}
                      onClick={() => setRollCost(cost)}
                    >
                      {cost}G
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="field-label">Vàng xả Roll</div>
                <div className="cost-filter-group">
                  {[10, 20, 30, 40, 50].map((g) => (
                    <button
                      key={g}
                      type="button"
                      className={`cost-filter-btn ${rollGold === g ? 'active' : ''}`}
                      onClick={() => setRollGold(g)}
                    >
                      {g}G
                    </button>
                  ))}
                </div>
              </div>

              <div className="roll-pool-inputs">
                <label className="telemetry-field">
                  <span>Đã cầm</span>
                  <input
                    type="number"
                    min={0}
                    max={8}
                    className="field-input roll-num-input mono"
                    value={rollOwned}
                    onChange={(e) => setRollOwned(Math.max(0, Math.min(8, Number(e.target.value) || 0)))}
                  />
                </label>
                <label className="telemetry-field">
                  <span>Nhà khác</span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    className="field-input roll-num-input mono"
                    value={rollContested}
                    onChange={(e) =>
                      setRollContested(Math.max(0, Math.min(20, Number(e.target.value) || 0)))
                    }
                  />
                </label>
              </div>
            </div>

            <div className="roll-results-box">
              <div className="roll-stat-row">
                <div className="roll-stat-card">
                  <span className="roll-stat-lbl">≥1 bản ({rollOdds.rollsCount} lượt)</span>
                  <strong className="roll-stat-big mono">{rollOdds.probAtLeast1}%</strong>
                </div>
                <div className="roll-stat-card">
                  <span className="roll-stat-lbl">≥2 bản</span>
                  <strong className="roll-stat-mid mono">{rollOdds.probAtLeast2}%</strong>
                </div>
                <div className="roll-stat-card">
                  <span className="roll-stat-lbl">≥3 bản</span>
                  <strong className="roll-stat-mid mono">{rollOdds.probAtLeast3}%</strong>
                </div>
                <div className="roll-stat-card">
                  <span className="roll-stat-lbl">TB / 1 bản</span>
                  <strong className="roll-stat-mid mono">
                    {rollOdds.expectedGoldPerCopy !== null ? `${rollOdds.expectedGoldPerCopy}G` : '—'}
                  </strong>
                </div>
              </div>
              <div className="pillar-bar-track" style={{ marginTop: '8px' }}>
                <div
                  className={`pillar-bar-fill ${
                    rollOdds.probAtLeast1 >= 75
                      ? 'verdict-strong'
                      : rollOdds.probAtLeast1 < 45
                        ? 'verdict-weak'
                        : ''
                  }`}
                  style={{ width: `${Math.min(100, rollOdds.probAtLeast1)}%` }}
                />
              </div>
              <div className="roll-verdict">
                <span>{rollOdds.verdict}</span>
                <span className="mono panel-meta">Còn {rollOdds.copiesRemainingInPool} bản</span>
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT WORKSPACE (61%): Clean Pinned Board & Counter OR Unified AI Snapshot/Voice */}
        <section className="panel-card cockpit-panel" aria-label="Bàn cờ thực chiến và trợ lý AI">
          {/* Sleek Pinned Comp + Sub-tab Header on ONE compact line */}
          <div className="cockpit-right-header">
            {activeComp ? (
              <div className="toolbar-group" style={{ gap: '8px', minWidth: 0 }}>
                <span className={`tier-badge tier-${activeComp.tier.toLowerCase()}`}>
                  {activeComp.tier}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="cockpit-comp-title">{activeComp.nameVi}</div>
                  <div className="panel-meta mono">
                    {activeComp.playstyle} · Avg {activeComp.avgPlace.toFixed(2)} · Top4{' '}
                    {activeComp.top4Rate}%
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ minWidth: 0 }}>
                <div className="cockpit-comp-title">Chưa ghim đội hình</div>
                <div className="panel-meta">
                  Bấm chọn mảnh đồ hoặc bấm &quot;Ghim&quot; một bài ở cột trái
                </div>
              </div>
            )}

            <div className="cockpit-right-controls">
              <div className="cockpit-tablist inline" role="tablist" aria-label="Chế độ xem bàn cờ hoặc AI">
                <button
                  type="button"
                  role="tab"
                  id="live-right-tab-board"
                  className="cockpit-tab"
                  aria-selected={rightTab === 'board'}
                  onClick={() => setRightTab('board')}
                >
                  <Crosshair size={13} aria-hidden="true" />
                  <span>Bàn cờ &amp; Đồ</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  id="live-right-tab-ai"
                  className="cockpit-tab"
                  aria-selected={rightTab === 'ai'}
                  onClick={() => setRightTab('ai')}
                >
                  <Sparkles size={13} aria-hidden="true" />
                  <span>AI Soi Ảnh &amp; Voice</span>
                  {(screenActive || liveStatus === 'connected') && (
                    <span className="live-dot-pulse" aria-label="Đang kết nối trực tiếp" />
                  )}
                </button>
              </div>

              {activeComp && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onOpenCompInBuilder(activeComp)}
                  title="Mở bài này trong Team Builder"
                  aria-label="Mở trong Team Builder"
                >
                  <LayoutGrid size={14} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* RIGHT TAB 1: Zero-Scroll Tactical Board + Checklist + BiS + Counter */}
          <div
            role="tabpanel"
            aria-labelledby="live-right-tab-board"
            hidden={rightTab !== 'board'}
            className="cockpit-panel-body"
          >
            {!activeComp ? (
              <div className="cockpit-empty-state">
                <Crosshair size={28} style={{ color: 'var(--accent)', opacity: 0.7 }} aria-hidden="true" />
                <strong>Bàn hướng dẫn đang trống</strong>
                <p className="panel-meta" style={{ maxWidth: '420px', margin: 0, lineHeight: 1.55 }}>
                  Bấm các <strong>mảnh đồ bạn vừa nhặt</strong> ở cột bên trái để lọc bài phù hợp, sau đó bấm{' '}
                  <strong>&quot;Ghim&quot;</strong> một bài để hiện Checklist mua tướng, Đồ BiS và Bàn cờ xếp Counter 4×7.
                </p>
              </div>
            ) : (
              <>
                {/* 1-Line Compact Unit Checklist */}
                <div>
                  <div className="cockpit-sec-head" style={{ marginBottom: '5px' }}>
                    <span className="meta-subhead">
                      Checklist mua tướng ({checkedUnitNames.length}/{activeComp.units.length})
                    </span>
                    <div className="toolbar-group" style={{ gap: '8px' }}>
                      {checkedUnitNames.length > 0 && (
                        <button
                          type="button"
                          className="table-link-btn panel-meta"
                          onClick={() => onCheckedUnitNamesChange([])}
                        >
                          Bỏ tích
                        </button>
                      )}
                      <button
                        type="button"
                        className={`table-link-btn panel-meta ${
                          isActiveCompContested ? 'text-danger' : ''
                        }`}
                        onClick={() => toggleContestedComp(activeComp.id)}
                      >
                        {isActiveCompContested ? '✓ Đang bị tranh' : '+ Báo bị tranh'}
                      </button>
                    </div>
                  </div>

                  <div className="live-checklist-grid compact">
                    {activeComp.units.map((u, idx) => {
                      const checked = checkedUnitNames.includes(u.name);
                      const unlockRule = getSet19UnlockRule(u.name);
                      return (
                        <button
                          key={`${u.apiName}-${idx}`}
                          type="button"
                          className={`live-check-tile ${checked ? 'checked' : ''}`}
                          onClick={() => toggleCheckedUnit(u.name)}
                          title={
                            unlockRule
                              ? `${u.name} (🔒 Mở khóa: ${unlockRule.conditionVi}) — bấm đánh dấu đã mua`
                              : `Đánh dấu đã mua ${u.name}`
                          }
                        >
                          <ChampionAvatar
                            catalog={catalog}
                            name={u.name}
                            apiName={u.apiName}
                            cost={u.cost}
                            starPriority={u.starPriority}
                            size="xs"
                            showName
                          />
                          {unlockRule && !checked && (
                            <span
                              className="unlock-corner-badge"
                              aria-label={`Tướng mở khóa: ${unlockRule.shortTag}`}
                              title={`🔒 ${unlockRule.conditionVi}`}
                            >
                              <Lock size={9} aria-hidden="true" />
                            </span>
                          )}
                          {checked && (
                            <span className="live-check-mark" aria-label="Đã mua">
                              <Check size={10} aria-hidden="true" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {(() => {
                    const compLocks = activeComp.units
                      .map((u) => ({ unit: u, rule: getSet19UnlockRule(u.name) }))
                      .filter((x): x is { unit: typeof activeComp.units[number]; rule: NonNullable<ReturnType<typeof getSet19UnlockRule>> } =>
                        Boolean(x.rule)
                      );
                    if (compLocks.length === 0) return null;
                    return (
                      <details className="cockpit-disclosure" style={{ marginTop: '6px' }}>
                        <summary>
                          <Lock size={11} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                          <span>
                            Điều kiện mở khóa Mùa 19 của bài này ({compLocks.length} tướng bị khóa đầu trận)
                          </span>
                        </summary>
                        <div className="cockpit-disclosure-body" style={{ gap: '4px' }}>
                          {compLocks.map(({ unit, rule }) => (
                            <div key={rule.key} className="unlock-mini-line">
                              <strong>
                                {unit.name} ({rule.cost}G):
                              </strong>{' '}
                              <span>{rule.conditionVi}</span>
                            </div>
                          ))}
                        </div>
                      </details>
                    );
                  })()}
                </div>

                {/* Compact 2-Column BiS Strip (Green highlight for craftable items!) */}
                <div className="live-bis-strip">
                  {activeComp.bisBuilds.slice(0, 2).map((b, idx) => (
                    <div key={`${b.unitName}-${idx}`} className="live-bis-card compact">
                      <ChampionAvatar
                        catalog={catalog}
                        name={b.unitName}
                        size="xs"
                        onSelect={onSelectChampion}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="bis-unit">
                          <strong>{b.unitName}</strong>
                          <span className="mono panel-meta">Avg {b.avg.toFixed(2)}</span>
                        </div>
                        <div className="bis-icon-strip">
                          {b.items.map((it, i) => {
                            const ready = craftableNameSet.has(it.toLowerCase());
                            return (
                              <span
                                key={`${it}-${i}`}
                                className={`bis-item-pair ${ready ? 'bis-ready-tag' : ''}`}
                              >
                                <ItemIcon catalog={catalog} nameOrId={it} size="xs" />
                                <span>
                                  {it}
                                  {ready ? ' ✓' : ''}
                                </span>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Single-Row Counter Preset Pills right above the 4x7 Hex Board */}
                <div className="counter-inline-bar">
                  <span className="meta-subhead" style={{ whiteSpace: 'nowrap' }}>
                    Xếp Counter:
                  </span>
                  <div className="counter-preset-pills" role="group" aria-label="Chọn thế xếp Counter 4x7">
                    {COUNTER_PRESET_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`stage-chip-btn ${counterPreset === opt.id ? 'active' : ''}`}
                        onClick={() => setCounterPreset(opt.id)}
                        title={opt.tip}
                      >
                        {opt.shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Crisp 4x7 Positioning Board */}
                <div className="hex-board compact-hex" role="grid" aria-label="Bàn cờ 4x7 thực chiến">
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
              </>
            )}
          </div>

          {/* RIGHT TAB 2: Unified Clean AI Vision Snapshot + Voice Assistant */}
          <div
            role="tabpanel"
            aria-labelledby="live-right-tab-ai"
            hidden={rightTab !== 'ai'}
            className="cockpit-panel-body"
          >
            {/* Screen Share & Multi-Snapshot Vision (1-click auto-prompts Practice confirmation) */}
            <div className="practice-vision-box">
              <div className="practice-vision-head">
                <span className="toolbar-group" style={{ gap: '6px' }}>
                  <Camera size={14} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                  <strong>AI Soi Màn Hình (1–3 ảnh bàn địch / Counter)</strong>
                </span>
                <div className="toolbar-group">
                  <button
                    type="button"
                    className={`btn btn-sm ${screenActive ? 'btn-primary' : ''}`}
                    onClick={() => void handleToggleScreenShare()}
                  >
                    {screenActive ? (
                      <>
                        <MonitorOff size={13} aria-hidden="true" />
                        <span>Dừng chia sẻ</span>
                      </>
                    ) : (
                      <>
                        <Monitor size={13} aria-hidden="true" />
                        <span>Chia sẻ màn hình</span>
                      </>
                    )}
                  </button>

                  {screenActive && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={handleStageCurrentFrame}
                      disabled={stagedSnapshots.length >= 3}
                    >
                      <Plus size={13} aria-hidden="true" />
                      <span>Gom ảnh ({stagedSnapshots.length}/3)</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => uploadInputRef.current?.click()}
                    disabled={stagedSnapshots.length >= 3}
                  >
                    <ImagePlus size={13} aria-hidden="true" />
                    <span>Tải ảnh</span>
                  </button>
                  <input
                    ref={uploadInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={handleUploadPracticeImage}
                  />
                </div>
              </div>

              {screenActive && (
                <div className="practice-preview-row">
                  <video
                    ref={screenVideoRef}
                    muted
                    playsInline
                    className="practice-video-preview"
                  />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <input
                      id="snap-note-input"
                      className="field-input"
                      value={snapNote}
                      onChange={(e) => setSnapNote(e.target.value)}
                      placeholder="Ghi chú ngắn cho AI (VD: Nhà top 1 cần xếp né AoE)..."
                      aria-label="Ghi chú ngắn cho AI"
                    />
                    <span className="panel-meta">
                      Bấm 1 trong 3 nút bên dưới để chụp tức thì, hoặc bấm <strong>Gom ảnh</strong> nhiều bàn địch.
                    </span>
                  </div>
                </div>
              )}

              {stagedSnapshots.length > 0 && (
                <div className="staged-snaps-row">
                  {stagedSnapshots.map((s) => (
                    <div key={s.id} className="staged-snap-thumb">
                      <img src={s.dataUrl} alt={s.label} />
                      <span>{s.label}</span>
                      <button
                        type="button"
                        className="staged-snap-del"
                        onClick={() =>
                          setStagedSnapshots((prev) => prev.filter((x) => x.id !== s.id))
                        }
                        aria-label={`Xóa ${s.label}`}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="snapshot-action-row">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void handleRunVisionSnapshot('my_board')}
                  disabled={Boolean(snapLoadingFocus) || (!screenActive && stagedSnapshots.length === 0)}
                >
                  {snapLoadingFocus === 'my_board' ? (
                    <Loader2 size={13} className="spin" aria-hidden="true" />
                  ) : (
                    <Camera size={13} aria-hidden="true" />
                  )}
                  <span>Soi bàn mình</span>
                </button>

                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleRunVisionSnapshot('scout_contested')}
                  disabled={Boolean(snapLoadingFocus) || (!screenActive && stagedSnapshots.length === 0)}
                >
                  {snapLoadingFocus === 'scout_contested' ? (
                    <Loader2 size={13} className="spin" aria-hidden="true" />
                  ) : (
                    <Eye size={13} aria-hidden="true" />
                  )}
                  <span>Soi địch &amp; Xoay bài</span>
                </button>

                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleRunVisionSnapshot('counter_position')}
                  disabled={Boolean(snapLoadingFocus) || (!screenActive && stagedSnapshots.length === 0)}
                >
                  {snapLoadingFocus === 'counter_position' ? (
                    <Loader2 size={13} className="spin" aria-hidden="true" />
                  ) : (
                    <Crosshair size={13} aria-hidden="true" />
                  )}
                  <span>Counter 4×7</span>
                </button>
              </div>

              {snapAnalysis && (
                <div className="builder-ai-card">
                  <div className="builder-ai-head">
                    <strong>
                      {snapAnalysis.focus === 'scout_contested'
                        ? `Soi Bài Địch (${snapAnalysis.framesAnalyzed} ảnh)`
                        : snapAnalysis.focus === 'counter_position'
                          ? `Xếp Counter 4×7 (${snapAnalysis.framesAnalyzed} ảnh)`
                          : `Phân Tích Bàn (${snapAnalysis.framesAnalyzed} ảnh)`}
                    </strong>
                    <span className="panel-meta mono">{snapAnalysis.meta}</span>
                  </div>
                  <SafeMarkdown text={snapAnalysis.markdown} />

                  {(recommendedPresetObj || recommendedPivotComp) && (
                    <div className="toolbar-group" style={{ marginTop: '6px' }}>
                      {recommendedPresetObj && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setCounterPreset(recommendedPresetObj.id);
                            setRightTab('board');
                            onNotify(`Đã áp dụng thế xếp "${recommendedPresetObj.label}" lên bàn 4×7!`);
                          }}
                        >
                          <Crosshair size={13} aria-hidden="true" />
                          <span>Áp dụng: {recommendedPresetObj.label}</span>
                        </button>
                      )}
                      {recommendedPivotComp && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            onSelectCompId(recommendedPivotComp.id);
                            setRightTab('board');
                            onNotify(`Đã xoay sang "${recommendedPivotComp.nameVi}"!`);
                          }}
                        >
                          <span>Xoay sang: {recommendedPivotComp.nameVi}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Voice Push-to-Talk + Instant Quick Ask */}
            <div className="cockpit-voice-box">
              <div className="cockpit-sec-head">
                <span className="meta-subhead">Hỏi nhanh &amp; Giọng nói rảnh tay</span>
                <div className="toolbar-group" style={{ gap: '6px' }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setTtsMuted((m) => !m)}
                    title={ttsMuted ? 'Bật đọc tiếng Việt' : 'Tắt đọc tiếng Việt'}
                  >
                    {ttsMuted ? <VolumeX size={13} aria-hidden="true" /> : <Volume2 size={13} aria-hidden="true" />}
                    <span>{ttsMuted ? 'Tắt tiếng' : 'Đọc tai nghe'}</span>
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${liveStatus === 'connected' ? 'btn-primary' : ''}`}
                    onClick={() => void handleConnectGeminiLive()}
                    disabled={liveStatus === 'connecting'}
                  >
                    {liveStatus === 'connecting' ? (
                      <Loader2 size={13} className="spin" aria-hidden="true" />
                    ) : (
                      <Radio size={13} aria-hidden="true" />
                    )}
                    <span>{liveStatus === 'connected' ? 'Ngắt Live' : 'Gemini 4 Live'}</span>
                  </button>
                </div>
              </div>

              {liveDetail && (
                <div className={`alert-box ${liveStatus === 'error' ? 'danger' : 'info'}`}>
                  {liveDetail}
                </div>
              )}

              <div className="voice-controls-row">
                <button
                  type="button"
                  className={`btn btn-primary btn-sm ${listeningSpeech || pttActive ? 'ptt-recording' : ''}`}
                  onClick={() => void handleOneShotVoice()}
                  disabled={quickLoading}
                >
                  {listeningSpeech || pttActive ? (
                    <MicOff size={14} aria-hidden="true" />
                  ) : (
                    <Mic size={14} aria-hidden="true" />
                  )}
                  <span>
                    {pttActive ? 'Gửi' : listeningSpeech ? 'Đang nghe...' : 'Nói tiếng Việt'}
                  </span>
                </button>

                <form ref={quickFormRef} className="live-quick-form" onSubmit={handleQuickSubmit}>
                  <label htmlFor="live-quick-ask-input" className="sr-only">
                    Hỏi nhanh trong trận
                  </label>
                  <input
                    id="live-quick-ask-input"
                    className="field-input"
                    value={quickInput}
                    onChange={(e) => setQuickInput(e.target.value)}
                    onKeyDown={handleQuickKeyDown}
                    placeholder="Hỏi nhanh (VD: Đồ Jhin?, Lên Lv8 vòng mấy?)..."
                  />
                  <button
                    type="submit"
                    className="btn btn-sm"
                    disabled={quickLoading || !quickInput.trim()}
                  >
                    {quickLoading ? (
                      <Loader2 size={13} className="spin" aria-hidden="true" />
                    ) : (
                      <Send size={13} aria-hidden="true" />
                    )}
                    <span>Hỏi</span>
                  </button>
                </form>
              </div>

              <div className="explorer-prompt-chips">
                {QUICK_REFERENCE_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    className="explorer-chip-btn"
                    disabled={quickLoading}
                    onClick={() => void runQuickAsk(chip)}
                  >
                    <Sparkles size={11} style={{ marginRight: '4px' }} aria-hidden="true" />
                    {chip}
                  </button>
                ))}
              </div>

              {logs.length > 0 && (
                <div className="live-reply-feed">
                  {logs.map((entry) => (
                    <div key={entry.id} className={`live-log-item ${entry.role}`}>
                      <div className="msg-meta">
                        <strong>{entry.role === 'user' ? 'Bạn' : 'Live Coach'}</strong>
                        {entry.meta && <span className="mono">{entry.meta}</span>}
                      </div>
                      {entry.role === 'assistant' ? (
                        <SafeMarkdown text={entry.text} />
                      ) : (
                        <p style={{ margin: 0 }}>{entry.text}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {!quota?.aiConfigured && (
                <details className="cockpit-disclosure">
                  <summary>
                    <KeyRound size={12} aria-hidden="true" />
                    <span>Cài khóa DeepSeek / Gemini tạm thời (tùy chọn)</span>
                  </summary>
                  <div className="cockpit-disclosure-body">
                    <input
                      id="session-gemini-key"
                      type="password"
                      className="field-input builder-item-search"
                      value={sessionApiKey}
                      onChange={(e) => setSessionApiKey(e.target.value)}
                      placeholder="sk-... (DeepSeek Vision) hoặc AIzaSy... (Gemini)"
                      aria-label="Khóa DeepSeek hoặc Gemini tạm thời"
                    />
                  </div>
                </details>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Subtle Web-Only Ad Slot placed cleanly BELOW the main 1-viewport coaching cockpit (0 Ads in PiP & Practice!) */}
      {mode === 'ranked_reference' && (
        <AdBannerSlot plan={plan} slotName="LIVE-HUD-WEB" onUpgradeClick={onGoPricing} />
      )}

      {/* Native <dialog> Compliance Gate for Practice / Normal AI Live Mode */}
      <dialog
        ref={practiceDialogRef}
        className="app-dialog"
        closedby="any"
        aria-labelledby="practice-gate-title"
        onClick={(e) => {
          if (e.target === practiceDialogRef.current) {
            setPendingScreenShareAfterConfirm(false);
            practiceDialogRef.current?.close();
          }
        }}
      >
        <div className="dialog-head">
          <div className="toolbar-group">
            <ShieldAlert size={18} style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <h2 id="practice-gate-title" className="dialog-title">
              Bật Chế độ Luyện tập / Đấu Thường (Practice AI Live)
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setPendingScreenShareAfterConfirm(false);
              practiceDialogRef.current?.close();
            }}
            aria-label="Đóng hộp thoại"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
        <div className="dialog-body">
          <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.55 }}>
            Chế độ <strong>Practice AI Live</strong> mở chia sẻ màn hình web, chụp 1–3 ảnh bàn địch để AI đề xuất xoay bài / xếp Counter 4×7 và đàm thoại <strong>Gemini 4 Live</strong>.
          </p>
          <ul className="stage-advice-list" style={{ margin: 0 }}>
            <li>
              Chỉ dùng cho <strong>Đấu Thường, Đấu Máy hoặc tự luyện Replay/VOD</strong> để tuân thủ chính sách Competitive Integrity của Riot Games.
            </li>
            <li>
              Trong <strong>Xếp Hạng (Ranked)</strong>, dùng <strong>Ranked Safe HUD</strong> (0ms, Lobby Scout thủ công, Counter 4×7).
            </li>
            <li>Toàn bộ quảng cáo web tự động tắt trong phiên luyện tập này.</li>
          </ul>
          <div className="toolbar-group" style={{ justifyContent: 'flex-end', marginTop: '6px' }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setPendingScreenShareAfterConfirm(false);
                practiceDialogRef.current?.close();
              }}
            >
              Ở lại Ranked Safe
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleConfirmPracticeMode}
            >
              Tôi hiểu — Bật Luyện tập AI
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
