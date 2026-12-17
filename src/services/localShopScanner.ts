import type { ChampionAsset } from '../types/api';

export interface ShopRoiConfig {
  left: number; // 0..1 fraction of frame width
  top: number; // 0..1 fraction of frame height
  width: number; // 0..1 fraction of frame width
  height: number; // 0..1 fraction of frame height
  artBottomTrim: number; // fraction trimmed from bottom of each card (removes dark name/cost strip)
}

export interface PortraitFeatureEntry {
  champion: ChampionAsset;
  colorVec: Float32Array; // 12x12x3 = 432-dim zero-mean L2-normalized RGB spatial grid
  edgeVec: Float32Array; // 8x8 = 64-dim L2-normalized Sobel edge grid
  histVec: Float32Array; // 32-dim L2-normalized hue/saturation color histogram
}

export interface ShopSlotDetection {
  slotIndex: number; // 0..4
  champion: ChampionAsset | null;
  confidence: number; // 0..100
  runnerUpName?: string;
  isEmptySlot: boolean;
}

export interface LocalShopScanResult {
  slots: ShopSlotDetection[];
  detectedNames: string[];
  durationMs: number;
  skippedByFrameDiff: boolean;
  frameDiffScore: number;
}

export const SHOP_ROI_STORAGE_KEY = 'tactician-desk-shop-roi-v1';

// Standard 16:9 TFT HUD Shop coordinates (calibrated for 1920x1080 / 1280x720 / 2560x1440)
export const DEFAULT_TFT_SHOP_ROI: ShopRoiConfig = {
  left: 0.246,
  top: 0.855,
  width: 0.515,
  height: 0.118,
  artBottomTrim: 0.24,
};

export function loadSavedShopRoi(): ShopRoiConfig {
  try {
    const raw = window.localStorage.getItem(SHOP_ROI_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TFT_SHOP_ROI };
    const parsed = JSON.parse(raw) as Partial<ShopRoiConfig>;
    return {
      left: typeof parsed.left === 'number' ? Math.max(0, Math.min(0.8, parsed.left)) : DEFAULT_TFT_SHOP_ROI.left,
      top: typeof parsed.top === 'number' ? Math.max(0.1, Math.min(0.95, parsed.top)) : DEFAULT_TFT_SHOP_ROI.top,
      width: typeof parsed.width === 'number' ? Math.max(0.2, Math.min(0.95, parsed.width)) : DEFAULT_TFT_SHOP_ROI.width,
      height: typeof parsed.height === 'number' ? Math.max(0.05, Math.min(0.35, parsed.height)) : DEFAULT_TFT_SHOP_ROI.height,
      artBottomTrim:
        typeof parsed.artBottomTrim === 'number'
          ? Math.max(0, Math.min(0.45, parsed.artBottomTrim))
          : DEFAULT_TFT_SHOP_ROI.artBottomTrim,
    };
  } catch {
    return { ...DEFAULT_TFT_SHOP_ROI };
  }
}

export function saveShopRoi(roi: ShopRoiConfig): void {
  try {
    window.localStorage.setItem(SHOP_ROI_STORAGE_KEY, JSON.stringify(roi));
  } catch {
    // Ignore storage errors
  }
}

function l2Normalize(vec: Float32Array): Float32Array {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) sumSq += vec[i] * vec[i];
  const norm = Math.sqrt(sumSq) || 1;
  for (let i = 0; i < vec.length; i++) vec[i] /= norm;
  return vec;
}

