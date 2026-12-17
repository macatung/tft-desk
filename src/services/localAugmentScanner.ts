import type { AugmentAsset, LiveStageId, OwnedMetaComp } from '../types/api';
import { extractPortraitDescriptorFromRgba } from './localShopScanner.ts';

export interface AugmentRoiConfig {
  cardCentersX: [number, number, number]; // normalized X centers of the 3 augment cards
  iconTop: number; // normalized top Y of the augment icon box
  iconW: number; // normalized width of each augment icon box
  iconH: number; // normalized height of each augment icon box
}

export interface AugmentFeatureEntry {
  augment: AugmentAsset;
  colorVec: Float32Array;
  edgeVec: Float32Array;
  histVec: Float32Array;
}

export interface AugmentSlotDetection {
  slotIndex: number; // 0..2
  augment: AugmentAsset | null;
  confidence: number; // 0..100
  runnerUpName?: string;
  isEmptySlot: boolean;
}

export interface LocalAugmentScanResult {
  slots: AugmentSlotDetection[];
  detectedAugments: AugmentAsset[];
  durationMs: number;
}

export type AugmentRole = 'econ' | 'items' | 'emblem' | 'combat';

export interface ContextualAugmentInput {
  choices: AugmentAsset[];
  stage: LiveStageId;
  hp: number;
  gold: number;
  streak: number;
  activeTraits: Array<{ name: string; count: number }>;
  equippedItemCount: number;
  looseComponentsCount: number;
  targetComp: OwnedMetaComp | null;
  boardUnitNames?: string[];
}

export interface ContextualAugmentRecommendation {
  augment: AugmentAsset;
  role: AugmentRole;
  roleLabelVi: string;
  fitScore: number; // 0..100 contextual fit ONLY (never winrate or avg placement)
  verdictTag: 'Ưu tiên #1' | 'Cân nhắc' | 'Ít hợp nhất';
  matchedSynergies: string[];
  reasons: string[];
  policyNote: string;
}

export const AUGMENT_ROI_STORAGE_KEY = 'tactician-desk-aug-roi-v1';

// Standard 16:9 TFT 3-Augment selection screen icon coordinates
export const DEFAULT_TFT_AUGMENT_ROI: AugmentRoiConfig = {
  cardCentersX: [0.268, 0.5, 0.732],
  iconTop: 0.305,
  iconW: 0.072,
  iconH: 0.128,
};

export function loadSavedAugmentRoi(): AugmentRoiConfig {
  try {
    const raw = window.localStorage.getItem(AUGMENT_ROI_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TFT_AUGMENT_ROI, cardCentersX: [...DEFAULT_TFT_AUGMENT_ROI.cardCentersX] };
    const parsed = JSON.parse(raw) as Partial<AugmentRoiConfig>;
    const cx =
      Array.isArray(parsed.cardCentersX) && parsed.cardCentersX.length === 3
        ? ([
            Math.max(0.1, Math.min(0.42, Number(parsed.cardCentersX[0]) || 0.268)),
            Math.max(0.35, Math.min(0.65, Number(parsed.cardCentersX[1]) || 0.5)),
            Math.max(0.58, Math.min(0.9, Number(parsed.cardCentersX[2]) || 0.732)),
          ] as [number, number, number])
        : ([...DEFAULT_TFT_AUGMENT_ROI.cardCentersX] as [number, number, number]);
    return {
      cardCentersX: cx,
      iconTop:
        typeof parsed.iconTop === 'number'
          ? Math.max(0.12, Math.min(0.65, parsed.iconTop))
          : DEFAULT_TFT_AUGMENT_ROI.iconTop,
      iconW:
        typeof parsed.iconW === 'number'
          ? Math.max(0.04, Math.min(0.16, parsed.iconW))
          : DEFAULT_TFT_AUGMENT_ROI.iconW,
      iconH:
        typeof parsed.iconH === 'number'
          ? Math.max(0.07, Math.min(0.28, parsed.iconH))
          : DEFAULT_TFT_AUGMENT_ROI.iconH,
    };
  } catch {
    return { ...DEFAULT_TFT_AUGMENT_ROI, cardCentersX: [...DEFAULT_TFT_AUGMENT_ROI.cardCentersX] };
  }
}

export function saveAugmentRoi(roi: AugmentRoiConfig): void {
  try {
    window.localStorage.setItem(AUGMENT_ROI_STORAGE_KEY, JSON.stringify(roi));
  } catch {
    // Ignore storage errors
  }
}

