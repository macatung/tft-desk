import { callServerLlm } from './aiProxy';
import { getOwnedMetaFromD1 } from './metaAggregator';
import type {
  ExplorerQueryResult,
  OwnedMetaComp,
  OwnedMetaItem,
  OwnedMetaUnit,
  PatchDigestPayload,
} from './types';

export async function getOwnedMetaUnitsFromD1(db: D1Database): Promise<OwnedMetaUnit[]> {
  const { results } = await db
    .prepare('SELECT * FROM meta_units ORDER BY avg_place ASC LIMIT 100')
    .all<Record<string, unknown>>();

  return (results ?? []).map((r) => ({
    apiName: String(r.api_name),
    nameVi: String(r.name_vi),
    cost: Number(r.cost),
    traits: JSON.parse(String(r.traits_json || '[]')),
    avgPlace: Number(r.avg_place),
    top4Rate: Number(r.top4_rate),
    winRate: Number(r.win_rate),
    pickRate: Number(r.pick_rate),
    gamesCount: Number(r.games_count),
    topItems: JSON.parse(String(r.top_items_json || '[]')),
    updatedAt: Number(r.updated_at),
  }));
}

export async function getLatestPatchDigestFromD1(
  db: D1Database
): Promise<PatchDigestPayload | null> {
  const row = await db
    .prepare('SELECT * FROM patch_snapshots ORDER BY created_at DESC LIMIT 1')
    .first<Record<string, unknown>>();
  if (!row) return null;

  const parsed = JSON.parse(String(row.summary_json || '{}')) as {
    risers?: PatchDigestPayload['risers'];
    fallers?: PatchDigestPayload['fallers'];
    topItems?: string[];
  };

  return {
    patch: String(row.patch || '19.1c'),
    snapshotDate: String(row.snapshot_date || ''),
    risers: parsed.risers ?? [],
    fallers: parsed.fallers ?? [],
    topItems: parsed.topItems ?? [],
    aiDigestMd: String(row.ai_digest_md || '').replace(/\\n/g, '\n'),
    createdAt: Number(row.created_at || Date.now()),
  };
}

export async function queryExplorerData(
  db: D1Database,
  filters: {
    search?: string;
    cost?: number;
    trait?: string;
    playstyle?: string;
  }
): Promise<ExplorerQueryResult> {
  const [meta, allUnits] = await Promise.all([
    getOwnedMetaFromD1(db),
    getOwnedMetaUnitsFromD1(db),
  ]);

  const q = (filters.search || '').trim().toLowerCase();
  const traitQ = (filters.trait || '').trim().toLowerCase();
  const styleQ = (filters.playstyle || '').trim().toLowerCase();
  const costFilter = filters.cost ?? 0;

  const comps = meta.comps.filter((c) => {
    if (styleQ === 'fast' && !c.playstyle.toLowerCase().includes('fast')) return false;
    if (styleQ === 'reroll' && c.playstyle.toLowerCase().includes('fast')) return false;
    if (traitQ && !c.traits.some((t) => t.name.toLowerCase().includes(traitQ))) return false;
    if (!q) return true;
    return (
      c.nameVi.toLowerCase().includes(q) ||
      c.units.some((u) => u.name.toLowerCase().includes(q)) ||
      c.traits.some((t) => t.name.toLowerCase().includes(q)) ||
      c.bisBuilds.some((b) => b.items.some((i) => i.toLowerCase().includes(q)))
    );
  });

  const units = allUnits.filter((u) => {
    if (costFilter > 0) {
      if (costFilter === 5 ? u.cost < 5 : u.cost !== costFilter) return false;
    }
    if (traitQ && !u.traits.some((t) => t.toLowerCase().includes(traitQ))) return false;
    if (!q) return true;
    return (
      u.nameVi.toLowerCase().includes(q) ||
      u.traits.some((t) => t.toLowerCase().includes(q)) ||
      u.topItems.some((it) => it.toLowerCase().includes(q))
    );
  });

  const items = meta.items.filter((it) => {
    if (!q) return true;
    return (
      it.nameVi.toLowerCase().includes(q) ||
      it.nameEn.toLowerCase().includes(q) ||
      it.recipe.some((r) => r.toLowerCase().includes(q))
    );
  });

  return {
    comps,
    units,
    items,
    totalMatchedComps: comps.length,
    totalMatchedUnits: units.length,
    totalMatchedItems: items.length,
  };
}