function dotProduct(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

/**
 * Extracts a brightness-invariant, multi-cue 528-dim descriptor directly from an RGBA pixel grid.
 * Pure math (works in both browser Canvas and Node unit tests with zero external dependencies).
 * Expected input: width x height RGBA Uint8ClampedArray (recommended 16x16 or 24x24).
 */
export function extractPortraitDescriptorFromRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): {
  colorVec: Float32Array;
  edgeVec: Float32Array;
  histVec: Float32Array;
  lumaStdDev: number;
} {
  // Helper to sample bilinear/nearest RGB at normalized (u, v) in [0, 1)
  const sampleRgb = (u: number, v: number): [number, number, number] => {
    const x = Math.max(0, Math.min(width - 1, Math.floor(u * width)));
    const y = Math.max(0, Math.min(height - 1, Math.floor(v * height)));
    const idx = (y * width + x) * 4;
    return [rgba[idx] ?? 0, rgba[idx + 1] ?? 0, rgba[idx + 2] ?? 0];
  };

  // 1. 12x12 Spatial RGB Grid (432-dim), zero-mean per channel for brightness invariance!
  const G = 12;
  const colorVec = new Float32Array(G * G * 3);
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let lumaSum = 0;
  let lumaSqSum = 0;
  const nPixels = G * G;

  const histVec = new Float32Array(32); // 24 hue bins + 8 saturation/luma bins

  for (let gy = 0; gy < G; gy++) {
    for (let gx = 0; gx < G; gx++) {
      // Slight 6% inner margin trims cost border frames cleanly
      const u = 0.06 + ((gx + 0.5) / G) * 0.88;
      const v = 0.06 + ((gy + 0.5) / G) * 0.88;
      const [r, g, b] = sampleRgb(u, v);
      const base = (gy * G + gx) * 3;
      colorVec[base] = r;
      colorVec[base + 1] = g;
      colorVec[base + 2] = b;
      sumR += r;
      sumG += g;
      sumB += b;

      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      lumaSum += luma;
      lumaSqSum += luma * luma;

      // Hue-Chroma histogram contribution
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const delta = maxC - minC;
      if (delta > 16) {
        let hue = 0;
        if (maxC === r) hue = ((g - b) / delta) % 6;
        else if (maxC === g) hue = (b - r) / delta + 2;
        else hue = (r - g) / delta + 4;
        if (hue < 0) hue += 6;
        const bin = Math.min(23, Math.floor((hue / 6) * 24));
        histVec[bin] += delta / 255;
      }
      const lumaBin = 24 + Math.min(7, Math.floor((luma / 256) * 8));
      histVec[lumaBin] += 0.35;
    }
  }

  const meanR = sumR / nPixels;
  const meanG = sumG / nPixels;
  const meanB = sumB / nPixels;
  for (let i = 0; i < nPixels; i++) {
    colorVec[i * 3] -= meanR;
    colorVec[i * 3 + 1] -= meanG;
    colorVec[i * 3 + 2] -= meanB;
  }
  l2Normalize(colorVec);
  l2Normalize(histVec);

  const lumaMean = lumaSum / nPixels;
  const lumaVar = Math.max(0, lumaSqSum / nPixels - lumaMean * lumaMean);
  const lumaStdDev = Math.sqrt(lumaVar);

  // 2. 8x8 Sobel Edge Magnitude Grid (64-dim) for facial/silhouette structure invariance
  const E = 8;
  const lumaGrid = new Float32Array((E + 2) * (E + 2));
  for (let y = 0; y < E + 2; y++) {
    for (let x = 0; x < E + 2; x++) {
      const u = 0.05 + ((x + 0.5) / (E + 2)) * 0.9;
      const v = 0.05 + ((y + 0.5) / (E + 2)) * 0.9;
      const [r, g, b] = sampleRgb(u, v);
      lumaGrid[y * (E + 2) + x] = 0.299 * r + 0.587 * g + 0.114 * b;
    }
  }

  const edgeVec = new Float32Array(E * E);
  const stride = E + 2;
  for (let y = 0; y < E; y++) {
    for (let x = 0; x < E; x++) {
      const cy = y + 1;
      const cx = x + 1;
      const gxVal =
        -lumaGrid[(cy - 1) * stride + (cx - 1)] +
        lumaGrid[(cy - 1) * stride + (cx + 1)] -
        2 * lumaGrid[cy * stride + (cx - 1)] +
        2 * lumaGrid[cy * stride + (cx + 1)] -
        lumaGrid[(cy + 1) * stride + (cx - 1)] +
        lumaGrid[(cy + 1) * stride + (cx + 1)];
      const gyVal =
        -lumaGrid[(cy - 1) * stride + (cx - 1)] -
        2 * lumaGrid[(cy - 1) * stride + cx] -
        lumaGrid[(cy - 1) * stride + (cx + 1)] +
        lumaGrid[(cy + 1) * stride + (cx - 1)] +
        2 * lumaGrid[(cy + 1) * stride + cx] +
        lumaGrid[(cy + 1) * stride + (cx + 1)];
      edgeVec[y * E + x] = Math.hypot(gxVal, gyVal);
    }
  }
  l2Normalize(edgeVec);

  return { colorVec, edgeVec, histVec, lumaStdDev };
}

