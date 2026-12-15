import { callServerLlm } from './aiProxy';
import { getTargetRankLabel } from './climbAnalytics';
import { normalizeAssetKey } from './ddragonCatalog';
import type {
  BuilderAutoCompleteResult,
  BuilderUnitPlacement,
  CatalogPayload,
  OwnedMetaComp,
  OwnedMetaItem,
  SavedBuildRecord,
  TargetClimbRank,
} from './types';

function resolveChampionTraits(catalog: CatalogPayload, unitName: string, apiName?: string): string[] {
  const byApi = apiName ? catalog.championIndex[apiName.toLowerCase()] || catalog.championIndex[normalizeAssetKey(apiName)] : undefined;
  const byName = catalog.championIndex[unitName.toLowerCase()] || catalog.championIndex[normalizeAssetKey(unitName)];
  return byApi?.traits ?? byName?.traits ?? [];
}

export function computeActiveTraits(
  board: BuilderUnitPlacement[],
  catalog: CatalogPayload
): Array<{ name: string; count: number }> {
  const seenUnits = new Set<string>();
  const traitCounts = new Map<string, number>();

  for (const unit of board) {
    const key = normalizeAssetKey(unit.unitName);
    if (!key || seenUnits.has(key)) continue;
    seenUnits.add(key);

    const traits = resolveChampionTraits(catalog, unit.unitName, unit.apiName);
    for (const tr of traits) {
      if (tr === 'Set 19') continue;
      traitCounts.set(tr, (traitCounts.get(tr) ?? 0) + 1);
    }
  }

  return [...traitCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));
}

function findFreeHexCell(
  occupied: Set<string>,
  preferFrontline: boolean
): { row: number; col: number } {
  const rowOrder = preferFrontline ? [0, 1, 2, 3] : [3, 2, 1, 0];
  const colOrder = preferFrontline ? [3, 2, 4, 1, 5, 0, 6] : [6, 0, 5, 1, 4, 2, 3];
  for (const r of rowOrder) {
    for (const c of colOrder) {
      const key = `${r}-${c}`;
      if (!occupied.has(key)) {
        occupied.add(key);
        return { row: r, col: c };
      }
    }
  }
  return { row: 0, col: 0 };
}

function isLikelyFrontline(traits: string[]): boolean {
  return traits.some((t) => /vệ sĩ|dũng sĩ|đấu sĩ|đồ tể/i.test(t));
}

