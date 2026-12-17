import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ImagePlus,
  Loader2,
  Monitor,
  MonitorOff,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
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
import type { CatalogPayload } from '../types/api';

interface LocalShopScannerPanelProps {
  catalog: CatalogPayload | null;
  onDetectedShopUnits: (names: string[]) => void;
  onNotify: (msg: string) => void;
}

export function LocalShopScannerPanel({
  catalog,
  onDetectedShopUnits,
  onNotify,
}: LocalShopScannerPanelProps) {
  const [roi, setRoi] = useState<ShopRoiConfig>(() => loadSavedShopRoi());
  const [autoApply, setAutoApply] = useState(true);
  const [indexingState, setIndexingState] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [indexProgress, setIndexProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });

  const [scanningLive, setScanningLive] = useState(false);
  const [hasPreview, setHasPreview] = useState(false);
  const [lastResult, setLastResult] = useState<LocalShopScanResult | null>(null);

  const bankRef = useRef<PortraitFeatureEntry[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticSourceRef = useRef<HTMLImageElement | HTMLCanvasElement | null>(null);
  const prevHashRef = useRef<Uint8Array | null>(null);
  const lastAppliedSigRef = useRef<string>('');
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const stopLiveScan = useCallback(() => {
    if (streamRef.current) {
      for (const t of streamRef.current.getTracks()) t.stop();
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanningLive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopLiveScan();
    };
  }, [stopLiveScan]);

  useEffect(() => {
    saveShopRoi(roi);
  }, [roi]);

  const ensureFeatureBank = useCallback(async (): Promise<PortraitFeatureEntry[]> => {
    const champs = catalog?.champions ?? [];
    if (champs.length === 0) {
      onNotify('Danh mục 94 tướng Data Dragon đang tải — chờ 1 giây rồi thử lại.');
      return [];
    }
    if (bankRef.current.length >= champs.length - 5 && bankRef.current.length > 0) {
      return bankRef.current;
    }
    setIndexingState('loading');
    const bank = await buildDataDragonFeatureBank(
      champs,
      catalog?.ddragonVersion || '16.24.1',
      (done, total) => setIndexProgress({ done, total })
    );
    bankRef.current = bank;
    setIndexingState(bank.length > 0 ? 'ready' : 'idle');
    if (bank.length === 0) {
      onNotify('Không nạp được vector ảnh tướng từ Data Dragon (kiểm tra kết nối mạng).');
    }
    return bank;
  }, [catalog, onNotify]);

  const runScanOnSource = useCallback(
    (
      source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
      activeRoi: ShopRoiConfig,
      forceScan: boolean
    ) => {
      const bank = bankRef.current;
      if (bank.length === 0) return;

      const { result, nextStripHash } = scanShopSlotsFromCanvasSource({
        source,
        bank,
        roi: activeRoi,
        prevStripHash: prevHashRef.current,
        forceScan,
        minConfidence: 54,
        previewCanvas: previewCanvasRef.current,
      });
      prevHashRef.current = nextStripHash;
      setHasPreview(true);

      if (!result.skippedByFrameDiff) {
        setLastResult(result);
        if (autoApply && result.detectedNames.length > 0) {
          const sig = result.detectedNames.join('|');
          if (forceScan || sig !== lastAppliedSigRef.current) {
            lastAppliedSigRef.current = sig;
            onDetectedShopUnits(result.detectedNames.slice(0, 5));
          }
        }
      }
    },
    [autoApply, onDetectedShopUnits]
  );

  // Live 1 FPS polling loop with Frame-Diff gating (< 1% CPU when idle!)
  useEffect(() => {
    if (!scanningLive) return;
    const id = window.setInterval(() => {
      if (videoRef.current && videoRef.current.readyState >= 2) {
        runScanOnSource(videoRef.current, roi, false);
      }
    }, 900);
    return () => window.clearInterval(id);
  }, [scanningLive, roi, runScanOnSource]);

  // Re-run instant scan on static uploaded / simulated frame whenever user adjusts ROI sliders
  useEffect(() => {
    if (!scanningLive && staticSourceRef.current && bankRef.current.length > 0) {
      runScanOnSource(staticSourceRef.current, roi, true);
    }
  }, [roi, scanningLive, runScanOnSource]);

  const handleToggleLiveScreenScan = async () => {
    if (scanningLive) {
      stopLiveScan();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      onNotify('Trình duyệt không hỗ trợ chia sẻ màn hình (getDisplayMedia).');
      return;
    }
    const bank = await ensureFeatureBank();
    if (bank.length === 0) return;

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 2, max: 5 } },
        audio: false,
      });
      streamRef.current = stream;
      staticSourceRef.current = null;
      prevHashRef.current = null;
      lastAppliedSigRef.current = '';
      setScanningLive(true);
      stream.getVideoTracks()[0]?.addEventListener('ended', stopLiveScan);

      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current
            .play()
            .then(() => {
              window.setTimeout(() => {
                if (videoRef.current && videoRef.current.readyState >= 2) {
                  runScanOnSource(videoRef.current, roi, true);
                }
              }, 220);
            })
            .catch(() => {});
        }
      }, 60);
    } catch {
      onNotify('Đã hủy chọn cửa sổ quét màn hình.');
    }
  };

  const handleUploadFrame = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    stopLiveScan();
    const bank = await ensureFeatureBank();
    if (bank.length === 0) return;

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      staticSourceRef.current = img;
      prevHashRef.current = null;
      runScanOnSource(img, roi, true);
      URL.revokeObjectURL(url);
      onNotify(`Đã quét Local CV ảnh "${file.name}" — kéo thanh căn khung nếu ảnh có viền đen.`);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      onNotify('Không đọc được ảnh chụp màn hình.');
    };
    img.src = url;
  };

  const handleRunSyntheticTest = async () => {
    stopLiveScan();
    const bank = await ensureFeatureBank();
    if (bank.length === 0) return;

    const champs = catalog?.champions ?? [];
    const testLineup = ['Gnar', 'Gnar', 'Gnar', 'Annie', 'Lulu'];
    const simCanvas = await renderSimulatedTftShopFrame(champs, testLineup, roi);
    staticSourceRef.current = simCanvas;
    prevHashRef.current = null;
    runScanOnSource(simCanvas, roi, true);
    onNotify('Đã quét khung hình 16:9 giả lập bằng Local Vision (528-dim Cosine, 0đ API)!');
  };

  const updateRoi = (key: keyof ShopRoiConfig, value: number) => {
    setRoi((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <details className="cockpit-disclosure scanner-disclosure">
      <summary>
        <Camera size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} aria-hidden="true" />
        <span>Quét 5 ô Shop tự động — Local Vision (0đ · Luyện tập / VOD)</span>
        {scanningLive && <span className="live-dot-pulse" aria-label="Đang quét trực tiếp" />}
        {!scanningLive && lastResult && lastResult.detectedNames.length > 0 && (
          <span className="cockpit-badge mono">{lastResult.durationMs}ms</span>
        )}
      </summary>

      <div className="cockpit-disclosure-body">
        <div className="scanner-toolbar">
          <button
            type="button"
            className={`btn btn-sm ${scanningLive ? 'btn-primary' : ''}`}
            onClick={() => void handleToggleLiveScreenScan()}
            disabled={indexingState === 'loading'}
            title="Chia sẻ cửa sổ ĐTCL (Đấu Máy/Đấu Thường) hoặc video YouTube TFT 16:9 để tự quét 5 ô Shop mỗi giây"
          >
            {scanningLive ? (
              <>
                <MonitorOff size={12} aria-hidden="true" />
                <span>Dừng quét</span>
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
            onClick={() => uploadInputRef.current?.click()}
            disabled={indexingState === 'loading'}
            title="Tải ảnh chụp màn hình TFT 16:9 lên để quét Local 5 ô Shop"
          >
            <ImagePlus size={12} aria-hidden="true" />
            <span>Quét Ảnh</span>
          </button>
          <input
            ref={uploadInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            onChange={(e) => void handleUploadFrame(e)}
          />

          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void handleRunSyntheticTest()}
            disabled={indexingState === 'loading'}
            title="Tạo khung hình TFT 16:9 giả lập (3× Gnar + Annie + Lulu) và chạy bộ nhận diện pixel thật ngay lập tức"
          >
            <Sparkles size={12} aria-hidden="true" />
            <span>Test Giả Lập (3× Gnar)</span>
          </button>

          <label className="scanner-auto-check">
            <input
              type="checkbox"
              checked={autoApply}
              onChange={(e) => setAutoApply(e.target.checked)}
            />
            <span>Tự điền Shop</span>
          </label>
        </div>

        {/* Hidden live video sink for screen share */}
        <video ref={videoRef} muted playsInline className="sr-only" />

        {/* Indexing / Engine Status Line */}
        <div className="panel-meta mono" style={{ fontSize: '11px' }}>
          {indexingState === 'loading' ? (
            <span className="toolbar-group" style={{ gap: '5px' }}>
              <Loader2 size={11} className="spin" aria-hidden="true" />
              <span>
                Đang lập chỉ mục vector Data Dragon ({indexProgress.done}/{indexProgress.total})...
              </span>
            </span>
          ) : indexingState === 'ready' ? (
            <span>
              ✓ Đã nạp {bankRef.current.length} vector Data Dragon (528-dim Cosine · 0đ API)
              {lastResult
                ? ` · Quét ${lastResult.durationMs}ms · Khớp ${lastResult.detectedNames.length}/5 ô`
                : ''}
            </span>
          ) : (
            <span>
              Chạy 100% cục bộ trên trình duyệt (Canvas Feature Matching · Frame-Diff tiết kiệm CPU). Dành cho Đấu Thường / Đấu Máy / VOD YouTube.
            </span>
          )}
        </div>

        {/* Visual ROI Preview Canvas (shows the 5 golden/green detection boxes!) */}
        <div className={`scanner-preview-wrap ${hasPreview ? '' : 'is-hidden'}`}>
          <canvas ref={previewCanvasRef} className="scanner-preview-canvas" />
        </div>

        {/* Detected Slot Confidence Strip */}
        {lastResult && lastResult.slots.length > 0 && (
          <div className="scanner-det-strip">
            {lastResult.slots.map((s) => (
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

        {/* Collapsible 16:9 ROI Calibration Sliders */}
        <details className="scanner-calib-details">
          <summary>
            <SlidersHorizontal size={11} aria-hidden="true" />
            <span>Căn chỉnh khung 5 ô Shop (nếu video YouTube có viền đen)</span>
          </summary>
          <div className="scanner-calib-grid">
            <label className="scanner-slider-field">
              <span className="mono">Trái (X): {Math.round(roi.left * 100)}%</span>
              <input
                type="range"
                min={0.05}
                max={0.45}
                step={0.005}
                value={roi.left}
                onChange={(e) => updateRoi('left', Number(e.target.value))}
              />
            </label>
            <label className="scanner-slider-field">
              <span className="mono">Dọc (Y): {Math.round(roi.top * 100)}%</span>
              <input
                type="range"
                min={0.55}
                max={0.92}
                step={0.005}
                value={roi.top}
                onChange={(e) => updateRoi('top', Number(e.target.value))}
              />
            </label>
            <label className="scanner-slider-field">
              <span className="mono">Rộng: {Math.round(roi.width * 100)}%</span>
              <input
                type="range"
                min={0.3}
                max={0.85}
                step={0.005}
                value={roi.width}
                onChange={(e) => updateRoi('width', Number(e.target.value))}
              />
            </label>
            <label className="scanner-slider-field">
              <span className="mono">Cao: {Math.round(roi.height * 100)}%</span>
              <input
                type="range"
                min={0.06}
                max={0.22}
                step={0.004}
                value={roi.height}
                onChange={(e) => updateRoi('height', Number(e.target.value))}
              />
            </label>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ marginTop: '6px' }}
            onClick={() => setRoi({ ...DEFAULT_TFT_SHOP_ROI })}
          >
            <RotateCcw size={11} aria-hidden="true" />
            <span>Mặc định 16:9 chuẩn TFT</span>
          </button>
        </details>
      </div>
    </details>
  );
}