export function matchPortraitDescriptor(
  query: { colorVec: Float32Array; edgeVec: Float32Array; histVec: Float32Array; lumaStdDev: number },
  bank: PortraitFeatureEntry[],
  minConfidence = 56
): { champion: ChampionAsset | null; confidence: number; runnerUpName?: string; isEmptySlot: boolean } {
  // Very low luminance variance => bought/dark empty shop slot
  if (query.lumaStdDev < 11) {
    return { champion: null, confidence: 0, isEmptySlot: true };
  }

  let bestScore = -1;
  let secondScore = -1;
  let bestChamp: ChampionAsset | null = null;
  let secondChamp: ChampionAsset | null = null;

  for (const entry of bank) {
    const colorSim = dotProduct(query.colorVec, entry.colorVec);
    const edgeSim = dotProduct(query.edgeVec, entry.edgeVec);
    const histSim = dotProduct(query.histVec, entry.histVec);
    const score = 0.62 * colorSim + 0.22 * edgeSim + 0.16 * histSim;

    if (score > bestScore) {
      secondScore = bestScore;
      secondChamp = bestChamp;
      bestScore = score;
      bestChamp = entry.champion;
    } else if (score > secondScore) {
      secondScore = score;
      secondChamp = entry.champion;
    }
  }

  const confidence = Math.max(0, Math.min(100, Math.round(bestScore * 100)));
  if (!bestChamp || confidence < minConfidence) {
    return {
      champion: null,
      confidence,
      runnerUpName: bestChamp?.name,
      isEmptySlot: false,
    };
  }

  return {
    champion: bestChamp,
    confidence,
    runnerUpName: secondChamp?.name,
    isEmptySlot: false,
  };
}

/**
 * Tiny 32x6 grayscale Frame-Diff hash to skip redundant CV passes when the screen hasn't changed.
 */
export function computeFrameDiffScore(
  prevHash: Uint8Array | null,
  nextHash: Uint8Array
): number {
  if (!prevHash || prevHash.length !== nextHash.length) return 999;
  let diff = 0;
  for (let i = 0; i < nextHash.length; i++) {
    diff += Math.abs(nextHash[i] - prevHash[i]);
  }
  return diff / nextHash.length;
}

// ============================================================
// Browser Canvas Runtime Helpers (Indexed Feature Bank & Live Scan)
// ============================================================

let cachedBankVersion = '';
let cachedBank: PortraitFeatureEntry[] = [];