export function getAugmentIconRects(
  frameW: number,
  frameH: number,
  roi: AugmentRoiConfig
): Array<{ x: number; y: number; w: number; h: number }> {
  const w = roi.iconW * frameW;
  const h = roi.iconH * frameH;
  const y = roi.iconTop * frameH;
  return roi.cardCentersX.map((cx) => ({
    x: cx * frameW - w / 2,
    y,
    w,
    h,
  }));
}

function dotProduct(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

function stageNumeric(stage: LiveStageId): number {
  const major = Number(stage.split('-')[0] || 2);
  return Number.isFinite(major) ? major : 2;
}

function normalizeTextVi(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase();
}

/**
 * Classifies an Augment purely from its official Riot Data Dragon name/description.
 * 100% compliant with Riot Commercial Policy (zero winrates, zero avg placements).
 */
export function classifyAugmentRole(aug: AugmentAsset): {
  role: AugmentRole;
  roleLabelVi: string;
} {
  const idName = `${aug.id} ${aug.name}`;
  const full = `${aug.id} ${aug.name} ${aug.description}`;
  const normIdName = normalizeTextVi(idName);
  const normFull = normalizeTextVi(full);

  const isCursedCrown = /cursedcrown|hac hoa/i.test(normIdName);
  const isExplicitEmblem =
    !isCursedCrown &&
    (/(?:crest|crown|emblem|heroaugment)/i.test(aug.id) ||
      /(?:vương miện|huy hiệu|^ấn\s+)/i.test(aug.name) ||
      /nhận\s+\d+\s+ấn\s+/i.test(aug.description));

  if (isExplicitEmblem) {
    return { role: 'emblem', roleLabelVi: 'Ấn / Tộc Hệ' };
  }

  let econScore = 0;
  let itemScore = 0;
  let combatScore = 0;

  const econMatches = normFull.match(
    /(?:\d+\s*vang|bao vang|kinh nghiem|luot doi|doi lai cua hang|loi tuc|len cap|may sao chep|gold|reroll|interest|xp|shop)/g
  );
  if (econMatches) econScore += econMatches.length * 2;
  if (/moi vong dau.*vang|nhan ngay \d+ vang|tang loi tuc|mien phi.*doi lai/i.test(normFull)) {
    econScore += 3;
  }

  const itemMatches = normFull.match(
    /(?:trang bi|manh trang bi|goi trang bi|gang dao tac|tao tac|anh sang|bua ren|nam cham|xeng vang|chao vang|ren lai|anvil|component|artifact|radiant|thief)/g
  );
  if (itemMatches) itemScore += itemMatches.length * 2;
  if (/nhan \d+.*(?:trang bi|gang dao tac|goi trang bi|tao tac|anh sang)/i.test(normFull)) {
    itemScore += 2;
  }

  const combatMatches = normFull.match(
    /(?:sat thuong|toc do danh|giap|khang phep|mau toi da|la chan|hut mau|chi mang|hoi mau|nang luong|khuech dai|chong chiu|choang|giao tranh|cong kich|phep thuat)/g
  );
  if (combatMatches) combatScore += combatMatches.length;

  if (econScore >= 2 && econScore >= itemScore && econScore >= combatScore) {
    return { role: 'econ', roleLabelVi: 'Kinh tế / Roll' };
  }
  if (itemScore >= 2 && itemScore >= combatScore) {
    return { role: 'items', roleLabelVi: 'Trang bị' };
  }
  return { role: 'combat', roleLabelVi: 'Chiến đấu' };
}

/**
 * Riot Commercial Policy-Compliant Contextual Augment Ranker.
 * Ranks 1–3 Augments strictly by synergy with the player's current board, HP, gold, streak, and stage.
 * NEVER uses or outputs Augment winrates, pick rates, or average placements.
 */
export function rankAugmentChoicesContextual(
  input: ContextualAugmentInput
): ContextualAugmentRecommendation[] {
  const {
    choices,
    stage,
    hp,
    gold,
    streak,
    activeTraits,
    equippedItemCount,
    looseComponentsCount,
    targetComp,
    boardUnitNames = [],
  } = input;

  const sNum = stageNumeric(stage);
  const effectiveCompletedItems = equippedItemCount + Math.floor(looseComponentsCount / 2);

  const activeTraitEntries = activeTraits
    .filter((t) => t.name.trim().length >= 3)
    .map((t) => ({ raw: t.name, norm: normalizeTextVi(t.name), count: t.count }));

  const targetTraitEntries = (targetComp?.traits ?? [])
    .filter((t) => t.name.trim().length >= 3)
    .map((t) => ({ raw: t.name, norm: normalizeTextVi(t.name) }));

  const boardNameEntries = boardUnitNames
    .filter((n) => n.trim().length >= 3)
    .map((n) => ({ raw: n, norm: normalizeTextVi(n) }));

  const scored = choices.map((aug) => {
    const { role, roleLabelVi } = classifyAugmentRole(aug);
    const normFull = normalizeTextVi(`${aug.name} ${aug.description}`);

    let score = 52;
    const reasons: string[] = [];
    const matchedSynergies: string[] = [];

    // 1. Live Board Trait & Target Comp Trait Synergy Check
    let matchedBoardTrait = false;
    for (const tr of activeTraitEntries) {
      if (normFull.includes(tr.norm)) {
        matchedBoardTrait = true;
        matchedSynergies.push(`${tr.raw} (${tr.count})`);
        score += tr.count >= 2 ? 28 : 18;
        reasons.push(`Khớp trực tiếp tộc/hệ ${tr.raw} đang kích trên sân (${tr.count} mốc).`);
        break;
      }
    }

    if (!matchedBoardTrait && targetComp) {
      for (const tr of targetTraitEntries) {
        if (normFull.includes(tr.norm)) {
          matchedSynergies.push(`Bài hướng tới: ${tr.raw}`);
          score += 22;
          reasons.push(`Hỗ trợ thẳng khung bài mục tiêu ${targetComp.nameVi} (${tr.raw}).`);
          break;
        }
      }
    }

    // 2. Live Board Champion Match (Hero / Duo Augments)
    for (const unit of boardNameEntries) {
      if (normFull.includes(unit.norm)) {
        matchedSynergies.push(`Tướng ${unit.raw}`);
        score += 14;
        reasons.push(`Buff trực tiếp tướng ${unit.raw} đang có sẵn trên bàn.`);
        break;
      }
    }

    // Penalize off-trait Emblems mid/late game so player doesn't trap themselves
    if (
      role === 'emblem' &&
      matchedSynergies.length === 0 &&
      (activeTraitEntries.length >= 2 || sNum >= 3)
    ) {
      score -= 14;
      reasons.push('Ấn không khớp tộc/hệ đang có trên sân — chỉ chọn nếu quyết tâm xoay bài.');
    }

    // 3. Stage × HP × Gold × Items Contextual Adjustments
    if (hp <= 45) {
      if (role === 'combat') {
        score += 24;
        reasons.push(`Máu đang thấp (${hp} HP) — ưu tiên Lõi Chiến đấu giữ máu ngay lập tức.`);
      } else if (role === 'items') {
        score += 15;
        reasons.push(`Máu thấp (${hp} HP) — bổ sung trang bị giúp mạnh lên tức thì.`);
      } else if (role === 'econ') {
        score -= 18;
        reasons.push(`Máu nguy hiểm (${hp} HP) — lấy Lõi Kinh tế dễ out Top trước khi kịp tiêu tiền.`);
      }
    } else if (sNum <= 2) {
      if (role === 'econ') {
        score += 22;
        reasons.push('Vòng 2 máu còn cao — Lõi Kinh tế giúp snowball lợi tức & Fast 8 vượt trội.');
        if (streak <= -2) {
          score += 6;
          reasons.push(`Đang chuỗi thua (${streak}) — cộng dồn kinh tế đẩy sức mạnh giữa trận cực nhanh.`);
        }
      } else if (role === 'items') {
        score += 10;
        reasons.push('Bổ sung trang bị đầu trận giúp dễ chốt Carry & giữ máu ổn định.');
      } else if (role === 'combat') {
        score += streak >= 2 ? 12 : 4;
        reasons.push(
          streak >= 2
            ? `Đang chuỗi thắng (+${streak}) — Lõi Chiến đấu giúp bảo vệ mạch thắng lấy thêm vàng.`
            : 'Vòng 2 chọn Lõi Chiến đấu an toàn máu nhưng nên cân nhắc Lõi Kinh tế để mở trần bài.'
        );
      }
    } else if (sNum === 3) {
      if (role === 'items' && effectiveCompletedItems < 2) {
        score += 22;
        reasons.push('Bàn đang thiếu trang bị ghép (<2 đồ) — Lõi Trang bị gỡ nút thắt sát thương ngay.');
      } else if (role === 'econ' && gold < 20) {
        score += 16;
        reasons.push(`Vàng đang thấp (${gold}G) — Lõi Kinh tế giúp hồi mốc lợi tức kịp roll Vòng 4.`);
      } else if (role === 'combat') {
        score += 14;
        reasons.push('Giữa trận (Vòng 3) — Lõi Chiến đấu tăng sức mạnh giao tranh trực diện rất ổn định.');
      } else if (role === 'items') {
        score += 9;
        reasons.push('Bổ sung thêm mảnh/đồ hoàn chỉnh để đủ 3 trang bị cho Carry chính.');
      } else if (role === 'econ') {
        score += 5;
        reasons.push('Có thể lấy thêm kinh tế nếu bàn đã đủ khỏe để đẩy lên Lv8/9 sớm.');
      }
    } else {
      // Stage 4-1+ late game: Combat & Items win lobbies; pure Econ is usually a trap unless rich/pushing Lv9
      if (role === 'combat') {
        score += 22;
        reasons.push(`Cuối trận (Vòng ${stage}) — Lõi Chiến đấu tăng trần giao tranh mạnh nhất để vào Top 4.`);
      } else if (role === 'items') {
        score += 15;
        reasons.push(`Vòng ${stage} — hoàn thiện đủ bộ trang bị Carry/Tank quyết định thắng thua từng round.`);
      } else if (role === 'econ') {
        score -= 14;
        reasons.push(`Đã về Vòng ${stage} — Lõi Kinh tế ít giá trị giao tranh trực tiếp, dễ hụt sức mạnh.`);
      }
    }

    if (reasons.length === 0) {
      reasons.push(`Phân loại ${roleLabelVi} dựa trên mô tả chính thức từ Riot Data Dragon.`);
    }

    return {
      augment: aug,
      role,
      roleLabelVi,
      fitScore: Math.max(15, Math.min(98, Math.round(score))),
      matchedSynergies,
      reasons: reasons.slice(0, 2),
      policyNote: 'Chấm điểm ngữ cảnh bàn đấu — Không dùng tỉ lệ thắng Lõi (Chuẩn Riot Policy)',
    };
  });

  scored.sort((a, b) => b.fitScore - a.fitScore);

  return scored.map((item, idx) => ({
    ...item,
    verdictTag: idx === 0 ? 'Ưu tiên #1' : idx === 1 ? 'Cân nhắc' : 'Ít hợp nhất',
  }));
}

export function matchAugmentDescriptor(
  query: { colorVec: Float32Array; edgeVec: Float32Array; histVec: Float32Array; lumaStdDev: number },
  bank: AugmentFeatureEntry[],
  minConfidence = 56,
  stage?: LiveStageId
): { augment: AugmentAsset | null; confidence: number; runnerUpName?: string; isEmptySlot: boolean } {
  if (query.lumaStdDev < 9) {
    return { augment: null, confidence: 0, isEmptySlot: true };
  }

  let bestScore = -1;
  let secondScore = -1;
  let bestAug: AugmentAsset | null = null;
  let secondAug: AugmentAsset | null = null;
  const nearTies: Array<{ aug: AugmentAsset; score: number }> = [];

  for (const entry of bank) {
    const colorSim = dotProduct(query.colorVec, entry.colorVec);
    const edgeSim = dotProduct(query.edgeVec, entry.edgeVec);
    const histSim = dotProduct(query.histVec, entry.histVec);
    const score = 0.62 * colorSim + 0.22 * edgeSim + 0.16 * histSim;

    if (score > bestScore) {
      secondScore = bestScore;
      secondAug = bestAug;
      bestScore = score;
      bestAug = entry.augment;
    } else if (score > secondScore) {
      secondScore = score;
      secondAug = entry.augment;
    }
    if (score >= 0.88) {
      nearTies.push({ aug: entry.augment, score });
    }
  }

  // Disambiguate identical-icon + / ++ variants (e.g. Band of Thieves II vs II+ vs II++) by stage
  if (bestAug && nearTies.length > 1) {
    const tied = nearTies.filter((t) => t.score >= bestScore - 0.005);
    if (tied.length > 1) {
      const sNum = stage ? stageNumeric(stage) : 2;
      const preferred =
        sNum >= 4
          ? tied.find((t) => t.aug.name.endsWith('++')) ??
            tied.find((t) => t.aug.name.endsWith('+')) ??
            tied[0]
          : sNum === 3
            ? tied.find((t) => t.aug.name.endsWith('+') && !t.aug.name.endsWith('++')) ??
              tied.find((t) => !t.aug.name.endsWith('+')) ??
              tied[0]
            : tied.find((t) => !t.aug.name.endsWith('+')) ?? tied[0];
      if (preferred) {
        bestAug = preferred.aug;
      }
    }
  }

  const confidence = Math.max(0, Math.min(100, Math.round(bestScore * 100)));
  if (!bestAug || confidence < minConfidence) {
    return {
      augment: null,
      confidence,
      runnerUpName: bestAug?.name,
      isEmptySlot: false,
    };
  }

  return {
    augment: bestAug,
    confidence,
    runnerUpName: secondAug?.name,
    isEmptySlot: false,
  };
}

// ============================================================
// Browser Canvas Runtime Helpers (342 Augment Icon Indexing)
// ============================================================

let cachedAugBankVersion = '';
let cachedAugBank: AugmentFeatureEntry[] = [];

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

export async function buildAugmentFeatureBank(
  augments: AugmentAsset[],
  versionKey: string,
  onProgress?: (done: number, total: number) => void
): Promise<AugmentFeatureEntry[]> {
  if (
    cachedAugBank.length > 0 &&
    cachedAugBankVersion === versionKey &&
    cachedAugBank.length >= augments.length - 10
  ) {
    onProgress?.(cachedAugBank.length, augments.length);
    return cachedAugBank;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 24;
  canvas.height = 24;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  const entries: AugmentFeatureEntry[] = [];
  const total = augments.length;
  let done = 0;

  // Batch parallel loads (24 at a time over CloudFront HTTP/2) => ~500-800ms for all 342 augments
  const batchSize = 24;
  for (let i = 0; i < total; i += batchSize) {
    const batch = augments.slice(i, i + batchSize);
    const loaded = await Promise.all(
      batch.map(async (aug) => {
        const img = await loadCorsImage(aug.iconUrl);
        done++;
        onProgress?.(done, total);
        return { aug, img };
      })
    );

    for (const { aug, img } of loaded) {
      if (!img) continue;
      try {
        ctx.clearRect(0, 0, 24, 24);
        ctx.drawImage(img, 0, 0, 24, 24);
        const imgData = ctx.getImageData(0, 0, 24, 24);
        const desc = extractPortraitDescriptorFromRgba(imgData.data, 24, 24);
        entries.push({
          augment: aug,
          colorVec: desc.colorVec,
          edgeVec: desc.edgeVec,
          histVec: desc.histVec,
        });
      } catch {
        // Ignore single icon failure
      }
    }
  }

  if (entries.length > 0) {
    cachedAugBank = entries;
    cachedAugBankVersion = versionKey;
  }
  return entries;
}

export function scanAugmentsFromCanvasSource(params: {
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
  bank: AugmentFeatureEntry[];
  roi: AugmentRoiConfig;
  minConfidence?: number;
  stage?: LiveStageId;
  previewCanvas?: HTMLCanvasElement | null;
}): LocalAugmentScanResult {
  const { source, bank, roi, minConfidence = 56, stage, previewCanvas } = params;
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
    return { slots: [], detectedAugments: [], durationMs: 0 };
  }

  const rects = getAugmentIconRects(srcW, srcH, roi);
  const workCanvas = document.createElement('canvas');
  workCanvas.width = 24;
  workCanvas.height = 24;
  const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });

  const slots: AugmentSlotDetection[] = [];
  if (workCtx) {
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      workCtx.clearRect(0, 0, 24, 24);
      workCtx.drawImage(source, r.x, r.y, r.w, r.h, 0, 0, 24, 24);
      const rgba = workCtx.getImageData(0, 0, 24, 24).data;
      const desc = extractPortraitDescriptorFromRgba(rgba, 24, 24);
      const hit = matchAugmentDescriptor(desc, bank, minConfidence, stage);
      slots.push({
        slotIndex: i,
        augment: hit.augment,
        confidence: hit.confidence,
        runnerUpName: hit.runnerUpName,
        isEmptySlot: hit.isEmptySlot,
      });
    }
  }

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
      const scaleX = pw / srcW;
      const scaleY = ph / srcH;
      pCtx.lineWidth = 2;
      pCtx.font = 'bold 10px Inter, system-ui, sans-serif';

      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        const det = slots[i];
        const x = r.x * scaleX;
        const y = r.y * scaleY;
        const w = r.w * scaleX;
        const h = r.h * scaleY;

        pCtx.strokeStyle = det?.augment ? '#2ecc71' : '#c9a24d';
        pCtx.strokeRect(x, y, w, h);

        const label = det?.augment
          ? `${det.augment.name} (${det.confidence}%)`
          : `Lõi #${i + 1}`;
        const labelW = Math.max(w + 56, 118);
        const labelX = Math.max(2, Math.min(pw - labelW - 2, x + w / 2 - labelW / 2));
        pCtx.fillStyle = 'rgba(10, 14, 22, 0.9)';
        pCtx.fillRect(labelX, Math.max(0, y - 16), labelW, 15);
        pCtx.fillStyle = det?.augment ? '#4ade80' : '#e6c87a';
        pCtx.fillText(label, labelX + 4, Math.max(11, y - 5), labelW - 8);
      }
    }
  }

  const detectedAugments = slots
    .map((s) => s.augment)
    .filter((a): a is AugmentAsset => Boolean(a));

  return {
    slots,
    detectedAugments,
    durationMs: Math.round((performance.now() - t0) * 10) / 10,
  };
}

