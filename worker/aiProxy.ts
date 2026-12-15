import { GoogleGenAI } from '@google/genai';
import { getTargetRankLabel } from './climbAnalytics';
import { resolveActiveAiConfig } from './quota';
import type {
  ClimbBenchmarkReport,
  ClimbDrill,
  OwnedMetaComp,
  OwnedMetaItem,
  PlayerAnalysisPayload,
  PlayerMatchRecord,
  TargetClimbRank,
} from './types';

function formatMetaBriefForPrompt(
  setLabel: string,
  comps: OwnedMetaComp[],
  items: OwnedMetaItem[]
): string {
  const compLines = comps.slice(0, 12).map((c) => {
    const bis = c.bisBuilds[0]
      ? ` | BiS ${c.bisBuilds[0].unitName}: ${c.bisBuilds[0].items.join(' + ')}`
      : '';
    return `- [${c.tier}] ${c.nameVi} (${c.playstyle}) — Avg ${c.avgPlace} | Top4 ${c.top4Rate}% | Win ${c.winRate}% | Tướng: ${c.units
      .map((u) => u.name)
      .join(', ')}${bis}`;
  });

  const itemLines = items
    .filter((it) => it.isCraftable && !it.isEmblem)
    .slice(0, 18)
    .map((it) => {
      const recipe = it.recipe.length === 2 ? ` = ${it.recipe.join(' + ')}` : '';
      return `- [${it.tier}] ${it.nameVi}${recipe} (Avg ${it.avgPlace}, Top4 ${it.top4Rate}%)`;
    });

  return [
    `DỮ LIỆU META ĐỘC QUYỀN TỪ HỆ THỐNG (${setLabel}):`,
    'TOP ĐỘI HÌNH META:',
    ...compLines,
    '',
    'CÔNG THỨC & CHỈ SỐ TRANG BỊ:',
    ...itemLines,
  ].join('\n');
}