function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function buildDataDragonFeatureBank(
  champions: ChampionAsset[],
  versionKey: string,
  onProgress?: (done: number, total: number) => void
): Promise<PortraitFeatureEntry[]> {
  if (cachedBank.length > 0 && cachedBankVersion === versionKey && cachedBank.length >= champions.length - 5) {
    onProgress?.(cachedBank.length, champions.length);
    return cachedBank;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 24;
  canvas.height = 24;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  const entries: PortraitFeatureEntry[] = [];
  const total = champions.length;
  let done = 0;

  // Batch parallel loads (12 at a time) for snappy ~350ms total indexing
  const batchSize = 12;
  for (let i = 0; i < total; i += batchSize) {
    const batch = champions.slice(i, i + batchSize);
    const loaded = await Promise.all(
      batch.map(async (champ) => {
        const img = await loadCorsImage(champ.iconUrl);
        done++;
        onProgress?.(done, total);
        return { champ, img };
      })
    );

    for (const { champ, img } of loaded) {
      if (!img) continue;
      try {
        ctx.clearRect(0, 0, 24, 24);
        // TFT Data Dragon portraits are 1:1 or slightly landscape; crop top-center art matching shop card framing
        const sw = img.naturalWidth || img.width;
        const sh = img.naturalHeight || img.height;
        const cropW = Math.min(sw, sh * 1.15);
        const cropX = Math.max(0, (sw - cropW) / 2);
        ctx.drawImage(img, cropX, 0, cropW, sh, 0, 0, 24, 24);
        const imgData = ctx.getImageData(0, 0, 24, 24);
        const desc = extractPortraitDescriptorFromRgba(imgData.data, 24, 24);
        entries.push({
          champion: champ,
          colorVec: desc.colorVec,
          edgeVec: desc.edgeVec,
          histVec: desc.histVec,
        });
      } catch {
        // Ignore single image failure if CORS blocked
      }
    }
  }

  if (entries.length > 0) {
    cachedBank = entries;
    cachedBankVersion = versionKey;
  }
  return entries;
}

export function getShopSlotRects(
  frameW: number,
  frameH: number,
  roi: ShopRoiConfig
): Array<{ x: number; y: number; w: number; h: number; artH: number }> {
  const rx = roi.left * frameW;
  const ry = roi.top * frameH;
  const rw = roi.width * frameW;
  const rh = roi.height * frameH;
  const gap = rw * 0.014;
  const slotW = (rw - gap * 4) / 5;
  const artH = rh * (1 - roi.artBottomTrim);

  return Array.from({ length: 5 }).map((_, i) => ({
    x: rx + i * (slotW + gap),
    y: ry,
    w: slotW,
    h: rh,
    artH,
  }));
}

export function scanShopSlotsFromCanvasSource(params: {
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
  bank: PortraitFeatureEntry[];
  roi: ShopRoiConfig;
  prevStripHash?: Uint8Array | null;
  forceScan?: boolean;
  minConfidence?: number;
  previewCanvas?: HTMLCanvasElement | null;
}): { result: LocalShopScanResult; nextStripHash: Uint8Array | null } {
  const { source, bank, roi, prevStripHash = null, forceScan = false, minConfidence = 55, previewCanvas } = params;
  const t0 = performance.now();

  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;

  if (!srcW || !srcH || bank.length === 0) {
    return {
      result: {
        slots: [],
        detectedNames: [],
        durationMs: 0,
        skippedByFrameDiff: false,
        frameDiffScore: 0,
      },
      nextStripHash: prevStripHash,
    };
  }

  // Step 1: Tiny 32x6 Frame-Diff hash over Shop ROI (< 0.5ms!)
  const hashCanvas = document.createElement('canvas');
  hashCanvas.width = 32;
  hashCanvas.height = 6;
  const hashCtx = hashCanvas.getContext('2d', { willReadFrequently: true });
  let nextStripHash: Uint8Array | null = null;
  let diffScore = 999;

  if (hashCtx) {
    hashCtx.drawImage(
      source,
      roi.left * srcW,
      roi.top * srcH,
      roi.width * srcW,
      roi.height * srcH,
      0,
      0,
      32,
      6
    );
    const data = hashCtx.getImageData(0, 0, 32, 6).data;
    nextStripHash = new Uint8Array(32 * 6);
    for (let i = 0; i < 32 * 6; i++) {
      nextStripHash[i] = Math.round(
        0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
      );
    }
    diffScore = computeFrameDiffScore(prevStripHash, nextStripHash);
  }

  const slotRects = getShopSlotRects(srcW, srcH, roi);

  if (!forceScan && prevStripHash && diffScore < 2.2) {
    return {
      result: {
        slots: [],
        detectedNames: [],
        durationMs: Math.round((performance.now() - t0) * 10) / 10,
        skippedByFrameDiff: true,
        frameDiffScore: Math.round(diffScore * 10) / 10,
      },
      nextStripHash,
    };
  }

  // Step 2: Crop & match all 5 Shop Slots at 24x24
  const workCanvas = document.createElement('canvas');
  workCanvas.width = 24;
  workCanvas.height = 24;
  const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });

  const slots: ShopSlotDetection[] = [];
  if (workCtx) {
    for (let i = 0; i < slotRects.length; i++) {
      const r = slotRects[i];
      workCtx.clearRect(0, 0, 24, 24);
      workCtx.drawImage(source, r.x, r.y, r.w, r.artH, 0, 0, 24, 24);
      const rgba = workCtx.getImageData(0, 0, 24, 24).data;
      const desc = extractPortraitDescriptorFromRgba(rgba, 24, 24);
      const hit = matchPortraitDescriptor(desc, bank, minConfidence);
      slots.push({
        slotIndex: i,
        champion: hit.champion,
        confidence: hit.confidence,
        runnerUpName: hit.runnerUpName,
        isEmptySlot: hit.isEmptySlot,
      });
    }
  }

  // Step 3: Draw live visual preview canvas with 5 golden ROI boxes + detected names
  if (previewCanvas) {
    const pw = 480;
    const ph = Math.max(180, Math.round((pw * srcH) / srcW));
    if (previewCanvas.width !== pw || previewCanvas.height !== ph) {
      previewCanvas.width = pw;
      previewCanvas.height = ph;
    }
    const pCtx = previewCanvas.getContext('2d');
    if (pCtx) {
      pCtx.drawImage(source, 0, 0, pw, ph);
      // Slight dim above Shop ROI so the 5 detection boxes pop clearly
      pCtx.fillStyle = 'rgba(8, 11, 18, 0.32)';
      pCtx.fillRect(0, 0, pw, roi.top * ph);

      const scaleX = pw / srcW;
      const scaleY = ph / srcH;
      pCtx.lineWidth = 1.8;
      pCtx.font = 'bold 10px Inter, system-ui, sans-serif';

      for (let i = 0; i < slotRects.length; i++) {
        const r = slotRects[i];
        const det = slots[i];
        const x = r.x * scaleX;
        const y = r.y * scaleY;
        const w = r.w * scaleX;
        const h = r.h * scaleY;

        pCtx.strokeStyle = det?.champion ? '#2ecc71' : '#c9a24d';
        pCtx.strokeRect(x, y, w, h);

        const label = det?.champion
          ? `${det.champion.name} ${det.confidence}%`
          : det?.isEmptySlot
            ? 'Trống'
            : `#${i + 1}`;
        pCtx.fillStyle = 'rgba(10, 14, 22, 0.88)';
        pCtx.fillRect(x, Math.max(0, y - 14), w, 14);
        pCtx.fillStyle = det?.champion ? '#4ade80' : '#e6c87a';
        pCtx.fillText(label, x + 3, Math.max(10, y - 4), w - 6);
      }
    }
  }

  const detectedNames = slots
    .filter((s) => Boolean(s.champion))
    .map((s) => s.champion!.name);

  return {
    result: {
      slots,
      detectedNames,
      durationMs: Math.round((performance.now() - t0) * 10) / 10,
      skippedByFrameDiff: false,
      frameDiffScore: Math.round(diffScore * 10) / 10,
    },
    nextStripHash,
  };
}