/**
 * Picks 3 diverse authentic Set 19 Augments (1 Econ + 1 Combat + 1 Emblem/Item) from catalog
 * and renders a realistic 16:9 TFT 3-Augment selection frame for 1-click pixel-level CV testing.
 */
export function pickDiverseSampleAugments(augments: AugmentAsset[]): AugmentAsset[] {
  if (augments.length === 0) return [];
  const econ =
    augments.find((a) => a.id === 'DA_MoneyMonsoon') ??
    augments.find((a) => classifyAugmentRole(a).role === 'econ');
  const combat =
    augments.find((a) => a.id === 'DA_PartialAscension') ??
    augments.find((a) => classifyAugmentRole(a).role === 'combat' && a.id !== econ?.id);
  const emblemOrItem =
    augments.find((a) => a.id === 'DA_19_VirtuososCrown') ??
    augments.find(
      (a) =>
        (classifyAugmentRole(a).role === 'emblem' || classifyAugmentRole(a).role === 'items') &&
        a.id !== econ?.id &&
        a.id !== combat?.id
    );

  const picked = [econ, combat, emblemOrItem].filter((a): a is AugmentAsset => Boolean(a));
  for (const a of augments) {
    if (picked.length >= 3) break;
    if (!picked.some((p) => p.id === a.id)) picked.push(a);
  }
  return picked.slice(0, 3);
}