export async function autoCompleteTeamBoard(
  env: Env,
  plan: 'free' | 'pro',
  currentBoard: BuilderUnitPlacement[],
  targetLevel: number,
  targetRank: TargetClimbRank,
  comps: OwnedMetaComp[],
  items: OwnedMetaItem[],
  catalog: CatalogPayload
): Promise<BuilderAutoCompleteResult> {
  const clampedLevel = Math.max(6, Math.min(9, targetLevel || 8));
  const currentNames = new Set(currentBoard.map((u) => normalizeAssetKey(u.unitName)));
  const currentTraits = new Set(computeActiveTraits(currentBoard, catalog).map((t) => t.name.toLowerCase()));

  // Score each D1 Meta Comp against the user's placed units & active traits
  const scoredComps = comps.map((comp) => {
    const unitHits = comp.units.filter((u) => currentNames.has(normalizeAssetKey(u.name))).length;
    const traitHits = comp.traits.filter((t) => currentTraits.has(t.name.toLowerCase())).length;
    const score = unitHits * 3.5 + traitHits * 1.4 - (comp.avgPlace - 4.0) * 1.2;
    return { comp, unitHits, score };
  });
  scoredComps.sort((a, b) => b.score - a.score);

  const bestComp = scoredComps[0]?.comp ?? comps[0] ?? null;

  // Build completed board preserving user's existing placements & items
  const occupied = new Set<string>();
  const completedBoard: BuilderUnitPlacement[] = [];
  const usedUnitKeys = new Set<string>();

  for (const u of currentBoard.slice(0, clampedLevel)) {
    const posKey = `${u.row}-${u.col}`;
    let row = u.row;
    let col = u.col;
    if (occupied.has(posKey)) {
      const traits = resolveChampionTraits(catalog, u.unitName, u.apiName);
      const free = findFreeHexCell(occupied, isLikelyFrontline(traits));
      row = free.row;
      col = free.col;
    } else {
      occupied.add(posKey);
    }
    usedUnitKeys.add(normalizeAssetKey(u.unitName));
    completedBoard.push({ ...u, row, col });
  }

  // Fill remaining slots from best-matching Meta Comp (preserving optimal 4x7 coordinates!)
  if (bestComp) {
    const posByUnit = new Map(
      bestComp.positioning.map((p) => [normalizeAssetKey(p.unitName), p])
    );

    for (const u of bestComp.units) {
      if (completedBoard.length >= clampedLevel) break;
      const key = normalizeAssetKey(u.name);
      if (usedUnitKeys.has(key)) continue;
      usedUnitKeys.add(key);

      const ideal = posByUnit.get(key);
      let row: number;
      let col: number;
      if (ideal && !occupied.has(`${ideal.row}-${ideal.col}`)) {
        row = ideal.row;
        col = ideal.col;
        occupied.add(`${row}-${col}`);
      } else {
        const traits = resolveChampionTraits(catalog, u.name, u.apiName);
        const free = findFreeHexCell(occupied, isLikelyFrontline(traits));
        row = free.row;
        col = free.col;
      }

      const bisForUnit = bestComp.bisBuilds.find(
        (b) => normalizeAssetKey(b.unitName) === key
      );

      completedBoard.push({
        unitName: u.name,
        apiName: u.apiName,
        cost: u.cost,
        row,
        col,
        stars: u.starPriority ? 3 : 2,
        items: bisForUnit ? bisForUnit.items.slice(0, 3) : [],
      });
    }

    // Also attach BiS items to user's already-placed carry/tank if they had 0 items
    for (const placed of completedBoard) {
      if (placed.items.length > 0) continue;
      const bis = bestComp.bisBuilds.find(
        (b) => normalizeAssetKey(b.unitName) === normalizeAssetKey(placed.unitName)
      );
      if (bis) {
        placed.items = bis.items.slice(0, 3);
      }
    }
  }

  // If Lv9 requested and still 1 slot open, add highest-value 5-cost flex unit (Lucian / Mel / Yorick)
  if (completedBoard.length < clampedLevel) {
    const flexCapstones = catalog.champions.filter((c) => c.cost >= 5);
    for (const cap of flexCapstones) {
      if (completedBoard.length >= clampedLevel) break;
      const key = normalizeAssetKey(cap.name);
      if (usedUnitKeys.has(key)) continue;
      usedUnitKeys.add(key);
      const free = findFreeHexCell(occupied, isLikelyFrontline(cap.traits));
      completedBoard.push({
        unitName: cap.name,
        apiName: cap.id,
        cost: cap.cost,
        row: free.row,
        col: free.col,
        stars: 2,
        items: [],
      });
    }
  }

  const activeTraits = computeActiveTraits(completedBoard, catalog);
  const frontlineCount = completedBoard.filter((u) => u.row <= 1).length;
  const backlineCount = completedBoard.filter((u) => u.row >= 2).length;
  const activeSynergyPoints = activeTraits.filter((t) => t.count >= 2).reduce((s, t) => s + t.count, 0);
  const balanceBonus = frontlineCount >= 2 && backlineCount >= 2 ? 14 : 6;
  const metaBonus = bestComp ? Math.max(0, Math.round((4.6 - bestComp.avgPlace) * 35)) : 12;
  const boardScore = Math.min(97, Math.max(58, 52 + activeSynergyPoints * 2 + balanceBonus + metaBonus));

  const title = bestComp
    ? `${bestComp.nameVi} (Lv${clampedLevel})`
    : `Khung bài tùy chỉnh Lv${clampedLevel}`;
  const playstyle = bestComp?.playstyle || (clampedLevel >= 9 ? 'Fast 9' : 'Fast 8');

  const boardSummary = completedBoard
    .map(
      (u) =>
        `${u.unitName} (${u.stars}★, H${u.row + 1}·Ô${u.col + 1}${u.items.length ? `, Đồ: ${u.items.join(' + ')}` : ''})`
    )
    .join('; ');

  const topCraftable = items
    .filter((i) => i.isCraftable)
    .slice(0, 8)
    .map((i) => `${i.nameVi}=${i.recipe.join('+')}`)
    .join(', ');

  const systemPrompt = `Bạn là Huấn luyện viên ĐTCL trình độ Thách Đấu đánh giá khung bài 4x7 mà hệ thống vừa hoàn thiện cho người chơi mục tiêu ${getTargetRankLabel(targetRank)}.
Trả lời bằng tiếng Việt cực gọn đúng 3 ý (tối đa 140 từ):
- **Đánh giá sức mạnh & cân bằng khung:** (tuyến đầu/tuyến sau, tộc hệ chủ lực)
- **Điều kiện chốt bài & ưu tiên ghép đồ:** (món bắt buộc cho Carry/Tank)
- **Mẹo xếp ô & nâng trần lên Top 1:** (lưu ý vị trí góc Carry hoặc tướng 5 tiền ở cấp 9)
Không đề cập hay bịa số liệu winrate Lõi Công Nghệ.`;

  const userPrompt = `Khung bài vừa hoàn thiện (${title}, lối đánh ${playstyle}, điểm khung ${boardScore}/100):
- Đội hình (${completedBoard.length} tướng): ${boardSummary}
- Tộc/Hệ kích hoạt: ${activeTraits.slice(0, 6).map((t) => `${t.count} ${t.name}`).join(', ')}
- Khung Meta D1 tham chiếu: ${bestComp ? `[${bestComp.tier}] ${bestComp.nameVi} (Avg ${bestComp.avgPlace}, Top4 ${bestComp.top4Rate}%)` : 'Tùy chỉnh'}
- Một số công thức đồ chuẩn: ${topCraftable}`;

  let adviceMarkdown = '';
  let modelUsed = 'D1 Synergy Solver';
  let providerUsed = 'Nội bộ';

  try {
    const aiRes = await callServerLlm(env, plan, systemPrompt, userPrompt, { fast: true });
    if (aiRes.text) {
      adviceMarkdown = aiRes.text;
      modelUsed = aiRes.modelUsed;
      providerUsed = aiRes.providerUsed;
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'builder_autocomplete_llm_fallback',
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }

  if (!adviceMarkdown) {
    const mainCarry = completedBoard.find((u) => u.row >= 2 && u.items.length > 0) ?? completedBoard[0];
    const mainTank = completedBoard.find((u) => u.row <= 1 && u.items.length > 0) ?? completedBoard[1];
    adviceMarkdown = `- **Đánh giá khung (${boardScore}/100):** Tuyến đầu có **${frontlineCount} tướng** chắn sát thương, tuyến sau **${backlineCount} tướng** xả sát thương; trục tộc/hệ mạnh nhất là **${activeTraits
      .slice(0, 3)
      .map((t) => `${t.count} ${t.name}`)
      .join(', ')}**.
- **Ưu tiên trang bị:** Hoàn thiện trước cho **${mainCarry?.unitName || 'Carry chính'}** (${mainCarry?.items.join(' + ') || 'đồ sát thương'}) và **${mainTank?.unitName || 'Tank chính'}** (${mainTank?.items.join(' + ') || 'đồ chống chịu'}).
- **Lộ trình vận hành (${playstyle}):** ${
      bestComp && bestComp.levelTimings.length > 0
        ? `Bám mốc cấp **${bestComp.levelTimings.map((l) => `Lv${l.level}@${l.stageRound}`).join(' → ')}**`
        : 'Giữ mốc lợi tức ổn định, lên Lv8 ở 4-2 tìm đủ khung 2★'
    } và đặt Carry chính ở góc Hàng 4 né khống chế diện rộng.`;
  }

  return {
    title,
    playstyle,
    board: completedBoard,
    activeTraits,
    boardScore,
    adviceMarkdown,
    matchedMetaCompName: bestComp?.nameVi ?? null,
    modelUsed,
    providerUsed,
  };
}

export async function saveTeamBuildToD1(
  db: D1Database,
  input: {
    title: string;
    playstyle: string;
    board: BuilderUnitPlacement[];
    notes?: string;
    aiScore?: number | null;
    aiSummary?: string | null;
    tftSet: string;
  }
): Promise<SavedBuildRecord> {
  const slug = crypto.randomUUID().replace(/-/g, '').slice(0, 10);
  const now = Date.now();
  const cleanTitle = input.title.trim().slice(0, 90) || 'Đội hình ĐTCL tùy chỉnh';

  await db
    .prepare(
      `INSERT INTO saved_builds (
        slug, title, author_label, tft_set, playstyle, board_json, notes, ai_score, ai_summary, views, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    )
    .bind(
      slug,
      cleanTitle,
      'Tactician',
      input.tftSet,
      input.playstyle || 'Fast 8',
      JSON.stringify(input.board),
      (input.notes || '').slice(0, 500),
      input.aiScore ?? null,
      input.aiSummary ?? null,
      now
    )
    .run();

  return {
    slug,
    title: cleanTitle,
    authorLabel: 'Tactician',
    tftSet: input.tftSet,
    playstyle: input.playstyle || 'Fast 8',
    board: input.board,
    notes: (input.notes || '').slice(0, 500),
    aiScore: input.aiScore ?? null,
    aiSummary: input.aiSummary ?? null,
    views: 1,
    createdAt: now,
  };
}

export async function loadTeamBuildFromD1(
  db: D1Database,
  slug: string
): Promise<SavedBuildRecord | null> {
  const row = await db
    .prepare('SELECT * FROM saved_builds WHERE slug = ?')
    .bind(slug)
    .first<Record<string, unknown>>();
  if (!row) return null;

  await db
    .prepare('UPDATE saved_builds SET views = views + 1 WHERE slug = ?')
    .bind(slug)
    .run();

  return {
    slug: String(row.slug),
    title: String(row.title),
    authorLabel: String(row.author_label || 'Tactician'),
    tftSet: String(row.tft_set || 'TFTSet19'),
    playstyle: String(row.playstyle || 'Fast 8'),
    board: JSON.parse(String(row.board_json || '[]')),
    notes: String(row.notes || ''),
    aiScore: row.ai_score !== null && row.ai_score !== undefined ? Number(row.ai_score) : null,
    aiSummary: row.ai_summary ? String(row.ai_summary) : null,
    views: Number(row.views || 0) + 1,
    createdAt: Number(row.created_at || Date.now()),
  };
}