export async function callServerLlm(
  env: Env,
  plan: 'free' | 'pro',
  systemInstruction: string,
  userPrompt: string,
  options?: { fast?: boolean }
): Promise<{ text: string; modelUsed: string; providerUsed: string }> {
  const cfg = resolveActiveAiConfig(env, plan, { fastOrVision: options?.fast });
  if (cfg.provider === 'none') {
    return { text: '', modelUsed: 'rule-engine', providerUsed: 'built-in' };
  }

  if (cfg.provider === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: cfg.apiKey });
    const interaction = await ai.interactions.create({
      model: cfg.model,
      system_instruction: systemInstruction,
      input: userPrompt,
      store: false,
    });
    return {
      text: interaction.output_text?.trim() || '',
      modelUsed: cfg.model,
      providerUsed: 'Google Gemini',
    };
  }

  const endpoint =
    cfg.provider === 'deepseek'
      ? 'https://api.deepseek.com/chat/completions'
      : cfg.provider === 'openrouter'
        ? 'https://openrouter.ai/api/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${cfg.apiKey}`,
  };
  if (cfg.provider === 'openrouter') {
    headers['X-Title'] = 'Tactician Desk — TFT AI Analytics';
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0.35,
      max_tokens: options?.fast ? 420 : 950,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`AI Provider lỗi HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const providerLabel =
    cfg.provider === 'deepseek'
      ? 'DeepSeek'
      : cfg.provider === 'openrouter'
        ? 'OpenRouter'
        : 'OpenAI';
  return {
    text: json.choices?.[0]?.message?.content?.trim() || '',
    modelUsed: cfg.model,
    providerUsed: providerLabel,
  };
}

function buildFallbackMatchReview(
  analysis: PlayerAnalysisPayload,
  comps: OwnedMetaComp[]
): string {
  const s = analysis.summary;
  const topComp = comps[0];
  const secondComp = comps[1];
  const bestTrait = s.favoriteTraits[0];
  const worstBotMatch = [...analysis.matches]
    .filter((m) => m.placement >= 5)
    .sort((a, b) => b.goldLeft - a.goldLeft)[0];

  const econDiagnosis =
    s.highGoldBot4Count > 0
      ? `Bạn có **${s.highGoldBot4Count}/${s.bot4Count} trận tụt Top 5–8 nhưng vẫn còn dư từ 25 vàng trở lên** (điển hình trận hạng #${worstBotMatch?.placement} chết với **${worstBotMatch?.goldLeft} vàng** chưa roll ở cấp ${worstBotMatch?.level}). Đây là dấu hiệu rõ nhất của việc tham mốc lợi tức 50 vàng mà không xả tiền ổn định bàn cờ khi máu xuống dưới 40.`
      : `Bạn quản lý việc xả tiền cuối trận khá tốt (trung bình còn **${s.avgGoldLeft} vàng** khi kết thúc trận), không bị chết non ôm tiền.`;

  const levelDiagnosis =
    s.avgLevel < 7.8
      ? `Cấp độ kết thúc trung bình **Lv ${s.avgLevel}** khá thấp so với nhịp Fast 8 của meta hiện tại — nên kiểm tra lại thói quen roll quá sớm ở Stage 3 khi chưa đủ cặp tướng.`
      : `Nhịp lên cấp trung bình **Lv ${s.avgLevel}** rất ổn, đủ khung tranh Top 1–2 ở giai đoạn cuối trận.`;

  return `### 1. Chẩn đoán phong độ (${analysis.profile.riotId})
- **Thứ hạng trung bình:** **${s.avgPlacement}** · **Tỉ lệ Top 4:** **${s.top4Rate}%** · **Tỉ lệ Top 1:** **${s.winRate}%** qua ${s.matchesAnalyzed} trận gần nhất.
- **Tộc/hệ đánh hiệu quả nhất:** ${bestTrait ? `**${bestTrait.name}** (${bestTrait.count} trận, hạng TB **${bestTrait.avgPlace}**)` : 'Chưa đủ mẫu thống kê'}.

### 2. Lỗi chí mạng cần sửa ngay
- **Kinh tế & Thời điểm xả tiền:** ${econDiagnosis}
- **Nhịp cấp độ:** ${levelDiagnosis}

### 3. Đối chiếu Meta & Hướng leo rank cho 5 trận tới
- Khi có khung bài khỏe đầu trận, ưu tiên bám trục các bài Tier S trong hệ thống như **${topComp ? `${topComp.nameVi} (Avg ${topComp.avgPlace}, ${topComp.playstyle})` : 'Cổ Điển Jhin'}** hoặc **${secondComp ? `${secondComp.nameVi} (Avg ${secondComp.avgPlace}, ${secondComp.playstyle})` : 'Dũng Sĩ Ashe'}**.
- Đặt quy tắc cứng cho 5 trận kế tiếp: **Khi máu tụt xuống dưới 35 HP ở Stage 4, xả toàn bộ tiền về 0–10 vàng để hoàn thiện dàn Tank 2 sao và Carry 2 sao**, tuyệt đối không ôm >25 vàng bị loại.

*(Đang chạy bộ phân tích định lượng nội bộ vì máy chủ chưa cài \`GEMINI_API_KEY\` / \`OPENAI_API_KEY\`. Cài secret trên Cloudflare Worker để bật phân tích ngôn ngữ sâu từ Gemini 4.)*`;
}

function buildFallbackStrategyAnswer(
  question: string,
  selectedComponents: string[],
  comps: OwnedMetaComp[],
  items: OwnedMetaItem[]
): string {
  const craftableMatches =
    selectedComponents.length >= 2
      ? items.filter(
          (it) =>
            it.isCraftable &&
            it.recipe.length === 2 &&
            it.recipe.every((part) => selectedComponents.includes(part))
        )
      : items.filter((it) => it.isCraftable).slice(0, 5);

  const itemSummary =
    craftableMatches.length > 0
      ? craftableMatches
          .slice(0, 4)
          .map((it) => `**${it.nameVi}** (\`${it.recipe.join(' + ')}\` · Avg ${it.avgPlace})`)
          .join(', ')
      : 'Chưa đủ 2 mảnh trùng công thức — nên ưu tiên giữ mảnh đa dụng như Cung Gỗ, Kiếm B.F., Giáp Lưới.';

  const recommendedComps = comps.slice(0, 2);

  return `### Gợi ý chiến thuật trước trận & định hướng ghép đồ
- **Câu hỏi của bạn:** "${question}"
- **Trang bị ghép ưu tiên từ mảnh đã chọn:** ${itemSummary}.
- **2 hướng bài Meta hợp nhịp nhất hiện tại:**
  ${recommendedComps
    .map(
      (c) =>
        `1. **[${c.tier}] ${c.nameVi} (${c.playstyle})** — Avg **${c.avgPlace}**, Top 4 **${c.top4Rate}%**. Đồ chủ lực: ${
          c.bisBuilds[0] ? `**${c.bisBuilds[0].unitName}** (${c.bisBuilds[0].items.join(' + ')})` : 'linh hoạt theo mảnh'
        }.`
    )
    .join('\n  ')}
- **Nguyên tắc giữ máu (Stage 2–3):** Ưu tiên ghép 1 món thủ sớm (Thú Tượng Thạch Giáp / Áo Choàng Lửa / Giáp Máu) kết hợp 1 món sát thương linh hoạt (Vô Cực Kiếm / Cuồng Đao / Shojin) để không bị mất chuỗi quá sâu trước vòng 4-2.

*(Phản hồi từ bộ quy tắc Meta D1 nội bộ — thêm \`GEMINI_API_KEY\` vào Cloudflare Worker secrets để mở khóa phân tích chiến thuật chuyên sâu bằng Gemini 4.)*`;
}

export async function generatePostGameReview(
  env: Env,
  plan: 'free' | 'pro',
  analysis: PlayerAnalysisPayload,
  comps: OwnedMetaComp[],
  items: OwnedMetaItem[]
): Promise<{ reviewMarkdown: string; modelUsed: string; providerUsed: string }> {
  const metaBrief = formatMetaBriefForPrompt(env.ACTIVE_SET_LABEL, comps, items);

  const matchLines = analysis.matches.slice(0, plan === 'pro' ? 15 : 8).map((m, idx) => {
    const topUnits = m.units
      .slice(0, 5)
      .map((u) => `${u.name}${u.tier}★${u.items.length ? `[${u.items.join(',')}]` : ''}`)
      .join(', ');
    const traits = m.traits
      .slice(0, 3)
      .map((t) => `${t.numUnits} ${t.name}`)
      .join(', ');
    return `Trận ${idx + 1}: Hạng #${m.placement} | Lv ${m.level} | Dư ${m.goldLeft} vàng | Tộc: ${traits} | Tướng: ${topUnits}`;
  });

  const systemPrompt = `Bạn là Huấn luyện viên Đấu Trường Chân Lý (TFT) trình độ Thách Đấu, chuyên phân tích HẬU TRẬN (Post-Game Review) để giúp người chơi cải thiện tư duy dài hạn.
Tuân thủ 100% chính sách Riot Games: chỉ phân tích lịch sử trận đã kết thúc và dữ liệu Meta tổng quan, KHÔNG đề cập hay bịa số liệu tỉ lệ thắng của Lõi Công Nghệ (Augments).
Trả lời bằng tiếng Việt sắc gọn, trực diện, cấu trúc 4 mục rõ ràng bằng Markdown:
### 1. Chẩn đoán phong độ tổng quan
### 2. 3 lỗi chí mạng lặp lại (chỉ đích danh trận & số vàng dư / cấp độ / đồ sai)
### 3. So sánh hướng bài & ghép đồ với Meta hiện tại
### 4. Bài tập cụ thể cho 5 trận kế tiếp

${metaBrief}`;

  const userPrompt = `Phân tích hồ sơ người chơi ${analysis.profile.riotId} (${analysis.profile.tier} ${analysis.profile.rank}, ${analysis.profile.leaguePoints} LP):
- Số trận: ${analysis.summary.matchesAnalyzed} | Hạng TB: ${analysis.summary.avgPlacement} | Top 4: ${analysis.summary.top4Rate}% | Top 1: ${analysis.summary.winRate}%
- Cấp TB: ${analysis.summary.avgLevel} | Vàng dư TB: ${analysis.summary.avgGoldLeft} | Số trận chết Top 5-8 còn ôm >=25 vàng: ${analysis.summary.highGoldBot4Count}/${analysis.summary.bot4Count}
- Tộc hay chơi: ${analysis.summary.favoriteTraits.map((t) => `${t.name} (${t.count} trận, TB ${t.avgPlace})`).join(', ')}
- Đồ hay ghép: ${analysis.summary.favoriteItems.map((i) => `${i.name} (${i.count} trận, TB ${i.avgPlace})`).join(', ')}

CHI TIẾT CÁC TRẬN GẦN NHẤT:
${matchLines.join('\n')}`;

  try {
    const res = await callServerLlm(env, plan, systemPrompt, userPrompt);
    if (res.text) {
      return {
        reviewMarkdown: res.text,
        modelUsed: res.modelUsed,
        providerUsed: res.providerUsed,
      };
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'post_game_ai_failed_fallback',
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }

  return {
    reviewMarkdown: buildFallbackMatchReview(analysis, comps),
    modelUsed: 'D1 Analytics Engine',
    providerUsed: 'Nội bộ',
  };
}

export async function generateStrategyAdvice(
  env: Env,
  plan: 'free' | 'pro',
  question: string,
  selectedComponents: string[],
  selectedCompId: string | undefined,
  comps: OwnedMetaComp[],
  items: OwnedMetaItem[],
  targetRank: TargetClimbRank = 'MASTER'
): Promise<{ answerMarkdown: string; modelUsed: string; providerUsed: string }> {
  const metaBrief = formatMetaBriefForPrompt(env.ACTIVE_SET_LABEL, comps, items);
  const focusComp = selectedCompId ? comps.find((c) => c.id === selectedCompId) : undefined;
  const rankLabel = getTargetRankLabel(targetRank);

  const focusBlock = focusComp
    ? `\nĐỘI HÌNH NGƯỜI DÙNG ĐANG NGHIÊN CỨU: [${focusComp.tier}] ${focusComp.nameVi} (${focusComp.playstyle}, Avg ${focusComp.avgPlace}, Top4 ${focusComp.top4Rate}%). Mốc cấp: ${focusComp.levelTimings.map((l) => `Lv${l.level}@${l.stageRound}`).join(', ')}.`
    : '';

  const compListBlock =
    selectedComponents.length > 0
      ? `\nMẢNH TRANG BỊ NGƯỜI DÙNG ĐANG MÔ PHỎNG TRÊN XƯỞNG GHÉP ĐỒ: ${selectedComponents.join(', ')}.`
      : '';

  const systemPrompt = `Bạn là Huấn luyện viên học thuật Đấu Trường Chân Lý (TFT) cho ứng dụng Web chuẩn chính sách Riot Games.
MỤC TIÊU RANK CỦA NGƯỜI CHƠI: ${rankLabel} (hãy điều chỉnh chiều sâu tư duy kinh tế, tempo và xoay bài đúng đẳng cấp này).
QUY TẮC BẮT BUỘC:
- Giải thích tư duy chiến thuật tổng quan, nguyên lý ghép trang bị, lộ trình lên cấp, điều kiện xoay bài và bài học trước/sau trận.
- Trích dẫn đúng số liệu Tier, Avg, Top 4%, công thức ghép đồ từ DỮ LIỆU META CỦA HỆ THỐNG bên dưới.
- TUYỆT ĐỐI KHÔNG bịa số liệu tỉ lệ thắng Lõi Công Nghệ (Augments).
- Trả lời tiếng Việt ngắn gọn, rõ ý, gạch đầu dòng dễ đọc (tối đa 220 từ).

${metaBrief}${focusBlock}${compListBlock}`;

  try {
    const res = await callServerLlm(env, plan, systemPrompt, question);
    if (res.text) {
      return {
        answerMarkdown: res.text,
        modelUsed: res.modelUsed,
        providerUsed: res.providerUsed,
      };
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'strategy_ai_failed_fallback',
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }

  return {
    answerMarkdown: buildFallbackStrategyAnswer(question, selectedComponents, comps, items),
    modelUsed: 'D1 Rule Engine',
    providerUsed: 'Nội bộ',
  };
}

export async function generateClimbRoadmap(
  env: Env,
  plan: 'free' | 'pro',
  analysis: PlayerAnalysisPayload,
  benchmark: ClimbBenchmarkReport,
  drills: ClimbDrill[],
  recommendedComps: OwnedMetaComp[],
  allComps: OwnedMetaComp[],
  items: OwnedMetaItem[]
): Promise<{ planMarkdown: string; modelUsed: string; providerUsed: string }> {
  const metaBrief = formatMetaBriefForPrompt(env.ACTIVE_SET_LABEL, allComps, items);
  const weakPillars = benchmark.pillars.filter((p) =>
    benchmark.weakestPillarIds.includes(p.id)
  );

  const systemPrompt = `Bạn là Huấn luyện viên Thách Đấu chuyên xây dựng **Giáo án Leo Rank 10 Trận** cho người chơi ĐTCL muốn bứt phá lên mốc ${benchmark.targetRankLabel}.
Tuân thủ 100% chính sách Riot Games (chỉ phân tích tư duy hậu trận, kinh tế, bể bài và trang bị — không đề cập winrate Lõi Công Nghệ).
Trả lời tiếng Việt gọn sắc, đúng 3 phần:
### 1. Chẩn đoán nút thắt chặn đường lên ${benchmark.targetRankLabel}
### 2. Quy tắc vàng phải tuân thủ trong 10 trận tới (theo 3 nhiệm vụ định lượng)
### 3. Cách vận hành bể 3 bài tủ theo từng mảnh đồ mở đầu

${metaBrief}`;

  const userPrompt = `Hồ sơ: ${analysis.profile.riotId} (${analysis.profile.tier} ${analysis.profile.rank} · ${analysis.profile.leaguePoints} LP)
Mục tiêu: ${benchmark.targetRankLabel} | Điểm tổng 6 trụ cột: ${benchmark.overallScore}/100
2 trụ cột yếu nhất: ${weakPillars.map((p) => `${p.label} (${p.score}/${p.targetScore}, hiện tại: ${p.currentMetric}, mục tiêu: ${p.targetMetric})`).join(' ; ')}
3 nhiệm vụ tự động đo lường: ${drills.map((d) => `${d.title}: hiện ${d.currentValue} vs mục tiêu ${d.comparator}${d.targetValue} ${d.unitLabel}`).join(' | ')}
Bể 3 bài tủ đề xuất: ${recommendedComps.map((c) => `[${c.tier}] ${c.nameVi} (${c.playstyle})`).join(', ')}`;

  try {
    const res = await callServerLlm(env, plan, systemPrompt, userPrompt);
    if (res.text) {
      return {
        planMarkdown: res.text,
        modelUsed: res.modelUsed,
        providerUsed: res.providerUsed,
      };
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'climb_roadmap_ai_failed_fallback',
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }

  const fallback = `### 1. Nút thắt lớn nhất chặn đường lên ${benchmark.targetRankLabel}
- Điểm tổng 6 trụ cột của bạn đang đạt **${benchmark.overallScore}/100** (${benchmark.estimatedClimbReadiness}).
- 2 điểm hụt LP mạnh nhất cần khóa chặt ngay:
${weakPillars.map((p) => `  - **${p.label} (${p.score}/${p.targetScore}):** Hiện tại \`${p.currentMetric}\` (chuẩn mục tiêu \`${p.targetMetric}\`). ${p.tip}`).join('\n')}

### 2. Quy tắc vàng cho chuỗi 10 trận tới
${drills.map((d, i) => `${i + 1}. **${d.title}:** ${d.actionHint} *(Đích đo tự động: \`${d.comparator} ${d.targetValue} ${d.unitLabel}\`)*`).join('\n')}

### 3. Bể 3 bài tủ cân bằng giúp xoay mượt mọi thế đồ
${recommendedComps
  .map(
    (c) =>
      `- **[${c.tier}] ${c.nameVi} (${c.playstyle} · Avg ${c.avgPlace}):** Ưu tiên khi ra đúng đồ chủ lực ${
        c.bisBuilds[0] ? `**${c.bisBuilds[0].unitName}** (\`${c.bisBuilds[0].items.join(' + ')}\`)` : 'từ Stage 2'
      }.`
  )
  .join('\n')}`;

  return {
    planMarkdown: fallback,
    modelUsed: 'D1 Climb Engine',
    providerUsed: 'Nội bộ',
  };
}

export async function generateSingleMatchAudit(
  env: Env,
  plan: 'free' | 'pro',
  match: PlayerMatchRecord,
  comps: OwnedMetaComp[],
  items: OwnedMetaItem[],
  targetRank: TargetClimbRank = 'MASTER'
): Promise<{ auditMarkdown: string; closestCompName: string | null; modelUsed: string; providerUsed: string }> {
  // Find closest Meta Comp in D1 by overlapping unit names
  const matchUnitSet = new Set(match.units.map((u) => u.name.toLowerCase()));
  const rankedMatches = comps
    .map((c) => {
      const overlap = c.units.filter((u) => matchUnitSet.has(u.name.toLowerCase())).length;
      return { comp: c, overlap };
    })
    .sort((a, b) => b.overlap - a.overlap || a.comp.avgPlace - b.comp.avgPlace);

  const closest = rankedMatches[0]?.overlap ? rankedMatches[0].comp : comps[0] ?? null;
  const metaBrief = formatMetaBriefForPrompt(env.ACTIVE_SET_LABEL, comps, items);

  const unitSummary = match.units
    .map((u) => `${u.name} (${u.tier}★${u.items.length ? `: ${u.items.join(' + ')}` : ''})`)
    .join(', ');

  const systemPrompt = `Bạn là Huấn luyện viên Thách Đấu mổ xẻ HẬU TRẬN cho 1 ván ĐTCL cụ thể (mục tiêu người chơi: ${getTargetRankLabel(targetRank)}).
Trả lời bằng tiếng Việt ngắn gọn, sắc bén đúng 3 gạch đầu dòng:
- **Nguyên nhân cốt lõi dẫn đến hạng #${match.placement}:** (phân tích vàng dư, cấp độ, số sao tướng chủ lực)
- **Soi mặt tướng & ghép đồ vs khung chuẩn:** (đối chiếu trực tiếp với bài gần nhất trong Meta D1)
- **Nếu đánh lại ván này để leo Top Rank:** (1 điều chỉnh cụ thể ở vòng 3-2 / 4-2 sẽ đổi cục diện)

${metaBrief}`;

  const userPrompt = `Mổ xẻ trận ${match.matchId}:
- Hạng: #${match.placement} | Cấp: Lv ${match.level} | Vàng dư khi kết thúc: ${match.goldLeft}G | Vòng cuối: Round ${match.lastRound} | Sát thương gây ra: ${match.totalDamageToPlayers}
- Tộc/hệ kích hoạt: ${match.traits.map((t) => `${t.numUnits} ${t.name}`).join(', ')}
- Mặt tướng & trang bị trên bàn: ${unitSummary}
- Bài Meta D1 gần nhất: ${closest ? `[${closest.tier}] ${closest.nameVi} (${closest.playstyle}) — BiS ${closest.bisBuilds.map((b) => `${b.unitName}: ${b.items.join(' + ')}`).join(' ; ')}` : 'Không rõ'}`;

  try {
    const res = await callServerLlm(env, plan, systemPrompt, userPrompt);
    if (res.text) {
      return {
        auditMarkdown: res.text,
        closestCompName: closest?.nameVi ?? null,
        modelUsed: res.modelUsed,
        providerUsed: res.providerUsed,
      };
    }
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'single_match_audit_failed_fallback',
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }

  const oneStarCarries = match.units.filter((u) => u.tier === 1 && u.items.length >= 1);
  const missingUnits = closest
    ? closest.units
        .filter((u) => !matchUnitSet.has(u.name.toLowerCase()))
        .slice(0, 3)
        .map((u) => u.name)
    : [];

  const fallback = `- **Nguyên nhân cốt lõi (Hạng #${match.placement}):** Kết thúc ở **Lv ${match.level}** với **${match.goldLeft} vàng dư**${
    match.placement >= 5 && match.goldLeft >= 20
      ? ` — bạn đã **ôm quá nhiều tiền chưa xả** trong khi trên bàn vẫn còn tướng cầm đồ ở mốc 1★ (${oneStarCarries.map((u) => u.name).join(', ') || 'chưa nâng cấp khung'}).`
      : match.placement <= 4
        ? ' — nhịp giữ máu và xả tiền ổn định, đủ khung vào Top 4.'
        : ' — thiếu sức mạnh đội hình giữa trận (vòng cuối R' + match.lastRound + ').'
  }
- **Soi mặt tướng & đồ vs chuẩn ${closest ? `[${closest.tier}] ${closest.nameVi}` : 'Meta D1'}:** ${
    closest
      ? `Khung chuẩn ưu tiên ${closest.bisBuilds[0] ? `**${closest.bisBuilds[0].unitName}** (\`${closest.bisBuilds[0].items.join(' + ')}\`)` : 'đủ 3 đồ Carry + 3 đồ Tank'}${
          missingUnits.length > 0 ? `; bàn của bạn còn thiếu mảnh ghép quan trọng: **${missingUnits.join(', ')}**.` : '.'
        }`
      : 'Kiểm tra lại sự cân bằng giữa đồ Carry và đồ Tank.'
  }
- **Nếu đánh lại ván này để leo ${getTargetRankLabel(targetRank)}:** ${
    match.placement >= 5 && match.goldLeft >= 20
      ? 'Xả toàn bộ lượng vàng dư ngay tại vòng 4-1/4-2 để hoàn thiện tối thiểu Carry 2★ + Tank chính 2★ trước khi tụt dưới 30 máu.'
      : match.level < 8
        ? 'Tránh roll dàn trải ở Lv7 nếu không chơi bài Reroll; tích lên Lv8 ở 4-2 để mở tỷ lệ ra tướng 4–5 tiền.'
        : 'Giữ máu đầu trận tốt hơn để lên Lv9 kẹp thêm tướng 5 tiền chốt Top 1–2.'
  }`;

  return {
    auditMarkdown: fallback,
    closestCompName: closest?.nameVi ?? null,
    modelUsed: 'D1 Match Auditor',
    providerUsed: 'Nội bộ',
  };
}
