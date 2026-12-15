import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  Check,
  Crosshair,
  Dices,
  Eye,
  Hammer,
  ImagePlus,
  LayoutGrid,
  Loader2,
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

const QUICK_REFERENCE_CHIPS = [
  'Đồ chuẩn Carry chính?',
  'Mốc lên cấp vòng này?',
  'Mảnh đồ đang có nên Slam gì?',
  'Nếu bị tranh bài thì xoay sang đâu?',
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
  // Mode & Riot compliance confirmation dialog
  const [mode, setMode] = useState<LiveCoachMode>('ranked_reference');
  const practiceDialogRef = useRef<HTMLDialogElement | null>(null);

  // Match telemetry & Lobby Scout / Counter Positioning state
  const [level, setLevel] = useState<number>(6);
  const [gold, setGold] = useState<number>(40);
  const [hp, setHp] = useState<number>(72);
  const [counterPreset, setCounterPreset] = useState<CounterPositionPreset>('default');
  const [contestedCompIds, setContestedCompIds] = useState<string[]>([]);
  const [ownedUnitFilter, setOwnedUnitFilter] = useState<string[]>([]);
  const [unitQuickQuery, setUnitQuickQuery] = useState('');

  // Roll Odds Calculator state
  const [rollLevel, setRollLevel] = useState<number>(8);
  const [rollCost, setRollCost] = useState<number>(4);
  const [rollGold, setRollGold] = useState<number>(40);
  const [rollOwned, setRollOwned] = useState<number>(1);
  const [rollContested, setRollContested] = useState<number>(2);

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

  const activeComp = useMemo(() => {
    if (activeCompId) {
      const found = comps.find((c) => c.id === activeCompId);
      if (found) return found;
    }
    return comps[0] ?? null;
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
      .slice(0, 14);
  }, [comps, unitQuickQuery]);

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
      onNotify('Trình duyệt này chưa hỗ trợ Web Speech. Hãy gõ câu hỏi nhanh ở ô bên dưới.');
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
      stageTip: stageAdvice.actionBullets[0],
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
    stageAdvice.actionBullets,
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
          ? 'Đã mở & đồng bộ 2 chiều Live PiP HUD (Không quảng cáo).'
          : 'Đã mở cửa sổ nổi Live HUD (Không quảng cáo).'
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
    setLiveDetail('Đang xin Ephemeral Token v1beta từ Cloudflare Worker...');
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
            'Chưa có GEMINI_API_KEY — bạn vẫn dùng được nút Mic Web Speech + D1 ngay lập tức.'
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

  const handleToggleScreenShare = async () => {
    if (screenActive) {
      stopScreenShare();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      onNotify('Trình duyệt này không hỗ trợ chia sẻ màn hình (getDisplayMedia).');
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
        onNotify('Đã đạt tối đa 3 ảnh trong hàng đợi (bấm × để bỏ bớt).');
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
      onNotify(
        'Hãy bấm "Chia sẻ màn hình luyện tập" (hoặc "Tải ảnh chụp bàn cờ") trước khi nhờ AI soi!'
      );
      return;
    }

    // If Gemini 4 Live session is connected, stream frames directly for spoken coaching!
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
      onNotify(`Đã gửi ${imagesToSend.length} ảnh vào Gemini 4 Live — nghe phản hồi trực tiếp!`);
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
      onNotify('Đã quay về chế độ Ranked Safe HUD (100% chuẩn Riot Policy).');
      return;
    }
    if (quota && !quota.practiceVisionEnabled) {
      onNotify('Chế độ Practice Vision đang tắt trên cấu hình máy chủ production.');
      return;
    }
    practiceDialogRef.current?.showModal();
  };

  const handleConfirmPracticeMode = () => {
    practiceDialogRef.current?.close();
    setMode('practice_vision');
    onNotify('Đã bật chế độ Practice / Normal AI Live (tắt quảng cáo trong phiên luyện tập).');
  };

  const handleResetMatch = () => {
    onStageChange('2-1');
    setLevel(4);
    setGold(10);
    setHp(100);
    setCounterPreset('default');
    setContestedCompIds([]);
    onSelectedComponentsChange([]);
    onCheckedUnitNamesChange([]);
    setOwnedUnitFilter([]);
    setStagedSnapshots([]);
    setLogs([]);
    setSnapAnalysis(null);
    onNotify('Đã đặt lại bảng điều khiển cho ván đấu mới (Vòng 2-1).');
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
    <div className="page-container">
      {/* Top Mode & Floating PiP Command Strip */}
      <section className="panel-card live-mode-bar" aria-label="Chế độ In-Game Realtime Coach">
        <div className="live-mode-left">
          <div className="mode-switch-group" role="group" aria-label="Chọn chế độ hỗ trợ trong trận">
            <button
              type="button"
              className={`mode-pill-btn ${mode === 'ranked_reference' ? 'active-safe' : ''}`}
              onClick={() => handleSwitchMode('ranked_reference')}
            >
              <ShieldCheck size={14} aria-hidden="true" />
              <span>Ranked Safe HUD (Chuẩn Riot)</span>
            </button>
            <button
              type="button"
              className={`mode-pill-btn ${mode === 'practice_vision' ? 'active-practice' : ''}`}
              onClick={() => handleSwitchMode('practice_vision')}
            >
              <Radio size={14} aria-hidden="true" />
              <span>Practice AI Live (Đấu Thường / VOD)</span>
            </button>
          </div>
          <span className="panel-meta">
            {mode === 'ranked_reference'
              ? 'Sổ tay tĩnh 0ms · Lobby Scout thủ công · Counter 4×7 · 0 Ads trong PiP'
              : 'Chia sẻ màn hình & Multi-Snapshot AI Vision soi bài địch / xếp Counter'}
          </span>
        </div>

        <div className="toolbar-group">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void handleOpenOrSyncPip()}
            disabled={!activeComp}
          >
            <PictureInPicture2 size={14} aria-hidden="true" />
            <span>{pipOpen ? 'Đang đồng bộ PiP HUD ✓' : 'Mở PiP HUD nổi (0 Ads)'}</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={handleResetMatch}
            title="Đặt lại toàn bộ mảnh đồ, checklist, Lobby Scout và vòng về 2-1"
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>Ván mới</span>
          </button>
        </div>
      </section>

      {mode === 'ranked_reference' && (
        <AdBannerSlot plan={plan} slotName="LIVE-HUD-WEB" onUpgradeClick={onGoPricing} />
      )}

      {/* Stage & Econ Tempo Command Strip */}
      <section className="panel-card live-stage-card" aria-label="Thanh nhịp trận và mốc kinh tế">
        <div className="live-stage-top">
          <div className="stage-pills-row" role="group" aria-label="Chọn vòng hiện tại">
            {LIVE_STAGES.map((st) => (
              <button
                key={st}
                type="button"
                className={`stage-chip-btn mono ${stage === st ? 'active' : ''}`}
                onClick={() => onStageChange(st)}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="live-telemetry-controls">
            <label className="telemetry-field">
              <span>Cấp</span>
              <select
                aria-label="Cấp độ hiện tại"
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
                aria-label="Số vàng hiện tại"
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
                aria-label="Máu linh thú hiện tại"
                className="select-compact mono"
                value={hp}
                onChange={(e) => setHp(Number(e.target.value))}
              >
                {[100, 85, 72, 55, 40, 25, 15].map((h) => (
                  <option key={h} value={h}>
                    {h} HP
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className={`stage-advice-strip urgency-${stageAdvice.urgency}`}>
          <div className="stage-advice-head">
            <Activity size={14} aria-hidden="true" />
            <strong>{stageAdvice.headline}</strong>
          </div>
          <ul className="stage-advice-list">
            {stageAdvice.actionBullets.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* Main 2-Column Realtime Cockpit */}
      <div className="live-cockpit-grid">
        {/* LEFT COLUMN (44%): 0ms Instant Snap-Pivot + Lobby Scout Contested Filter + Roll-Odds */}
        <div className="live-col-left">
          <section className="panel-card" aria-label="Bộ chốt, Lobby Scout và xoay bài tức thì 0ms">
            <div className="panel-head">
              <span className="panel-title">
                <Hammer size={14} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                <span>Chốt Bài, Né Tranh &amp; Xoay Đồ (0ms)</span>
              </span>
              {(selectedComponents.length > 0 ||
                ownedUnitFilter.length > 0 ||
                contestedCompIds.length > 0) && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    onSelectedComponentsChange([]);
                    setOwnedUnitFilter([]);
                    setContestedCompIds([]);
                  }}
                >
                  Xóa lọc
                </button>
              )}
            </div>

            <div className="live-card-body">
              <div className="meta-subhead">1. Bấm mảnh trang bị vừa nhặt (bấm 2 lần = ×2)</div>
              <div className="live-comp-grid">
                {BASE_COMPONENTS.map((compName) => {
                  const count = selectedComponents.filter((x) => x === compName).length;
                  return (
                    <button
                      key={compName}
                      type="button"
                      className={`component-btn live-comp-btn ${count > 0 ? 'selected' : ''}`}
                      onClick={() => toggleComponent(compName)}
                    >
                      <span className="toolbar-group" style={{ gap: '6px' }}>
                        <ItemIcon catalog={catalog} nameOrId={compName} size="sm" />
                        <span>{compName}</span>
                      </span>
                      {count > 0 && <span className="comp-count mono">×{count}</span>}
                    </button>
                  );
                })}
              </div>

              <div className="meta-subhead" style={{ marginTop: '10px' }}>
                2. Tướng chủ lực vừa ra ở Shop (tùy chọn)
              </div>
              <input
                className="field-input builder-item-search"
                value={unitQuickQuery}
                onChange={(e) => setUnitQuickQuery(e.target.value)}
                placeholder="Lọc nhanh tên tướng (VD: Jhin, Ashe, Ahri, Viego)..."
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

              {/* 3. Manual Lobby Scout: Mark Contested Comps -> Auto-Prioritize Same-Item Uncontested Pivots */}
              <div className="lobby-scout-box">
                <div className="meta-subhead" style={{ marginBottom: '5px' }}>
                  <Eye size={11} style={{ marginRight: '4px' }} aria-hidden="true" />
                  3. Lobby Scout — Tích bài đối thủ đang tranh ({contestedCompIds.length} bài bị tranh)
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
                        title={
                          contested
                            ? `Bỏ đánh dấu tranh bài ${c.nameVi}`
                            : `Đánh dấu đối thủ đang tranh bài ${c.nameVi}`
                        }
                      >
                        <span>{c.nameVi}</span>
                        <span className="contested-tag">{contested ? 'Bị tranh ×' : '+ Tranh'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {craftableSlams.length > 0 && (
                <div className="early-slam-box">
                  <div className="meta-subhead" style={{ marginBottom: '4px' }}>
                    Đồ Slam giữ máu ghép ngay được ({craftableSlams.length})
                  </div>
                  <div className="early-slam-list">
                    {craftableSlams.slice(0, 5).map((sl) => (
                      <span key={sl.apiName} className="slam-pill">
                        <ItemIcon catalog={catalog} nameOrId={sl.nameVi} size="xs" />
                        <strong>{sl.nameVi}</strong>
                        <span className="mono panel-meta">Avg {sl.avgPlace.toFixed(2)}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="meta-subhead" style={{ marginTop: '10px' }}>
                {contestedCompIds.length > 0
                  ? 'Top 3 bài KHÔNG BỊ TRANH & giữ nguyên đồ (Same-Item Pivot)'
                  : 'Top 3 phương án chốt / xoay bài khớp nhất (D1 Meta)'}
              </div>
              <div className="pivot-list">
                {topPivots.map((cand) => {
                  const isPinned = activeComp?.id === cand.comp.id;
                  return (
                    <article
                      key={cand.comp.id}
                      className={`pivot-card ${isPinned ? 'pinned' : ''} ${
                        cand.isContested ? 'contested-card' : ''
                      }`}
                    >
                      <div className="pivot-card-head">
                        <div className="toolbar-group" style={{ gap: '7px' }}>
                          <span className={`tier-badge tier-${cand.comp.tier.toLowerCase()}`}>
                            {cand.comp.tier}
                          </span>
                          <div>
                            <div className="pivot-comp-name">
                              {cand.comp.nameVi}
                              {!cand.isContested && contestedCompIds.length > 0 && (
                                <span className="uncontested-badge">Rảnh bài</span>
                              )}
                              {cand.isContested && (
                                <span className="contested-badge">Bị tranh</span>
                              )}
                            </div>
                            <div className="panel-meta mono">
                              Khớp {cand.matchScore}% · Avg {cand.comp.avgPlace.toFixed(2)} · Top4{' '}
                              {cand.comp.top4Rate}%
                            </div>
                          </div>
                        </div>

                        <div className="toolbar-group" style={{ gap: '5px' }}>
                          <button
                            type="button"
                            className={`btn btn-ghost btn-sm ${cand.isContested ? 'text-danger' : ''}`}
                            onClick={() => toggleContestedComp(cand.comp.id)}
                            title="Đánh dấu đối thủ đang đánh chung bài này"
                          >
                            {cand.isContested ? 'Bỏ tranh' : 'Bị tranh'}
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${isPinned ? 'btn-primary' : ''}`}
                            onClick={() => onSelectCompId(cand.comp.id)}
                          >
                            {isPinned ? (
                              <>
                                <Check size={12} aria-hidden="true" />
                                <span>Đang ghim</span>
                              </>
                            ) : (
                              <span>Ghim HUD</span>
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="pivot-reason">{cand.reason}</div>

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
            </div>
          </section>

          {/* Static Shop Roll-Odds Calculator */}
          <section className="panel-card" aria-label="Máy tính xác suất Roll bể tướng">
            <div className="panel-head">
              <span className="panel-title">
                <Dices size={14} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                <span>Máy Tính Xác Suất Roll Tướng</span>
              </span>
              <span className="panel-meta mono">
                Tỉ lệ ô {rollCost}G tại Lv{rollLevel}: {rollOdds.shopTierPct}%
              </span>
            </div>

            <div className="live-card-body">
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
                  <div className="field-label">Giá tướng tìm</div>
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
                  <div className="field-label">Vàng dự định Roll</div>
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
                    <span className="roll-stat-lbl">Ra ≥1 bản ({rollOdds.rollsCount} lượt)</span>
                    <strong className="roll-stat-big mono">{rollOdds.probAtLeast1}%</strong>
                  </div>
                  <div className="roll-stat-card">
                    <span className="roll-stat-lbl">Ra ≥2 bản</span>
                    <strong className="roll-stat-mid mono">{rollOdds.probAtLeast2}%</strong>
                  </div>
                  <div className="roll-stat-card">
                    <span className="roll-stat-lbl">Ra ≥3 bản</span>
                    <strong className="roll-stat-mid mono">{rollOdds.probAtLeast3}%</strong>
                  </div>
                  <div className="roll-stat-card">
                    <span className="roll-stat-lbl">Vàng TB / 1 bản</span>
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
                  <span className="mono panel-meta">
                    Còn {rollOdds.copiesRemainingInPool} bản trong bể
                  </span>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN (56%): Pinned Live Gameplan + Counter Presets + Voice & Multi-Snapshot Vision */}
        <div className="live-col-right">
          {/* Instant Same-Item Pivot Alert if current pinned comp is contested */}
          {isActiveCompContested && bestUncontestedPivot && (
            <section className="contested-alert-banner" role="status">
              <div className="toolbar-group" style={{ gap: '9px', flex: 1 }}>
                <AlertTriangle size={16} style={{ color: 'var(--danger)', flexShrink: 0 }} aria-hidden="true" />
                <div style={{ fontSize: '12.5px' }}>
                  <strong>Bài đang ghim đang bị đối thủ tranh!</strong> Đề xuất xoay rảnh bài giữ
                  đồ:{' '}
                  <strong>
                    [{bestUncontestedPivot.comp.tier}] {bestUncontestedPivot.comp.nameVi}
                  </strong>{' '}
                  ({bestUncontestedPivot.reason}).
                </div>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onSelectCompId(bestUncontestedPivot.comp.id)}
              >
                Xoay sang bài này
              </button>
            </section>
          )}

          {activeComp && (
            <section className="panel-card" aria-label="Kế hoạch khung bài đang ghim trong trận">
              <div className="panel-head builder-roster-head">
                <div className="toolbar-group">
                  <span className={`tier-badge tier-${activeComp.tier.toLowerCase()}`}>
                    {activeComp.tier}
                  </span>
                  <div>
                    <div className="meta-detail-title">{activeComp.nameVi}</div>
                    <div className="panel-meta mono">
                      {activeComp.playstyle} · Avg {activeComp.avgPlace.toFixed(2)} · Top4{' '}
                      {activeComp.top4Rate}%
                    </div>
                  </div>
                </div>

                <div className="toolbar-group">
                  <button
                    type="button"
                    className={`btn btn-sm ${isActiveCompContested ? 'text-danger' : ''}`}
                    onClick={() => toggleContestedComp(activeComp.id)}
                  >
                    <Swords size={13} aria-hidden="true" />
                    <span>{isActiveCompContested ? 'Đang bị tranh ✓' : 'Đánh dấu bị tranh'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onOpenCompInBuilder(activeComp)}
                  >
                    <LayoutGrid size={13} aria-hidden="true" />
                    <span>Team Builder</span>
                  </button>
                </div>
              </div>

              <div className="live-card-body">
                {/* Manual Unit Checklist */}
                <div className="meta-subhead" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>
                    Checklist mua tướng (bấm đánh dấu đã mua: {checkedUnitNames.length}/
                    {activeComp.units.length})
                  </span>
                  {checkedUnitNames.length > 0 && (
                    <button
                      type="button"
                      className="table-link-btn panel-meta"
                      onClick={() => onCheckedUnitNamesChange([])}
                    >
                      Bỏ tích tất cả
                    </button>
                  )}
                </div>

                <div className="live-checklist-grid">
                  {activeComp.units.map((u, idx) => {
                    const checked = checkedUnitNames.includes(u.name);
                    return (
                      <button
                        key={`${u.apiName}-${idx}`}
                        type="button"
                        className={`live-check-tile ${checked ? 'checked' : ''}`}
                        onClick={() => toggleCheckedUnit(u.name)}
                        title={`Bấm đánh dấu đã mua ${u.name}`}
                      >
                        <ChampionAvatar
                          catalog={catalog}
                          name={u.name}
                          apiName={u.apiName}
                          cost={u.cost}
                          starPriority={u.starPriority}
                          size="sm"
                          showName
                        />
                        {checked && (
                          <span className="live-check-mark" aria-label="Đã mua">
                            <Check size={11} aria-hidden="true" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* BiS Strip highlighting items immediately craftable */}
                <div className="live-bis-strip">
                  {activeComp.bisBuilds.slice(0, 2).map((b, idx) => (
                    <div key={`${b.unitName}-${idx}`} className="live-bis-card">
                      <ChampionAvatar
                        catalog={catalog}
                        name={b.unitName}
                        size="sm"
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

                {/* Counter-Positioning 1-Click Preset Strip (synced live to PiP!) */}
                <div className="counter-preset-box">
                  <div className="meta-subhead" style={{ marginBottom: '5px' }}>
                    <Crosshair size={11} style={{ marginRight: '4px' }} aria-hidden="true" />
                    Thế xếp Counter 4×7 (1-click · đồng bộ PiP): <strong>{activePresetMeta.label}</strong>
                  </div>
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
                  <div className="panel-meta" style={{ marginTop: '4px' }}>
                    {activePresetMeta.tip}
                  </div>
                </div>

                {/* Compact 4x7 Positioning Board */}
                <div>
                  <div className="hex-board" role="grid" aria-label="Bàn cờ 4x7 thực chiến">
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
              </div>
            </section>
          )}

          {/* Voice Push-to-Talk & Practice Multi-Snapshot Vision Coach */}
          <section
            className="panel-card"
            aria-label="Trợ lý Giọng nói rảnh tay và Snapshot AI Vision"
          >
            <div className="panel-head builder-roster-head">
              <span className="panel-title">
                <Mic size={14} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                <span>
                  {mode === 'practice_vision'
                    ? 'Snapshot AI Vision (Soi bàn địch / Xếp Counter) & Voice Live'
                    : 'Hỏi Sổ Tay Giọng Nói Rảnh Tay (Push-to-Talk)'}
                </span>
              </span>

              <div className="toolbar-group">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setTtsMuted((m) => !m)}
                  title={ttsMuted ? 'Bật đọc giọng nói tiếng Việt' : 'Tắt tiếng đọc'}
                >
                  {ttsMuted ? <VolumeX size={13} aria-hidden="true" /> : <Volume2 size={13} aria-hidden="true" />}
                  <span>{ttsMuted ? 'Đã tắt tiếng' : 'Đọc tai nghe'}</span>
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
                  <span>
                    {liveStatus === 'connected'
                      ? 'Ngắt Gemini 4 Live'
                      : 'Kết nối Gemini 4 Live'}
                  </span>
                </button>
              </div>
            </div>

            <div className="live-card-body">
              {liveDetail && (
                <div className={`alert-box ${liveStatus === 'error' ? 'danger' : 'info'}`}>
                  {liveDetail}
                </div>
              )}

              {/* Practice Mode Screen Share + Multi-Snapshot Scout / Counter Vision */}
              {mode === 'practice_vision' && (
                <div className="practice-vision-box">
                  <div className="practice-vision-head">
                    <strong>Chụp Snapshot màn hình → AI đọc bài địch &amp; chỉ xếp Counter 4×7</strong>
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
                          title="Chụp lưu 1 khung hình (ví dụ bàn địch 1, 2, 3) để gửi cùng lúc cho AI"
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
                        title="Tải ảnh chụp bàn cờ / VOD lên để AI phân tích"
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

                  {!quota?.aiConfigured && (
                    <div className="practice-byok-row">
                      <label htmlFor="session-gemini-key" className="panel-meta">
                        Khóa DeepSeek / Gemini phiên tạm (tùy chọn, không lưu server):
                      </label>
                      <input
                        id="session-gemini-key"
                        type="password"
                        className="field-input builder-item-search"
                        value={sessionApiKey}
                        onChange={(e) => setSessionApiKey(e.target.value)}
                        placeholder="sk-... (DeepSeek Vision) hoặc AIzaSy... (Gemini)"
                      />
                    </div>
                  )}

                  {screenActive && (
                    <div className="practice-preview-row">
                      <video
                        ref={screenVideoRef}
                        muted
                        playsInline
                        className="practice-video-preview"
                      />
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <label htmlFor="snap-note-input" className="field-label">
                          Ghi chú ngắn cho AI (tùy chọn)
                        </label>
                        <input
                          id="snap-note-input"
                          className="field-input"
                          value={snapNote}
                          onChange={(e) => setSnapNote(e.target.value)}
                          placeholder="VD: Nhà này đang top 1, cần xếp né khống chế..."
                        />
                        <span className="panel-meta">
                          Bấm thẳng 1 trong 3 nút bên dưới để chụp tức thì khung hình hiện tại, hoặc bấm{' '}
                          <strong>&quot;Gom ảnh&quot;</strong> qua 2–3 bàn địch rồi gửi cùng lúc.
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Multi-Snapshot Thumbnail Strip (up to 3 boards) */}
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

                  {/* 3 Specialized Snapshot AI Analysis Actions */}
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
                      <span>Soi bàn mình (Econ/Slam)</span>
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
                      <span>Soi bài địch &amp; Xoay bài</span>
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
                      <span>Soi vị trí địch → Counter 4×7</span>
                    </button>
                  </div>

                  {snapAnalysis && (
                    <div className="builder-ai-card">
                      <div className="builder-ai-head">
                        <strong>
                          {snapAnalysis.focus === 'scout_contested'
                            ? `Kết quả Soi Bài Địch (${snapAnalysis.framesAnalyzed} ảnh)`
                            : snapAnalysis.focus === 'counter_position'
                              ? `Hướng dẫn Xếp Counter 4×7 (${snapAnalysis.framesAnalyzed} ảnh)`
                              : `Phân tích Bàn Của Bạn (${snapAnalysis.framesAnalyzed} ảnh)`}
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
                                onNotify(
                                  `Đã áp dụng thế xếp "${recommendedPresetObj.label}" lên bàn 4×7 & PiP HUD!`
                                );
                              }}
                            >
                              <Crosshair size={13} aria-hidden="true" />
                              <span>Áp dụng thế xếp: {recommendedPresetObj.label}</span>
                            </button>
                          )}
                          {recommendedPivotComp && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => {
                                onSelectCompId(recommendedPivotComp.id);
                                onNotify(`Đã xoay sang bài "${recommendedPivotComp.nameVi}" trên Live HUD!`);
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
              )}

              {/* Push-to-Talk & Quick 1-Tap Chips */}
              <div className="voice-controls-row">
                <button
                  type="button"
                  className={`btn btn-primary ${listeningSpeech || pttActive ? 'ptt-recording' : ''}`}
                  onClick={() => void handleOneShotVoice()}
                  disabled={quickLoading}
                >
                  {listeningSpeech || pttActive ? (
                    <MicOff size={15} aria-hidden="true" />
                  ) : (
                    <Mic size={15} aria-hidden="true" />
                  )}
                  <span>
                    {pttActive
                      ? 'Đang nói (bấm để gửi)'
                      : listeningSpeech
                        ? 'Đang nghe tiếng Việt...'
                        : 'Nói nhanh bằng giọng Việt'}
                  </span>
                </button>

                <form ref={quickFormRef} className="live-quick-form" onSubmit={handleQuickSubmit}>
                  <label htmlFor="live-quick-ask-input" className="sr-only">
                    Hỏi nhanh sổ tay trong trận
                  </label>
                  <input
                    id="live-quick-ask-input"
                    className="field-input"
                    value={quickInput}
                    onChange={(e) => setQuickInput(e.target.value)}
                    onKeyDown={handleQuickKeyDown}
                    placeholder="Gõ nhanh câu hỏi ngắn (VD: Đồ Jhin?, Lên Lv8 vòng mấy?)..."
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
                        <strong>{entry.role === 'user' ? 'Bạn' : 'Sổ Tay Live'}</strong>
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
            </div>
          </section>
        </div>
      </div>

      {/* Native <dialog> Compliance Gate for Practice / Normal AI Live Mode */}
      <dialog
        ref={practiceDialogRef}
        className="app-dialog"
        closedby="any"
        aria-labelledby="practice-gate-title"
        onClick={(e) => {
          if (e.target === practiceDialogRef.current) practiceDialogRef.current?.close();
        }}
      >
        <div className="dialog-head">
          <div className="toolbar-group">
            <ShieldAlert size={18} style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <h2 id="practice-gate-title" className="dialog-title">
              Xác nhận bật Chế độ Luyện tập / Đấu Thường (Practice AI Live)
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => practiceDialogRef.current?.close()}
            aria-label="Đóng hộp thoại"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
        <div className="dialog-body">
          <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.55 }}>
            Chế độ <strong>Practice AI Live</strong> hỗ trợ chia sẻ màn hình web, chụp Snapshot 1–3
            bàn cờ (để AI soi bài đối thủ &amp; gợi ý xếp Counter 4×7) và trò chuyện giọng nói với{' '}
            <strong>Gemini 4 Live</strong>.
          </p>
          <ul className="stage-advice-list" style={{ margin: 0 }}>
            <li>
              Chỉ sử dụng cho <strong>Đấu Thường, Đấu Máy (Tocker&apos;s Trials) hoặc tự luyện Replay/VOD</strong> để tôn trọng Competitive Integrity của Riot Games.
            </li>
            <li>
              Trong <strong>Xếp Hạng (Ranked)</strong>, hãy dùng <strong>Ranked Safe HUD</strong>{' '}
              (Lobby Scout 1-click thủ công, Same-Item Pivot 0ms và Counter-Positioning Presets).
            </li>
            <li>
              Toàn bộ quảng cáo web tự động ẩn trong suốt phiên luyện tập này.
            </li>
          </ul>
          <div className="toolbar-group" style={{ justifyContent: 'flex-end', marginTop: '6px' }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => practiceDialogRef.current?.close()}
            >
              Ở lại Ranked Safe HUD
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleConfirmPracticeMode}
            >
              Tôi hiểu — Bật Chế độ Luyện tập
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