/**
 * Generates a realistic 16:9 simulated TFT Shop HUD frame on an offscreen canvas
 * using real Riot Data Dragon portraits (with realistic bottom name strips & slight gamma jitter)
 * so users can test the real pixel-level CV pipeline in 1 click without launching TFT.
 */
export async function renderSimulatedTftShopFrame(
  champions: ChampionAsset[],
  targetNames: string[],
  roi: ShopRoiConfig = DEFAULT_TFT_SHOP_ROI
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Dark TFT Arena background
  const grad = ctx.createLinearGradient(0, 0, 0, 540);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(0.75, '#1e293b');
  grad.addColorStop(1, '#090d16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 960, 540);

  // Subtle hex grid lines to mimic game arena
  ctx.fillStyle = 'rgba(201, 162, 77, 0.14)';
  ctx.font = 'bold 15px Inter, system-ui, sans-serif';
  ctx.fillText('SIMULATED TFT 16:9 HUD FRAME (LOCAL CV PIXEL TEST)', 24, 34);

  // Shop Tray backdrop
  ctx.fillStyle = '#0b101b';
  ctx.fillRect(roi.left * 960 - 8, roi.top * 540 - 6, roi.width * 960 + 16, roi.height * 540 + 12);

  const rects = getShopSlotRects(960, 540, roi);

  for (let i = 0; i < 5; i++) {
    const wanted = targetNames[i];
    const r = rects[i];
    if (!wanted) {
      ctx.fillStyle = '#111622';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      continue;
    }

    const champ =
      champions.find((c) => c.name.toLowerCase() === wanted.toLowerCase()) ?? champions[i];
    if (!champ) continue;

    const img = await loadCorsImage(champ.iconUrl);
    if (img) {
      const sw = img.naturalWidth || img.width;
      const sh = img.naturalHeight || img.height;
      const cropW = Math.min(sw, sh * 1.15);
      const cropX = Math.max(0, (sw - cropW) / 2);
      // Slight realistic video compression/brightness variation
      ctx.filter = 'brightness(0.94) contrast(1.04)';
      ctx.drawImage(img, cropX, 0, cropW, sh, r.x, r.y, r.w, r.artH);
      ctx.filter = 'none';
    }

    // Dark bottom champion name/cost bar matching real TFT Shop card layout
    ctx.fillStyle = '#141a28';
    ctx.fillRect(r.x, r.y + r.artH, r.w, r.h - r.artH);
    ctx.fillStyle = '#e5e7eb';
    ctx.font = 'bold 11px Inter, system-ui, sans-serif';
    ctx.fillText(champ.name, r.x + 5, r.y + r.h - 4);
    ctx.fillStyle = '#eab308';
    ctx.fillText(`${champ.cost}G`, r.x + r.w - 22, r.y + r.h - 4);
  }

  return canvas;
}