export async function renderSimulatedTftAugmentFrame(
  targetAugments: AugmentAsset[],
  roi: AugmentRoiConfig = DEFAULT_TFT_AUGMENT_ROI
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const grad = ctx.createRadialGradient(480, 260, 40, 480, 270, 560);
  grad.addColorStop(0, '#132033');
  grad.addColorStop(0.65, '#0b1322');
  grad.addColorStop(1, '#060910');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 960, 540);

  ctx.fillStyle = '#e6c87a';
  ctx.font = 'bold 16px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CHỌN 1 NÂNG CẤP — SIMULATED TFT 16:9 FRAME (LOCAL CV)', 480, 74);
  ctx.textAlign = 'left';

  const rects = getAugmentIconRects(960, 540, roi);

  for (let i = 0; i < 3; i++) {
    const aug = targetAugments[i];
    const r = rects[i];
    const cardW = 196;
    const cardH = 266;
    const cardX = r.x + r.w / 2 - cardW / 2;
    const cardY = r.y - 26;

    // Card frame
    ctx.fillStyle = '#0e1726';
    ctx.fillRect(cardX, cardY, cardW, cardH);
    ctx.strokeStyle =
      aug?.rarity === 'Prismatic'
        ? '#c084fc'
        : aug?.rarity === 'Silver'
          ? '#94a3b8'
          : '#c9a24d';
    ctx.lineWidth = 2;
    ctx.strokeRect(cardX, cardY, cardW, cardH);

    if (aug) {
      const img = await loadCorsImage(aug.iconUrl);
      if (img) {
        ctx.filter = 'brightness(0.95) contrast(1.03)';
        ctx.drawImage(img, r.x, r.y, r.w, r.h);
        ctx.filter = 'none';
      }

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 13px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(aug.name, r.x + r.w / 2, r.y + r.h + 28, cardW - 20);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px Inter, system-ui, sans-serif';
      const snippet = aug.description.slice(0, 44) + (aug.description.length > 44 ? '…' : '');
      ctx.fillText(snippet, r.x + r.w / 2, r.y + r.h + 52, cardW - 20);
      ctx.textAlign = 'left';
    }
  }

  return canvas;
}