export async function answerNaturalLanguageExplorer(
  env: Env,
  plan: 'free' | 'pro',
  question: string
): Promise<{
  answerMarkdown: string;
  referencedUnits: OwnedMetaUnit[];
  referencedComps: OwnedMetaComp[];
  referencedItems: OwnedMetaItem[];
  modelUsed: string;
  providerUsed: string;
}> {
  const [meta, allUnits] = await Promise.all([
    getOwnedMetaFromD1(env.DB),
    getOwnedMetaUnitsFromD1(env.DB),
  ]);

  const lowerQ = question.toLowerCase();

  // Extract directly mentioned entities from the Vietnamese natural-language query
  const mentionedUnits = allUnits.filter((u) =>
    lowerQ.includes(u.nameVi.toLowerCase()) ||
    u.traits.some((t) => t.length >= 3 && lowerQ.includes(t.toLowerCase()))
  );
  const mentionedItems = meta.items.filter(
    (it) =>
      lowerQ.includes(it.nameVi.toLowerCase()) ||
      it.recipe.some((r) => lowerQ.includes(r.toLowerCase().replace('.', '')))
  );
  const mentionedComps = meta.comps.filter(
    (c) =>
      lowerQ.includes(c.nameVi.toLowerCase()) ||
      c.units.some((u) => lowerQ.includes(u.name.toLowerCase())) ||
      c.traits.some((t) => t.name.length >= 3 && lowerQ.includes(t.name.toLowerCase())) ||
      (lowerQ.includes('reroll') && !c.playstyle.toLowerCase().includes('fast')) ||
      (lowerQ.includes('fast') && c.playstyle.toLowerCase().includes('fast')) ||
      mentionedItems.some((mi) =>
        c.bisBuilds.some((b) => b.items.some((bi) => bi.toLowerCase() === mi.nameVi.toLowerCase()))
      )
  );

  const refUnits = (mentionedUnits.length > 0 ? mentionedUnits : allUnits).slice(0, 6);
  const refComps = (mentionedComps.length > 0 ? mentionedComps : meta.comps).slice(0, 4);
  const refItems = (mentionedItems.length > 0 ? mentionedItems : meta.items).slice(0, 6);

  const dataContext = [
    'SỐ LIỆU D1 ĐỘI HÌNH KHỚP CÂU HỎI:',
    ...refComps.map(
      (c) =>
        `- [${c.tier}] ${c.nameVi} (${c.playstyle}) · Avg ${c.avgPlace} · Top4 ${c.top4Rate}% · Win#1 ${c.winRate}% · BiS: ${c.bisBuilds.map((b) => `${b.unitName}[${b.items.join('+')}]`).join('; ')}`
    ),
    '',
    'SỐ LIỆU D1 TƯỚNG KHỚP CÂU HỎI:',
    ...refUnits.map(
      (u) =>
        `- ${u.nameVi} (${u.cost}G, ${u.traits.join('/')}) · Avg ${u.avgPlace} · Top4 ${u.top4Rate}% · Win#1 ${u.winRate}% · Đồ chuẩn: ${u.topItems.join(', ')}`
    ),
    '',
    'SỐ LIỆU D1 TRANG BỊ KHỚP CÂU HỎI:',
    ...refItems.map(
      (it) =>
        `- [${it.tier}] ${it.nameVi} (${it.recipe.join(' + ')}) · Avg ${it.avgPlace} · Top4 ${it.top4Rate}% · Win#1 ${it.winRate}%`
    ),
  ].join('\n');

  const systemPrompt = `Bạn là trợ lý Data Explorer thông minh của Tactician Desk.
Người chơi hỏi số liệu ĐTCL bằng tiếng Việt tự nhiên — HÃY TRẢ LỜI CHÍNH XÁC BẰNG SỐ LIỆU D1 BÊN DƯỚI (Avg, Top4%, Win#1%, công thức đồ BiS).
- Trả lời cực gọn, sắc bén (3–4 gạch đầu dòng, tối đa 160 từ), in đậm tên tướng/đồ và số liệu quan trọng.
- TUYỆT ĐỐI KHÔNG bịa hoặc đưa số liệu tỉ lệ thắng Lõi Công Nghệ (Augments).

${dataContext}`;

  try {
    const res = await callServerLlm(env, plan, systemPrompt, question, { fast: true });
    if (res.text) {
      return {
        answerMarkdown: res.text,
        referencedUnits: refUnits,
        referencedComps: refComps,
        referencedItems: refItems,
        modelUsed: res.modelUsed,
        providerUsed: res.providerUsed,
      };
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'explorer_ai_fallback',
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }

  // Rich statistical fallback grounded directly in D1 rows
  const topC = refComps[0];
  const secondC = refComps[1];
  const topU = refUnits[0];
  const topIt = refItems[0];

  const fallbackMd = `### Kết quả truy vấn từ D1 Meta Explorer
- **Đội hình nổi bật nhất khớp câu hỏi:** ${
    topC
      ? `**[${topC.tier}] ${topC.nameVi}** (${topC.playstyle}) — Avg **${topC.avgPlace}**, Top 4 **${topC.top4Rate}%**, Win #1 **${topC.winRate}%**${
          secondC ? `; xếp kế là **[${secondC.tier}] ${secondC.nameVi}** (Avg **${secondC.avgPlace}**, Top 4 **${secondC.top4Rate}%**).` : '.'
        }`
      : 'Chưa có bài khớp trực tiếp.'
  }
- **Tướng hiệu suất cao nhất liên quan:** ${
    topU
      ? `**${topU.nameVi} (${topU.cost}G)** — Avg **${topU.avgPlace}**, Top 4 **${topU.top4Rate}%** · Đồ chuẩn: \`${topU.topItems.join(' + ')}\`.`
      : 'Xem bảng tướng chi tiết bên dưới.'
  }
- **Trang bị ưu tiên theo thống kê:** ${
    topIt
      ? `**[${topIt.tier}] ${topIt.nameVi}** (\`${topIt.recipe.join(' + ')}\`) — Avg **${topIt.avgPlace}**, Top 4 **${topIt.top4Rate}%**.`
      : 'Ưu tiên ghép đồ công + thủ linh hoạt.'
  }`;

  return {
    answerMarkdown: fallbackMd,
    referencedUnits: refUnits,
    referencedComps: refComps,
    referencedItems: refItems,
    modelUsed: 'D1 Data Explorer',
    providerUsed: 'Nội bộ',
  };
}
