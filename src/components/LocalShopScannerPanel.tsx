import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ImagePlus,
  KeyRound,
  Layers,
  Loader2,
  Monitor,
  MonitorOff,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Store,
  Wand2,
} from 'lucide-react';
import { scanBoardScreenshotApi } from '../services/apiClient';
import { captureVideoFrameJpeg } from '../services/geminiLiveClient';
import {
  buildAugmentFeatureBank,
  DEFAULT_TFT_AUGMENT_ROI,
  loadSavedAugmentRoi,
  pickDiverseSampleAugments,
  rankAugmentChoicesContextual,
  renderSimulatedTftAugmentFrame,
  saveAugmentRoi,
  scanAugmentsFromCanvasSource,
  type AugmentFeatureEntry,
  type AugmentRoiConfig,
  type LocalAugmentScanResult,
} from '../services/localAugmentScanner';
import {
  buildDataDragonFeatureBank,
  DEFAULT_TFT_SHOP_ROI,
  loadSavedShopRoi,
  renderSimulatedTftShopFrame,
  saveShopRoi,
  scanShopSlotsFromCanvasSource,
  type LocalShopScanResult,
  type PortraitFeatureEntry,
  type ShopRoiConfig,
} from '../services/localShopScanner';
import type {
  AugmentAsset,
  CatalogPayload,
  LiveStageId,
  OwnedMetaComp,
  PlanMode,
  QuotaStatus,
  ScanBoardResult,
} from '../types/api';

type ScannerMode = 'shop' | 'augments' | 'board_ai';

interface LocalShopScannerPanelProps {
  plan: PlanMode;
  catalog: CatalogPayload | null;
  stage: LiveStageId;
  hp: number;
  gold: number;
  streak: number;
  activeTraits: Array<{ name: string; count: number }>;
  equippedItemCount: number;
  looseComponentsCount: number;
  boardUnitNames: string[];
  targetComp: OwnedMetaComp | null;
  onDetectedShopUnits: (names: string[]) => void;
  onApplyScannedBoard: (result: ScanBoardResult) => void;
  onQuotaUpdate: (q: QuotaStatus) => void;
  onNotify: (msg: string) => void;
}

function sourceToJpegBase64(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  maxWidth = 1280,
  quality = 0.8
): string | null {
  if (source instanceof HTMLVideoElement) {
    return captureVideoFrameJpeg(source, maxWidth, quality);
  }
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  if (!srcW || !srcH) return null;
  const scale = Math.min(1, maxWidth / srcW);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(srcW * scale));
  canvas.height = Math.max(1, Math.round(srcH * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality).replace(/^data:image\/jpeg;base64,/, '');
}

export function LocalShopScannerPanel({
  plan,
  catalog,
  stage,
  hp,
  gold,
  streak,
  activeTraits,
  equippedItemCount,
  looseComponentsCount,
  boardUnitNames,
  targetComp,
  onDetectedShopUnits,
  onApplyScannedBoard,
  onQuotaUpdate,
  onNotify,
}: LocalShopScannerPanelProps) {
  const [mode, setMode] = useState<ScannerMode>('shop');

  // --- Shared Screen Share Stream (start once, reuse across Shop / 3 Augments / Board AI!) ---
  const [scanningLive, setScanningLive] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // --- Mode 1: Local 5-Slot Shop Scanner ---
  const [shopRoi, setShopRoi] = useState<ShopRoiConfig>(() => loadSavedShopRoi());
  const [autoApplyShop, setAutoApplyShop] = useState(true);
  const [shopIndexState, setShopIndexState] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [shopIndexProgress, setShopIndexProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [hasShopPreview, setHasShopPreview] = useState(false);
  const [lastShopResult, setLastShopResult] = useState<LocalShopScanResult | null>(null);

  const shopBankRef = useRef<PortraitFeatureEntry[]>([]);
  const shopPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const shopStaticSourceRef = useRef<HTMLImageElement | HTMLCanvasElement | null>(null);
  const prevShopHashRef = useRef<Uint8Array | null>(null);
  const lastAppliedShopSigRef = useRef<string>('');
  const shopUploadInputRef = useRef<HTMLInputElement | null>(null);

  // --- Mode 2: Local 3-Augment Scanner (342 Data Dragon icons, 0đ, Riot-Compliant) ---
  const [augRoi, setAugRoi] = useState<AugmentRoiConfig>(() => loadSavedAugmentRoi());
  const [augIndexState, setAugIndexState] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [augIndexProgress, setAugIndexProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [hasAugPreview, setHasAugPreview] = useState(false);
  const [lastAugScan, setLastAugScan] = useState<LocalAugmentScanResult | null>(null);
  const [selectedAugments, setSelectedAugments] = useState<AugmentAsset[]>([]);
  const [augSearch, setAugSearch] = useState('');

  const augBankRef = useRef<AugmentFeatureEntry[]>([]);
  const augPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const augStaticSourceRef = useRef<HTMLImageElement | HTMLCanvasElement | null>(null);
  const augUploadInputRef = useRef<HTMLInputElement | null>(null);

  // --- Mode 3: Auto-Fill 4×7 Board from Screenshot (Vision AI JSON) ---
  const [boardScanning, setBoardScanning] = useState(false);
  const [boardPreviewUrl, setBoardPreviewUrl] = useState<string | null>(null);
  const [boardScanResult, setBoardScanResult] = useState<ScanBoardResult | null>(null);
  const [visionSessionKey, setVisionSessionKey] = useState('');
  const boardUploadInputRef = useRef<HTMLInputElement | null>(null);

  const stopLiveScreen = useCallback(() => {
    if (streamRef.current) {
      for (const t of streamRef.current.getTracks()) t.stop();
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanningLive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopLiveScreen();
    };
  }, [stopLiveScreen]);

  useEffect(() => {
    saveShopRoi(shopRoi);
  }, [shopRoi]);

  useEffect(() => {
    saveAugmentRoi(augRoi);
  }, [augRoi]);

  // --- Feature Bank Loaders ---
  const ensureShopBank = useCallback(async (): Promise<PortraitFeatureEntry[]> => {
    const champs = catalog?.champions ?? [];
    if (champs.length === 0) {
      onNotify('Danh mục 94 tướng Data Dragon đang tải — chờ 1 giây rồi thử lại.');
      return [];
    }
    if (shopBankRef.current.length >= champs.length - 5 && shopBankRef.current.length > 0) {
      return shopBankRef.current;
    }
    setShopIndexState('loading');
    const bank = await buildDataDragonFeatureBank(
      champs,
      catalog?.ddragonVersion || '16.24.1',
      (done, total) => setShopIndexProgress({ done, total })
    );
    shopBankRef.current = bank;
    setShopIndexState(bank.length > 0 ? 'ready' : 'idle');
    if (bank.length === 0) {
      onNotify('Không nạp được vector ảnh tướng từ Data Dragon (kiểm tra kết nối mạng).');
    }
    return bank;
  }, [catalog, onNotify]);

  const ensureAugmentBank = useCallback(async (): Promise<AugmentFeatureEntry[]> => {
    const augs = catalog?.augments ?? [];
    if (augs.length === 0) {
      onNotify('Danh mục 342 Lõi Data Dragon đang tải — chờ 1 giây rồi thử lại.');
      return [];
    }
    if (augBankRef.current.length >= augs.length - 10 && augBankRef.current.length > 0) {
      return augBankRef.current;
    }
    setAugIndexState('loading');
    const bank = await buildAugmentFeatureBank(
      augs,
      catalog?.ddragonVersion || '16.24.1',
      (done, total) => setAugIndexProgress({ done, total })
    );
    augBankRef.current = bank;
    setAugIndexState(bank.length > 0 ? 'ready' : 'idle');
    if (bank.length === 0) {
      onNotify('Không nạp được vector 342 Lõi từ Data Dragon (kiểm tra kết nối mạng).');
    }
    return bank;
  }, [catalog, onNotify]);

  // --- Start Shared Screen Share helper ---
  const startLiveScreenStream = useCallback(async (): Promise<boolean> => {
    if (streamRef.current && videoRef.current && videoRef.current.readyState >= 2) {
      return true;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      onNotify('Trình duyệt không hỗ trợ chia sẻ màn hình (getDisplayMedia).');
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 2, max: 5 } },
        audio: false,
      });
      streamRef.current = stream;
      prevShopHashRef.current = null;
      lastAppliedShopSigRef.current = '';
      setScanningLive(true);
      stream.getVideoTracks()[0]?.addEventListener('ended', stopLiveScreen);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      return true;
    } catch {
      onNotify('Đã hủy chọn cửa sổ quét màn hình.');
      return false;
    }
  }, [onNotify, stopLiveScreen]);

  // --- Mode 1: Run Shop Scan ---
  const runShopScanOnSource = useCallback(
    (
      source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
      activeRoi: ShopRoiConfig,
      forceScan: boolean
    ) => {
      const bank = shopBankRef.current;
      if (bank.length === 0) return;

      const { result, nextStripHash } = scanShopSlotsFromCanvasSource({
        source,
        bank,
        roi: activeRoi,
        prevStripHash: prevShopHashRef.current,
        forceScan,
        minConfidence: 54,
        previewCanvas: shopPreviewCanvasRef.current,
      });
      prevShopHashRef.current = nextStripHash;
      setHasShopPreview(true);

      if (!result.skippedByFrameDiff) {
        setLastShopResult(result);
        if (autoApplyShop && result.detectedNames.length > 0) {
          const sig = result.detectedNames.join('|');
          if (forceScan || sig !== lastAppliedShopSigRef.current) {
            lastAppliedShopSigRef.current = sig;
            onDetectedShopUnits(result.detectedNames.slice(0, 5));
          }
        }
      }
    },
    [autoApplyShop, onDetectedShopUnits]
  );

  // Live 1 FPS Shop polling when screen share is active and shop bank is ready
  useEffect(() => {
    if (!scanningLive || mode !== 'shop' || shopBankRef.current.length === 0) return;
    const id = window.setInterval(() => {
      if (videoRef.current && videoRef.current.readyState >= 2) {
        runShopScanOnSource(videoRef.current, shopRoi, false);
      }
    }, 900);
    return () => window.clearInterval(id);
  }, [scanningLive, mode, shopRoi, runShopScanOnSource]);

  // Re-run instant shop scan when user adjusts Shop ROI sliders on static frame
  useEffect(() => {
    if (!scanningLive && mode === 'shop' && shopStaticSourceRef.current && shopBankRef.current.length > 0) {
      runShopScanOnSource(shopStaticSourceRef.current, shopRoi, true);
    }
  }, [shopRoi, scanningLive, mode, runShopScanOnSource]);

  const handleToggleShopScreenScan = async () => {
    if (scanningLive) {
      stopLiveScreen();
      return;
    }
    const bank = await ensureShopBank();
    if (bank.length === 0) return;
    const ok = await startLiveScreenStream();
    if (!ok) return;
    shopStaticSourceRef.current = null;
    window.setTimeout(() => {
      if (videoRef.current && videoRef.current.readyState >= 2) {
        runShopScanOnSource(videoRef.current, shopRoi, true);
      }
    }, 240);
  };

  const handleUploadShopFrame = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const bank = await ensureShopBank();
    if (bank.length === 0) return;

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      shopStaticSourceRef.current = img;
      prevShopHashRef.current = null;
      runShopScanOnSource(img, shopRoi, true);
      URL.revokeObjectURL(url);
      onNotify(`Đã quét Local 5 ô Shop từ ảnh "${file.name}".`);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      onNotify('Không đọc được ảnh chụp màn hình.');
    };
    img.src = url;
  };

  const handleRunSimulatedShopTest = async () => {
    const bank = await ensureShopBank();
    if (bank.length === 0) return;
    const champs = catalog?.champions ?? [];
    const simCanvas = await renderSimulatedTftShopFrame(
      champs,
      ['Gnar', 'Gnar', 'Gnar', 'Annie', 'Lulu'],
      shopRoi
    );
    shopStaticSourceRef.current = simCanvas;
    prevShopHashRef.current = null;
    runShopScanOnSource(simCanvas, shopRoi, true);
    onNotify('Đã quét 5 ô Shop giả lập bằng Local Vision (528-dim Cosine · 0đ)!');
  };

  // --- Mode 2: Run 3-Augment Local Scan ---
  const runAugmentScanOnSource = useCallback(
    (
      source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
      activeRoi: AugmentRoiConfig
    ) => {
      const bank = augBankRef.current;
      if (bank.length === 0) return;
      const result = scanAugmentsFromCanvasSource({
        source,
        bank,
        roi: activeRoi,
        minConfidence: 55,
        stage,
        previewCanvas: augPreviewCanvasRef.current,
      });
      setHasAugPreview(true);
      setLastAugScan(result);
      if (result.detectedAugments.length > 0) {
        setSelectedAugments(result.detectedAugments.slice(0, 3));
      }
    },
    [stage]
  );

  // Re-run instant augment scan when user adjusts Augment ROI sliders on static frame
  useEffect(() => {
    if (mode === 'augments' && augStaticSourceRef.current && augBankRef.current.length > 0) {
      runAugmentScanOnSource(augStaticSourceRef.current, augRoi);
    }
  }, [augRoi, mode, runAugmentScanOnSource]);

  const handleScanAugmentsFromScreen = async () => {
    const bank = await ensureAugmentBank();
    if (bank.length === 0) return;
    const ok = await startLiveScreenStream();
    if (!ok) return;
    augStaticSourceRef.current = null;
    window.setTimeout(() => {
      if (videoRef.current && videoRef.current.readyState >= 2) {
        runAugmentScanOnSource(videoRef.current, augRoi);
        onNotify('Đã chụp & quét 3 Lõi từ màn hình bằng Local Vision (0đ)!');
      }
    }, 240);
  };

  const handleUploadAugmentFrame = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const bank = await ensureAugmentBank();
    if (bank.length === 0) return;

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      augStaticSourceRef.current = img;
      runAugmentScanOnSource(img, augRoi);
      URL.revokeObjectURL(url);
      onNotify(`Đã quét Local 3 Lõi từ ảnh "${file.name}".`);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      onNotify('Không đọc được ảnh chụp 3 Lõi.');
    };
    img.src = url;
  };

  const handleRunSimulatedAugmentTest = async () => {
    const bank = await ensureAugmentBank();
    if (bank.length === 0) return;
    const sample3 = pickDiverseSampleAugments(catalog?.augments ?? []);
    if (sample3.length === 0) return;
    const simCanvas = await renderSimulatedTftAugmentFrame(sample3, augRoi);
    augStaticSourceRef.current = simCanvas;
    runAugmentScanOnSource(simCanvas, augRoi);
    onNotify('Đã quét 3 Lõi giả lập qua 342 vector Data Dragon (0đ · chuẩn luật Riot)!');
  };

  // Contextual Riot-Compliant Augment Recommendations (recomputes instantly as board/HP/stage changes!)
  const augmentRecommendations = useMemo(() => {
    if (selectedAugments.length === 0) return [];
    return rankAugmentChoicesContextual({
      choices: selectedAugments,
      stage,
      hp,
      gold,
      streak,
      activeTraits,
      equippedItemCount,
      looseComponentsCount,
      targetComp,
      boardUnitNames,
    });
  }, [
    selectedAugments,
    stage,
    hp,
    gold,
    streak,
    activeTraits,
    equippedItemCount,
    looseComponentsCount,
    targetComp,
    boardUnitNames,
  ]);

  const filteredAugmentsForManualPick = useMemo(() => {
    const q = augSearch.trim().toLowerCase();
    if (!q) return [];
    return (catalog?.augments ?? [])
      .filter((a) => a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q))
      .slice(0, 8);
  }, [catalog, augSearch]);

  const handleToggleManualAugment = (aug: AugmentAsset) => {
    setSelectedAugments((prev) => {
      if (prev.some((x) => x.id === aug.id)) {
        return prev.filter((x) => x.id !== aug.id);
      }
      return [...prev.slice(0, 2), aug];
    });
    setAugSearch('');
  };

  // --- Mode 3: Auto-Fill 4×7 Board via Vision AI JSON ---
  const executeBoardAiScan = async (b64: string, previewDataUrl: string, mimeType = 'image/jpeg') => {
    setBoardPreviewUrl(previewDataUrl);
    setBoardScanning(true);
    setBoardScanResult(null);
    try {
      const res = await scanBoardScreenshotApi(plan, {
        imageBase64: b64,
        mimeType,
        sessionApiKey: visionSessionKey.trim() || undefined,
      });
      if (res.quota) onQuotaUpdate(res.quota);
      setBoardScanResult(res);
      if (res.detected) {
        onNotify(
          `Vision AI đọc được ${res.board.length} tướng sân · ${res.bench.length} hàng chờ — bấm "Áp dụng lên Bàn 4×7"!`
        );
      } else if (res.requiresVisionKey) {
        onNotify('Cần khóa DeepSeek Vision (sk-...) hoặc Gemini Vision (AIza...) để quét bàn 3D.');
      } else {
        onNotify(res.confidenceNote || 'Chưa trích xuất được tướng rõ ràng từ ảnh này.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi gọi API Quét Bàn 4×7.';
      onNotify(msg);
      setBoardScanResult({
        detected: false,
        board: [],
        bench: [],
        looseComponents: [],
        confidenceNote: msg,
        modelUsed: 'Lỗi kết nối',
        providerUsed: 'Worker API',
      });
    } finally {
      setBoardScanning(false);
    }
  };

  const handleScanBoardFromScreen = async () => {
    const ok = await startLiveScreenStream();
    if (!ok) return;
    window.setTimeout(() => {
      if (!videoRef.current || videoRef.current.readyState < 2) {
        onNotify('Màn hình chia sẻ chưa sẵn sàng — thử bấm lại sau 1 giây.');
        return;
      }
      const b64 = captureVideoFrameJpeg(videoRef.current, 1280, 0.8);
      if (!b64) return;
      void executeBoardAiScan(b64, `data:image/jpeg;base64,${b64}`, 'image/jpeg');
    }, 260);
  };

  const handleUploadBoardFrame = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const b64 = sourceToJpegBase64(img, 1280, 0.8);
      URL.revokeObjectURL(url);
      if (!b64) {
        onNotify('Không chuyển được ảnh sang định dạng JPEG.');
        return;
      }
      void executeBoardAiScan(b64, `data:image/jpeg;base64,${b64}`, 'image/jpeg');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      onNotify('Không đọc được tệp ảnh chụp bàn đấu.');
    };
    img.src = url;
  };

  const handleTestBoardApiEndpoint = async () => {
    // Capture either an active frame or a lightweight synthetic 16:9 canvas to verify POST /api/my-board/scan-board end-to-end
    const activeSrc =
      (scanningLive && videoRef.current && videoRef.current.readyState >= 2
        ? videoRef.current
        : shopStaticSourceRef.current ?? augStaticSourceRef.current) ?? null;

    if (activeSrc) {
      const b64 = sourceToJpegBase64(activeSrc, 960, 0.78);
      if (b64) {
        await executeBoardAiScan(b64, `data:image/jpeg;base64,${b64}`, 'image/jpeg');
        return;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = '#e6c87a';
      ctx.font = 'bold 14px Inter, system-ui, sans-serif';
      ctx.fillText('TFT BOARD SNAPSHOT TEST FRAME', 24, 42);
    }
    const b64 = canvas.toDataURL('image/jpeg', 0.8).replace(/^data:image\/jpeg;base64,/, '');
    await executeBoardAiScan(b64, `data:image/jpeg;base64,${b64}`, 'image/jpeg');
  };

  return (
    <details className="cockpit-disclosure scanner-disclosure">
      <summary>
        <Camera size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} aria-hidden="true" />
        <span>Quét Màn Hình: Shop &amp; 3 Lõi (0đ) · Tự điền Bàn 4×7</span>
        {scanningLive && <span className="live-dot-pulse" aria-label="Đang chia sẻ màn hình" />}
        {!scanningLive && mode === 'shop' && lastShopResult && lastShopResult.detectedNames.length > 0 && (
          <span className="cockpit-badge mono">{lastShopResult.durationMs}ms</span>
        )}
        {mode === 'augments' && selectedAugments.length > 0 && (
          <span className="cockpit-badge mono">{selectedAugments.length} Lõi</span>
        )}
      </summary>

      <div className="cockpit-disclosure-body">
        {/* Shared Hidden Live Video Sink */}
        <video ref={videoRef} muted playsInline className="sr-only" />

        {/* 3-Mode Pill Switcher */}
        <div className="scanner-mode-bar" role="tablist" aria-label="Chế độ quét màn hình">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'shop'}
            className={`scanner-mode-btn ${mode === 'shop' ? 'active' : ''}`}
            onClick={() => setMode('shop')}
          >
            <Store size={11} aria-hidden="true" />
            <span>5 ô Shop (0đ)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'augments'}
            className={`scanner-mode-btn ${mode === 'augments' ? 'active' : ''}`}
            onClick={() => setMode('augments')}
          >
            <Wand2 size={11} aria-hidden="true" />
            <span>3 Lõi (0đ)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'board_ai'}
            className={`scanner-mode-btn ${mode === 'board_ai' ? 'active' : ''}`}
            onClick={() => setMode('board_ai')}
          >
            <Layers size={11} aria-hidden="true" />
            <span>Tự điền Bàn 4×7 (AI)</span>
          </button>
        </div>

        {/* ============================================================
            MODE 1: LOCAL 5-SLOT SHOP SCANNER (0đ Canvas CV)
           ============================================================ */}
        {mode === 'shop' && (
          <>
            <div className="scanner-toolbar">
              <button
                type="button"
                className={`btn btn-sm ${scanningLive ? 'btn-primary' : ''}`}
                onClick={() => void handleToggleShopScreenScan()}
                disabled={shopIndexState === 'loading'}
                title="Chia sẻ cửa sổ ĐTCL (Đấu Máy/Đấu Thường) hoặc video YouTube TFT 16:9 để tự quét 5 ô Shop mỗi giây"
              >
                {scanningLive ? (
                  <>
                    <MonitorOff size={12} aria-hidden="true" />
                    <span>Dừng màn hình</span>
                  </>
                ) : (
                  <>
                    <Monitor size={12} aria-hidden="true" />
                    <span>Quét Màn Hình</span>
                  </>
                )}
              </button>

              <button
                type="button"
                className="btn btn-sm"
                onClick={() => shopUploadInputRef.current?.click()}
                disabled={shopIndexState === 'loading'}
              >
                <ImagePlus size={12} aria-hidden="true" />
                <span>Quét Ảnh</span>
              </button>
              <input
                ref={shopUploadInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => void handleUploadShopFrame(e)}
              />

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void handleRunSimulatedShopTest()}
                disabled={shopIndexState === 'loading'}
                title="Tạo khung hình TFT 16:9 giả lập (3× Gnar + Annie + Lulu) và chạy bộ nhận diện pixel thật ngay lập tức"
              >
                <Sparkles size={12} aria-hidden="true" />
                <span>Test Giả Lập (3× Gnar)</span>
              </button>

              <label className="scanner-auto-check">
                <input
                  type="checkbox"
                  checked={autoApplyShop}
                  onChange={(e) => setAutoApplyShop(e.target.checked)}
                />
                <span>Tự điền Shop</span>
              </label>
            </div>

            <div className="panel-meta mono" style={{ fontSize: '11px' }}>
              {shopIndexState === 'loading' ? (
                <span className="toolbar-group" style={{ gap: '5px' }}>
                  <Loader2 size={11} className="spin" aria-hidden="true" />
                  <span>
                    Đang lập chỉ mục vector tướng Data Dragon ({shopIndexProgress.done}/{shopIndexProgress.total})...
                  </span>
                </span>
              ) : shopIndexState === 'ready' ? (
                <span>
                  ✓ Đã nạp {shopBankRef.current.length} vector tướng (528-dim Cosine · 0đ)
                  {lastShopResult
                    ? ` · Quét ${lastShopResult.durationMs}ms · Khớp ${lastShopResult.detectedNames.length}/5 ô`
                    : ''}
                </span>
              ) : (
                <span>
                  Chạy 100% cục bộ trên trình duyệt (Canvas Feature Matching · Frame-Diff tiết kiệm CPU). Dành cho Đấu Thường / Đấu Máy / VOD.
                </span>
              )}
            </div>

            <div className={`scanner-preview-wrap ${hasShopPreview ? '' : 'is-hidden'}`}>
              <canvas ref={shopPreviewCanvasRef} className="scanner-preview-canvas" />
            </div>

            {lastShopResult && lastShopResult.slots.length > 0 && (
              <div className="scanner-det-strip">
                {lastShopResult.slots.map((s) => (
                  <span
                    key={s.slotIndex}
                    className={`scanner-det-pill mono ${s.champion ? 'hit' : ''}`}
                    title={
                      s.runnerUpName
                        ? `Ô ${s.slotIndex + 1}: Khớp ${s.confidence}% (sát nút: ${s.runnerUpName})`
                        : `Ô ${s.slotIndex + 1}`
                    }
                  >
                    #{s.slotIndex + 1}{' '}
                    {s.champion
                      ? `${s.champion.name} (${s.confidence}%)`
                      : s.isEmptySlot
                        ? 'Trống'
                        : `${s.confidence}%`}
                  </span>
                ))}
              </div>
            )}

            <details className="scanner-calib-details">
              <summary>
                <SlidersHorizontal size={11} aria-hidden="true" />
                <span>Căn chỉnh khung 5 ô Shop (nếu video YouTube có viền đen)</span>
              </summary>
              <div className="scanner-calib-grid">
                <label className="scanner-slider-field">
                  <span className="mono">Trái (X): {Math.round(shopRoi.left * 100)}%</span>
                  <input
                    type="range"
                    min={0.05}
                    max={0.45}
                    step={0.005}
                    value={shopRoi.left}
                    onChange={(e) => setShopRoi((p) => ({ ...p, left: Number(e.target.value) }))}
                  />
                </label>
                <label className="scanner-slider-field">
                  <span className="mono">Dọc (Y): {Math.round(shopRoi.top * 100)}%</span>
                  <input
                    type="range"
                    min={0.55}
                    max={0.92}
                    step={0.005}
                    value={shopRoi.top}
                    onChange={(e) => setShopRoi((p) => ({ ...p, top: Number(e.target.value) }))}
                  />
                </label>
                <label className="scanner-slider-field">
                  <span className="mono">Rộng: {Math.round(shopRoi.width * 100)}%</span>
                  <input
                    type="range"
                    min={0.3}
                    max={0.85}
                    step={0.005}
                    value={shopRoi.width}
                    onChange={(e) => setShopRoi((p) => ({ ...p, width: Number(e.target.value) }))}
                  />
                </label>
                <label className="scanner-slider-field">
                  <span className="mono">Cao: {Math.round(shopRoi.height * 100)}%</span>
                  <input
                    type="range"
                    min={0.06}
                    max={0.22}
                    step={0.004}
                    value={shopRoi.height}
                    onChange={(e) => setShopRoi((p) => ({ ...p, height: Number(e.target.value) }))}
                  />
                </label>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ marginTop: '6px' }}
                onClick={() => setShopRoi({ ...DEFAULT_TFT_SHOP_ROI })}
              >
                <RotateCcw size={11} aria-hidden="true" />
                <span>Mặc định 16:9 chuẩn TFT</span>
              </button>
            </details>
          </>
        )}

        {/* ============================================================
            MODE 2: LOCAL 3-AUGMENT SCANNER + RIOT-COMPLIANT SCORER (0đ)
           ============================================================ */}
        {mode === 'augments' && (
          <>
            <div className="scanner-toolbar">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleScanAugmentsFromScreen()}
                disabled={augIndexState === 'loading'}
                title="Chụp ngay màn hình chọn 3 Lõi Nâng Cấp (dùng chung luồng Chia sẻ màn hình)"
              >
                <Monitor size={12} aria-hidden="true" />
                <span>Quét 3 Lõi từ Màn Hình</span>
              </button>

              <button
                type="button"
                className="btn btn-sm"
                onClick={() => augUploadInputRef.current?.click()}
                disabled={augIndexState === 'loading'}
              >
                <ImagePlus size={12} aria-hidden="true" />
                <span>Quét Ảnh 3 Lõi</span>
              </button>
              <input
                ref={augUploadInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => void handleUploadAugmentFrame(e)}
              />

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void handleRunSimulatedAugmentTest()}
                disabled={augIndexState === 'loading'}
                title="Tạo khung hình chọn 3 Lõi Mùa 19 giả lập (Kinh tế + Chiến đấu + Vương Miện Cổ Điển) và chạy Local CV thật"
              >
                <Sparkles size={12} aria-hidden="true" />
                <span>Test Giả Lập 3 Lõi</span>
              </button>
            </div>

            <div className="panel-meta mono" style={{ fontSize: '11px' }}>
              {augIndexState === 'loading' ? (
                <span className="toolbar-group" style={{ gap: '5px' }}>
                  <Loader2 size={11} className="spin" aria-hidden="true" />
                  <span>
                    Đang lập chỉ mục 342 biểu tượng Lõi Data Dragon ({augIndexProgress.done}/{augIndexProgress.total})...
                  </span>
                </span>
              ) : augIndexState === 'ready' ? (
                <span>
                  ✓ Đã nạp {augBankRef.current.length} vector Lõi Set 19 (0đ API)
                  {lastAugScan
                    ? ` · Quét ${lastAugScan.durationMs}ms · Khớp ${lastAugScan.detectedAugments.length}/3 Lõi`
                    : ''}
                </span>
              ) : (
                <span>
                  Nhận diện biểu tượng 3 Lõi cục bộ từ 342 Lõi Data Dragon (0đ) và chấm độ hợp bàn theo Tộc/Hệ · Máu · Vòng.
                </span>
              )}
            </div>

            <div className={`scanner-preview-wrap ${hasAugPreview ? '' : 'is-hidden'}`}>
              <canvas ref={augPreviewCanvasRef} className="scanner-preview-canvas" />
            </div>

            {lastAugScan && lastAugScan.slots.length > 0 && (
              <div className="scanner-det-strip">
                {lastAugScan.slots.map((s) => (
                  <span
                    key={s.slotIndex}
                    className={`scanner-det-pill mono ${s.augment ? 'hit' : ''}`}
                    title={s.runnerUpName ? `Sát nút: ${s.runnerUpName}` : `Lõi #${s.slotIndex + 1}`}
                  >
                    Lõi {s.slotIndex + 1}:{' '}
                    {s.augment ? `${s.augment.name} (${s.confidence}%)` : `${s.confidence}%`}
                  </span>
                ))}
              </div>
            )}

            {/* Quick manual Augment search to test / adjust any 3 Augments */}
            <div className="aug-manual-search">
              <div className="meta-search-box" style={{ flex: 1 }}>
                <Search size={12} className="meta-search-icon" aria-hidden="true" />
                <input
                  className="field-input meta-search-input"
                  value={augSearch}
                  onChange={(e) => setAugSearch(e.target.value)}
                  placeholder="Hoặc gõ tên Lõi để so sánh tay (tối đa 3 Lõi)..."
                  aria-label="Tìm Lõi Nâng Cấp so sánh theo ngữ cảnh bàn"
                />
              </div>
              {selectedAugments.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setSelectedAugments([]);
                    setLastAugScan(null);
                  }}
                >
                  Xóa Lõi
                </button>
              )}
            </div>

            {filteredAugmentsForManualPick.length > 0 && (
              <div className="aug-pick-dropdown">
                {filteredAugmentsForManualPick.map((aug) => (
                  <button
                    key={aug.id}
                    type="button"
                    className="aug-pick-option"
                    onClick={() => handleToggleManualAugment(aug)}
                  >
                    <img src={aug.iconUrl} alt={aug.name} width={20} height={20} className="aug-mini-icon" />
                    <span className="aug-pick-name">{aug.name}</span>
                    <span className="panel-meta mono" style={{ fontSize: '10px', marginLeft: 'auto' }}>
                      {aug.rarity}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Riot-Compliant Contextual 3-Augment Ranking List */}
            {augmentRecommendations.length > 0 && (
              <div className="aug-rec-list">
                {augmentRecommendations.map((rec, idx) => (
                  <div
                    key={rec.augment.id}
                    className={`aug-rec-card ${idx === 0 ? 'top-pick' : ''}`}
                  >
                    <div className="aug-rec-head">
                      <img
                        src={rec.augment.iconUrl}
                        alt={rec.augment.name}
                        width={28}
                        height={28}
                        className="aug-rec-icon"
                      />
                      <div className="aug-rec-title-wrap">
                        <div className="aug-rec-title-row">
                          <strong>{rec.augment.name}</strong>
                          <span className={`aug-role-badge role-${rec.role}`}>{rec.roleLabelVi}</span>
                        </div>
                        <div className="panel-meta" style={{ fontSize: '11px' }}>
                          {rec.augment.description}
                        </div>
                      </div>
                      <div className="aug-rec-score-col">
                        <span className={`cockpit-badge mono ${idx === 0 ? 'accent' : ''}`}>
                          {rec.verdictTag}
                        </span>
                        <span className="mono panel-meta" style={{ fontSize: '10.5px' }}>
                          Hợp bàn {rec.fitScore}/100
                        </span>
                      </div>
                    </div>
                    <ul className="aug-rec-reasons">
                      {rec.reasons.map((r, rIdx) => (
                        <li key={rIdx}>{r}</li>
                      ))}
                    </ul>
                  </div>
                ))}
                <div className="panel-meta" style={{ fontSize: '10.5px' }}>
                  ✓ Tuân thủ Riot Commercial Policy: Chỉ xếp hạng theo ngữ cảnh bàn đấu ({stage} · {hp} HP · {gold}G · {activeTraits.length} hệ) — không hiển thị tỉ lệ thắng hay thứ hạng Lõi.
                </div>
              </div>
            )}

            <details className="scanner-calib-details">
              <summary>
                <SlidersHorizontal size={11} aria-hidden="true" />
                <span>Căn chỉnh tọa độ 3 ô Lõi Nâng Cấp (16:9)</span>
              </summary>
              <div className="scanner-calib-grid">
                <label className="scanner-slider-field">
                  <span className="mono">Vị trí dọc (Y): {Math.round(augRoi.iconTop * 100)}%</span>
                  <input
                    type="range"
                    min={0.18}
                    max={0.55}
                    step={0.005}
                    value={augRoi.iconTop}
                    onChange={(e) => setAugRoi((p) => ({ ...p, iconTop: Number(e.target.value) }))}
                  />
                </label>
                <label className="scanner-slider-field">
                  <span className="mono">Cỡ icon: {Math.round(augRoi.iconW * 1000) / 10}%</span>
                  <input
                    type="range"
                    min={0.05}
                    max={0.12}
                    step={0.002}
                    value={augRoi.iconW}
                    onChange={(e) => {
                      const w = Number(e.target.value);
                      setAugRoi((p) => ({ ...p, iconW: w, iconH: Math.round(w * (16 / 9) * 1000) / 1000 }));
                    }}
                  />
                </label>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ marginTop: '6px' }}
                onClick={() =>
                  setAugRoi({
                    ...DEFAULT_TFT_AUGMENT_ROI,
                    cardCentersX: [...DEFAULT_TFT_AUGMENT_ROI.cardCentersX],
                  })
                }
              >
                <RotateCcw size={11} aria-hidden="true" />
                <span>Mặc định 16:9 chuẩn 3 Lõi</span>
              </button>
            </details>
          </>
        )}

        {/* ============================================================
            MODE 3: AUTO-FILL 4×7 BOARD FROM SCREENSHOT (VISION AI JSON)
           ============================================================ */}
        {mode === 'board_ai' && (
          <>
            <div className="scanner-toolbar">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleScanBoardFromScreen()}
                disabled={boardScanning}
                title="Chụp 1 khung hình từ màn hình chia sẻ và trích xuất toàn bộ tướng trên sân 4×7, hàng chờ, mảnh đồ, Vàng & HP"
              >
                {boardScanning ? (
                  <Loader2 size={12} className="spin" aria-hidden="true" />
                ) : (
                  <Monitor size={12} aria-hidden="true" />
                )}
                <span>Chụp Màn Hình &amp; Tự điền</span>
              </button>

              <button
                type="button"
                className="btn btn-sm"
                onClick={() => boardUploadInputRef.current?.click()}
                disabled={boardScanning}
              >
                <ImagePlus size={12} aria-hidden="true" />
                <span>Tải Ảnh Bàn 4×7</span>
              </button>
              <input
                ref={boardUploadInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={handleUploadBoardFrame}
              />

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void handleTestBoardApiEndpoint()}
                disabled={boardScanning}
                title="Gửi 1 khung hình kiểm tra qua API POST /api/my-board/scan-board"
              >
                <Sparkles size={12} aria-hidden="true" />
                <span>Kiểm tra API Quét Bàn</span>
              </button>
            </div>

            <div className="panel-meta" style={{ fontSize: '11px' }}>
              Đọc ảnh 3D toàn bàn (tướng + cấp sao + trang bị trên sân 4×7, Hàng chờ, Mảnh đồ rời, Vàng &amp; Máu) thành JSON chuẩn Data Dragon — tiết kiệm thao tác đặt từng ô. Chụp lúc đầu vòng khi tướng đứng yên cho độ chính xác cao nhất.
            </div>

            {boardPreviewUrl && (
              <div className="scanner-preview-wrap">
                <img
                  src={boardPreviewUrl}
                  alt="Ảnh chụp bàn đấu gửi Vision AI"
                  className="scanner-preview-canvas"
                  style={{ maxHeight: '140px', objectFit: 'cover' }}
                />
              </div>
            )}

            {boardScanResult && (
              <div className={`scan-board-preview-card ${boardScanResult.detected ? 'ready' : ''}`}>
                <div className="cockpit-sec-head">
                  <strong style={{ fontSize: '12px' }}>
                    {boardScanResult.detected
                      ? `✓ Đọc thành công (${boardScanResult.board.length} sân · ${boardScanResult.bench.length} Bench · ${boardScanResult.looseComponents.length} mảnh)`
                      : boardScanResult.requiresVisionKey
                        ? 'Cần khóa Vision AI để đọc bàn 3D'
                        : 'Chưa đọc được tướng trên bàn'}
                  </strong>
                  <span className="panel-meta mono" style={{ fontSize: '10.5px' }}>
                    {boardScanResult.providerUsed}
                  </span>
                </div>

                <p className="panel-meta" style={{ fontSize: '11.5px', margin: '4px 0 0' }}>
                  {boardScanResult.confidenceNote}
                </p>

                {boardScanResult.detected && (
                  <>
                    <div className="scanner-det-strip" style={{ marginTop: '6px' }}>
                      {boardScanResult.stage && (
                        <span className="scanner-det-pill mono">Vòng {boardScanResult.stage}</span>
                      )}
                      {typeof boardScanResult.level === 'number' && (
                        <span className="scanner-det-pill mono">Lv{boardScanResult.level}</span>
                      )}
                      {typeof boardScanResult.gold === 'number' && (
                        <span className="scanner-det-pill mono">{boardScanResult.gold}G</span>
                      )}
                      {typeof boardScanResult.hp === 'number' && (
                        <span className="scanner-det-pill mono">{boardScanResult.hp} HP</span>
                      )}
                      {boardScanResult.board.map((u, idx) => (
                        <span key={`${u.unitName}-${idx}`} className="scanner-det-pill hit mono">
                          {u.unitName} {u.stars}★ (H{u.row + 1}.{u.col + 1})
                        </span>
                      ))}
                    </div>

                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ marginTop: '8px' }}
                      onClick={() => onApplyScannedBoard(boardScanResult)}
                    >
                      <Check size={12} aria-hidden="true" />
                      <span>Áp dụng lên Bàn 4×7 ngay</span>
                    </button>
                  </>
                )}
              </div>
            )}

            <details className="scanner-calib-details" open={Boolean(boardScanResult?.requiresVisionKey)}>
              <summary>
                <KeyRound size={11} aria-hidden="true" />
                <span>Khóa Vision AI tạm trong phiên (tùy chọn: DeepSeek sk-... hoặc Gemini AIza...)</span>
              </summary>
              <div style={{ marginTop: '6px' }}>
                <input
                  type="password"
                  className="field-input"
                  value={visionSessionKey}
                  onChange={(e) => setVisionSessionKey(e.target.value)}
                  placeholder="Dán sk-... (DeepSeek) hoặc AIza... (Gemini) — chỉ giữ trong RAM trình duyệt"
                  aria-label="Khóa Vision AI tạm trong phiên"
                />
              </div>
            </details>
          </>
        )}
      </div>
    </details>
  );
}
