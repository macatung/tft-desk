import { GoogleGenAI, Modality } from '@google/genai';
import { callServerLlm } from './aiProxy';
import { resolveActiveAiConfig } from './quota';
import type {
  CounterPositionPreset,
  LiveCoachMode,
  LiveQuickAskResult,
  LiveStageId,
  LiveTokenResponse,
  MyBoardAdviseRequest,
  MyBoardAdviseResult,
  OwnedMetaComp,
  OwnedMetaItem,
  PracticeSnapshotFocus,
  PracticeSnapshotResult,
} from './types';

function buildCompactMetaContext(
  setLabel: string,
  comps: OwnedMetaComp[],
  items: OwnedMetaItem[],
  activeCompId?: string
): string {
  const active = activeCompId ? comps.find((c) => c.id === activeCompId) : undefined;
  const activeBlock = active
    ? [
        `ĐỘI HÌNH ĐANG GHIM: [${active.tier}] ${active.nameVi} (${active.playstyle})`,
        `- Tướng: ${active.units.map((u) => `${u.name}${u.starPriority ? ' 3★' : ''}`).join(', ')}`,
        `- Đồ BiS: ${active.bisBuilds.map((b) => `${b.unitName}: ${b.items.join(' + ')}`).join(' | ')}`,
        `- Mốc cấp: ${active.levelTimings.map((l) => `Lv${l.level}@${l.stageRound}`).join(' → ')}`,
      ].join('\n')
    : 'Chưa ghim đội hình cụ thể.';

  const topComps = comps
    .slice(0, 8)
    .map(
      (c) =>
        `[${c.tier}] ${c.nameVi} (${c.playstyle}, Avg ${c.avgPlace}, Top4 ${c.top4Rate}%): ${c.units
          .slice(0, 6)
          .map((u) => u.name)
          .join(', ')} | BiS: ${c.bisBuilds[0] ? `${c.bisBuilds[0].unitName}[${c.bisBuilds[0].items.join('+')}]` : 'Linh hoạt'}`
    )
    .join('\n');

  const topItems = items
    .filter((i) => i.isCraftable && !i.isEmblem)
    .slice(0, 16)
    .map((i) => `${i.nameVi} = ${i.recipe.join(' + ')} (Avg ${i.avgPlace})`)
    .join('; ');

  return [
    `BỐI CẢNH META D1 (${setLabel}):`,
    activeBlock,
    '',
    'TOP META HIỆN TẠI:',
    topComps,
    '',
    'CÔNG THỨC TRANG BỊ:',
    topItems,
  ].join('\n');
}

function buildLiveSystemInstruction(
  mode: LiveCoachMode,
  metaContext: string,
  stage: LiveStageId
): string {
  if (mode === 'practice_vision') {
    return `Bạn là Huấn luyện viên ĐTCL (TFT) thời gian thực trong CHẾ ĐỘ LUYỆN TẬP / ĐẤU THƯỜNG / PHÂN TÍCH VOD.
Người chơi đang ở vòng ${stage}.
Quy tắc phản hồi giọng nói tiếng Việt:
- Trả lời cực ngắn gọn, sắc bén trong 2–3 câu (tối đa 55 từ) để nghe kịp trong 30 giây.
- Ưu tiên: (1) Mốc kinh tế / xả tiền giữ máu, (2) Món trang bị nên ghép ngay, (3) Định hướng chốt bài hoặc xếp tuyến đầu/sau.
- TUYỆT ĐỐI KHÔNG bịa hay đọc số liệu tỉ lệ thắng Lõi Công Nghệ (Augments).

${metaContext}`;
  }

  return `Bạn là Sổ Tay Giọng Nói Tra Cứu Tĩnh của Tactician Desk (CHẾ ĐỘ RANKED SAFE — 100% CHUẨN RIOT POLICY).
Người chơi đang tham khảo sổ tay ở vòng ${stage}.
Quy tắc bắt buộc:
- Chỉ trả lời kiến thức sổ tay tĩnh từ bảng Meta D1 (đồ chuẩn BiS, công thức ghép mảnh đồ, mốc lên cấp tiêu chuẩn, khung tướng mẫu, giải thích tộc hệ).
- Trả lời bằng tiếng Việt siêu ngắn gọn 1–2 câu (tối đa 40 từ) để đọc nhanh không làm mất tập trung.
- TUYỆT ĐỐI KHÔNG đưa ra tỉ lệ thắng Lõi Công Nghệ và không giả vờ đọc trạng thái đối thủ.

${metaContext}`;
}

export async function mintGeminiLiveEphemeralToken(
  env: Env,
  mode: LiveCoachMode,
  stage: LiveStageId,
  comps: OwnedMetaComp[],
  items: OwnedMetaItem[],
  activeCompId?: string,
  sessionApiKey?: string
): Promise<LiveTokenResponse> {
  const apiKey = (env.GEMINI_API_KEY || sessionApiKey || '').trim();
  const model = 'gemini-4-live';
  const metaContext = buildCompactMetaContext(
    env.ACTIVE_SET_LABEL || 'Set 19',
    comps,
    items,
    activeCompId
  );
  const systemInstruction = buildLiveSystemInstruction(mode, metaContext, stage);

  if (!apiKey) {
    const hasDeepSeek = Boolean((env.DEEPSEEK_API_KEY || '').trim());
    return {
      supported: false,
      model,
      mode,
      systemBrief: systemInstruction,
      fallbackReason: hasDeepSeek
        ? 'Đang chạy DeepSeek API — Voice Push-to-Talk dùng Web Speech vi-VN + deepseek-flash + TTS trình duyệt (miễn phí 100% tiền audio). Nếu muốn thêm WebSocket Audio 2 chiều, bổ sung GEMINI_API_KEY.'
        : 'Chưa cấu hình GEMINI_API_KEY cho Audio WebSocket — hệ thống tự động dùng Voice Web Speech vi-VN + DeepSeek/D1 không tốn phí audio.',
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: 'v1beta' },
    });

    const expireTime = new Date(Date.now() + 25 * 60 * 1000).toISOString();
    const newSessionExpireTime = new Date(Date.now() + 2 * 60 * 1000).toISOString();

    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime,
        newSessionExpireTime,
        liveConnectConstraints: {
          model,
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: {
              parts: [{ text: systemInstruction }],
            },
          },
        },
      },
    });

    if (!token?.name) {
      throw new Error('Gemini không trả về tên Ephemeral Token.');
    }

    return {
      supported: true,
      token: token.name,
      model,
      expiresAt: Date.now() + 25 * 60 * 1000,
      mode,
    };
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'gemini_live_token_fallback',
        mode,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return {
      supported: false,
      model,
      mode,
      fallbackReason:
        err instanceof Error
          ? `Không tạo được Ephemeral Token Gemini 4 Live (${err.message.slice(0, 120)}). Đang dùng chế độ Voice D1 dự phòng.`
          : 'Không tạo được Ephemeral Token Gemini 4 Live. Đang dùng chế độ Voice D1 dự phòng.',
    };
  }
}

function buildInstantD1QuickAnswer(
  question: string,
  stage: LiveStageId,
  selectedComponents: string[],
  activeComp: OwnedMetaComp | undefined,
  comps: OwnedMetaComp[],
  items: OwnedMetaItem[]
): { answerText: string; answerMarkdown: string; suggestedCompId: string | null } {
  const q = question.toLowerCase();

  // 1. Check direct comp/unit mention in question
  const mentionedComp = comps.find(
    (c) =>
      q.includes(c.nameVi.toLowerCase()) ||
      c.units.some((u) => u.name.length >= 3 && q.includes(u.name.toLowerCase()))
  );
  const targetComp = mentionedComp ?? activeComp ?? comps[0];

  // 2. Level timing question
  if (/(cấp|level|lv|lên cấp|roll|xả tiền|mốc)/i.test(q) && targetComp) {
    const curve = targetComp.levelTimings
      .map((t) => `Lv${t.level} ở ${t.stageRound}`)
      .join(', ');
    const text = `Bài ${targetComp.nameVi} (${targetComp.playstyle}): ${curve || 'Lv6 ở 3-2, Lv8 ở 4-2'}. Vòng ${stage} ưu tiên giữ mốc lợi tức và máu ổn định.`;
    return {
      answerText: text,
      answerMarkdown: `**Nhịp cấp ${targetComp.nameVi} (${targetComp.playstyle}):** ${curve || 'Lv6@3-2 → Lv8@4-2'}. Tại vòng **${stage}**, giữ lợi tức và không để rơi dưới 30 máu mới xả tiền.`,
      suggestedCompId: targetComp.id,
    };
  }

  // 3. Component crafting / slam question
  if (/(ghép|mảnh|slam|đồ đầu|cung|kiếm|gậy|nước mắt|giáp|đai|găng|áo choàng)/i.test(q)) {
    const counts = new Map<string, number>();
    for (const c of selectedComponents) {
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    const craftable = items
      .filter((it) => {
        if (!it.isCraftable || it.recipe.length !== 2) return false;
        const [a, b] = it.recipe;
        if (a === b) return (counts.get(a) ?? 0) >= 2;
        return (counts.get(a) ?? 0) >= 1 && (counts.get(b) ?? 0) >= 1;
      })
      .sort((a, b) => a.avgPlace - b.avgPlace);

    if (craftable.length > 0) {
      const top2 = craftable.slice(0, 2);
      const text = `Từ mảnh hiện có, ghép ngay ${top2[0].nameVi} (${top2[0].recipe.join(' + ')}, Avg ${top2[0].avgPlace})${
        top2[1] ? ` hoặc ${top2[1].nameVi} (${top2[1].recipe.join(' + ')})` : ''
      } để giữ máu.`;
      return {
        answerText: text,
        answerMarkdown: `**Ưu tiên Slam giữ máu:** **${top2[0].nameVi}** (\`${top2[0].recipe.join(' + ')}\`, Avg ${top2[0].avgPlace})${
          top2[1] ? ` · Phương án 2: **${top2[1].nameVi}** (\`${top2[1].recipe.join(' + ')}\`)` : ''
        }.`,
        suggestedCompId: targetComp?.id ?? null,
      };
    }
  }

  // 4. BiS items for Carry / Tank
  if (/(đồ|bis|trang bị|carry|tank|chủ lực)/i.test(q) && targetComp) {
    const mainBis = targetComp.bisBuilds[0];
    const tankBis = targetComp.bisBuilds[1];
    const text = mainBis
      ? `Đồ chuẩn ${mainBis.unitName} bài ${targetComp.nameVi}: ${mainBis.items.join(', ')}.${
          tankBis ? ` Tank ${tankBis.unitName}: ${tankBis.items.slice(0, 2).join(', ')}.` : ''
        }`
      : `Bài ${targetComp.nameVi} ưu tiên ghép đồ công cho Carry chính và 1 món chống chịu tuyến đầu.`;
    return {
      answerText: text,
      answerMarkdown: mainBis
        ? `**Đồ chuẩn ${targetComp.nameVi}:** **${mainBis.unitName}** → \`${mainBis.items.join(' + ')}\`${
            tankBis ? ` · **${tankBis.unitName}** → \`${tankBis.items.join(' + ')}\`` : ''
          }.`
        : text,
      suggestedCompId: targetComp.id,
    };
  }

  // 5. General quick pivot / recommendation
  if (targetComp) {
    const coreNames = targetComp.units.slice(0, 4).map((u) => u.name).join(', ');
    const bis = targetComp.bisBuilds[0]?.items.slice(0, 2).join(' + ') || 'đồ công linh hoạt';
    const text = `Khung gợi ý vòng ${stage}: ${targetComp.nameVi} (Top 4 ${targetComp.top4Rate}%). Khung chính gồm ${coreNames}, ưu tiên ${bis}.`;
    return {
      answerText: text,
      answerMarkdown: `**Sổ tay vòng ${stage} — [${targetComp.tier}] ${targetComp.nameVi}** (Top 4 **${targetComp.top4Rate}%**, ${targetComp.playstyle}): giữ khung **${coreNames}**, ưu tiên ghép \`${bis}\`.`,
      suggestedCompId: targetComp.id,
    };
  }

  const fallback = 'Chọn 2 mảnh đồ hoặc ghim 1 đội hình Meta để tra cứu đồ chuẩn và mốc cấp tức thì.';
  return { answerText: fallback, answerMarkdown: fallback, suggestedCompId: null };
}

export async function answerQuickVoiceLookup(
  env: Env,
  plan: 'free' | 'pro',
  params: {
    question: string;
    mode: LiveCoachMode;
    stage: LiveStageId;
    selectedComponents: string[];
    activeCompId?: string;
  },
  comps: OwnedMetaComp[],
  items: OwnedMetaItem[]
): Promise<LiveQuickAskResult> {
  const activeComp = params.activeCompId
    ? comps.find((c) => c.id === params.activeCompId)
    : undefined;
  const aiCfg = resolveActiveAiConfig(env, plan);

  if (aiCfg.provider !== 'none') {
    const metaContext = buildCompactMetaContext(
      env.ACTIVE_SET_LABEL || 'Set 19',
      comps,
      items,
      params.activeCompId
    );
    const systemPrompt = buildLiveSystemInstruction(params.mode, metaContext, params.stage);
    const userPrompt = `Vòng ${params.stage}. Mảnh đồ đang chọn: ${
      params.selectedComponents.join(', ') || 'Chưa chọn'
    }. Câu hỏi nhanh của người chơi: "${params.question}"`;

    try {
      const llm = await callServerLlm(env, plan, systemPrompt, userPrompt, { fast: true });
      if (llm.text) {
        const plainSpeech = llm.text
          .replace(/[*_`#>-]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        return {
          answerText: plainSpeech,
          answerMarkdown: llm.text,
          suggestedCompId: activeComp?.id ?? null,
          modelUsed: llm.modelUsed,
          providerUsed: llm.providerUsed,
        };
      }
    } catch (err) {
      console.error(
        JSON.stringify({
          message: 'live_quick_ask_fallback',
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  const instant = buildInstantD1QuickAnswer(
    params.question,
    params.stage,
    params.selectedComponents,
    activeComp,
    comps,
    items
  );
  return {
    ...instant,
    modelUsed: 'D1 Instant Voice Reference',
    providerUsed: 'Nội bộ (0ms)',
  };
}

function detectPresetFromText(text: string): CounterPositionPreset | null {
  const lower = text.toLowerCase();
  if (/\[preset:anti_assassin\]|chống sát thủ|bo góc|bọc carry/i.test(lower)) {
    return 'anti_assassin';
  }
  if (/\[preset:spread_aoe\]|tản đội hình|né aoe|khống chế diện rộng|tách góc/i.test(lower)) {
    return 'spread_aoe';
  }
  if (/\[preset:focus_left\]|dồn cánh trái|tập trung bên trái/i.test(lower)) {
    return 'focus_left';
  }
  if (/\[preset:focus_right\]|dồn cánh phải|tập trung bên phải/i.test(lower)) {
    return 'focus_right';
  }
  if (/\[preset:mirror\]|lật gương|đổi góc|đảo cánh|chéo góc/i.test(lower)) {
    return 'mirror';
  }
  return null;
}

export async function analyzePracticeSnapshot(
  env: Env,
  plan: 'free' | 'pro',
  params: {
    images: string[];
    mimeType: string;
    focus: PracticeSnapshotFocus;
    stage: LiveStageId;
    note?: string;
    activeCompId?: string;
    selectedComponents?: string[];
    contestedCompNames?: string[];
    sessionApiKey?: string;
  },
  comps: OwnedMetaComp[],
  items: OwnedMetaItem[]
): Promise<PracticeSnapshotResult> {
  const cleanedImages = params.images
    .map((img) => img.replace(/^data:image\/[a-zA-Z+]+;base64,/, '').trim())
    .filter((img) => img.length > 100)
    .slice(0, 3);

  const mime = params.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
  const sessionKey = (params.sessionApiKey || '').trim();
  const deepseekKey =
    (env.DEEPSEEK_API_KEY || '').trim() || (sessionKey.startsWith('sk-') ? sessionKey : '');
  const geminiKey =
    (env.GEMINI_API_KEY || '').trim() || (sessionKey.startsWith('AIza') ? sessionKey : '');

  const preferredProvider = (env.AI_PROVIDER || 'deepseek').toLowerCase();
  const useDeepSeekVision =
    Boolean(deepseekKey) && (preferredProvider === 'deepseek' || !geminiKey || sessionKey.startsWith('sk-'));

  const deepseekVisionModel = env.AI_MODEL_VISION || 'deepseek-flash';
  const geminiVisionModel =
    plan === 'pro' ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';

  const metaContext = buildCompactMetaContext(
    env.ACTIVE_SET_LABEL || 'Set 19',
    comps,
    items,
    params.activeCompId
  );

  const activeComp = params.activeCompId
    ? comps.find((c) => c.id === params.activeCompId) ?? comps[0]
    : comps[0];

  const focusPrompts: Record<PracticeSnapshotFocus, string> = {
    my_board: `MỤC TIÊU: Phân tích BÀN CỜ CỦA NGƯỜI CHƠI ở vòng ${params.stage} từ ${cleanedImages.length} ảnh chụp chế độ Luyện tập / Đấu Thường / VOD.
Trả lời cực gọn đúng 3 gạch đầu dòng (tối đa 125 từ) bằng tiếng Việt:
- **Kinh tế & Máu:** Nhận xét lượng vàng, cấp độ và nên giữ lợi tức hay xả tiền giữ máu.
- **Món đồ nên ghép ngay (Slam):** Dựa vào mảnh đồ/tướng nhìn thấy trong ảnh đối chiếu Meta D1.
- **Mục tiêu vòng kế tiếp:** Giữ khung hay đẩy cấp/nâng sao tướng nào trước.`,

    scout_contested: `MỤC TIÊU: SOI BÀI ĐỐI THỦ & CHỐNG TRANH BÀI (LOBBY SCOUT) ở vòng ${params.stage} từ ${cleanedImages.length} ảnh chụp bàn đối thủ (chế độ Luyện tập / Đấu Thường / VOD).
Người chơi đang ghim bài: ${activeComp ? `${activeComp.nameVi} (${activeComp.playstyle})` : 'Chưa ghim'}.
Mảnh đồ người chơi đang cầm: ${(params.selectedComponents ?? []).join(', ') || 'Chưa chọn'}.
Trả lời cực gọn đúng 3 gạch đầu dòng (tối đa 135 từ) bằng tiếng Việt:
- **Bài & Tướng đối thủ đang chơi trong ảnh:** Liệt kê rõ đội hình/tộc hệ và chủ lực đối thủ đang giữ.
- **Mức độ tranh bài (Contested):** Có bị đụng chủ lực/tộc hệ với bài của người chơi không? Nên đánh đè (roll trước) hay xoay bài?
- **Đề xuất bài Xoay Giữ Nguyên Đồ (Uncontested Pivot):** Chọn đúng 1–2 bài từ bảng Meta D1 tận dụng lại đồ hiện có và ít bị tranh nhất.`,

    counter_position: `MỤC TIÊU: SOI VỊ TRÍ XẾP TƯỚNG ĐỐI THỦ & ĐỀ XUẤT XẾP COUNTER 4×7 ở vòng ${params.stage} từ ${cleanedImages.length} ảnh chụp bàn đối thủ (chế độ Luyện tập / Đấu Thường / VOD).
Đội hình người chơi đang chơi: ${activeComp ? activeComp.nameVi : 'Khung bài hiện tại'}.
Trả lời cực gọn đúng 3 gạch đầu dòng (tối đa 135 từ) bằng tiếng Việt:
- **Đọc bố cục đối thủ trong ảnh:** Carry chính nằm góc trái hay góc phải Hàng 4? Tank chính và tướng khống chế/Sát thủ nằm cánh nào?
- **Cách xếp Counter 4×7 cho bàn mình:** Chỉ rõ Carry mình đặt góc nào (cùng phía để bắn sớm hay chéo góc né AoE/khống chế), Tank chính kéo sang cột nào.
- **Thế xếp 1-click đề xuất:** Ghi đúng 1 thẻ trong dấu ngoặc vuông ở cuối câu: \`[PRESET:mirror]\` hoặc \`[PRESET:spread_aoe]\` hoặc \`[PRESET:anti_assassin]\` hoặc \`[PRESET:focus_left]\` hoặc \`[PRESET:focus_right]\`.`,
  };

  const fullPromptText = `${focusPrompts[params.focus]}${
    params.note ? `\nGhi chú thêm từ người chơi: "${params.note}".` : ''
  }${
    params.contestedCompNames?.length
      ? `\nCác bài người chơi đã tự đánh dấu bị tranh: ${params.contestedCompNames.join(', ')}.`
      : ''
  }
TUYỆT ĐỐI KHÔNG bịa số liệu tỉ lệ thắng Lõi Công Nghệ.

${metaContext}`;

  // 1. Primary path: DeepSeek Vision (deepseek-flash — OpenAI-compatible multimodal image_url)
  if (useDeepSeekVision && cleanedImages.length > 0) {
    try {
      const contentParts: Array<
        { type: 'image_url'; image_url: { url: string } } | { type: 'text'; text: string }
      > = [
        ...cleanedImages.map((data) => ({
          type: 'image_url' as const,
          image_url: { url: `data:${mime};base64,${data}` },
        })),
        { type: 'text', text: fullPromptText },
      ];

      const res = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${deepseekKey}`,
        },
        body: JSON.stringify({
          model: deepseekVisionModel,
          temperature: 0.3,
          max_tokens: 520,
          messages: [
            {
              role: 'system',
              content:
                'Bạn là Huấn luyện viên ĐTCL (TFT) phân tích ảnh chụp màn hình chế độ luyện tập cực gọn bằng tiếng Việt.',
            },
            {
              role: 'user',
              content: contentParts,
            },
          ],
        }),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`DeepSeek Vision HTTP ${res.status}: ${errBody.slice(0, 160)}`);
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const out = json.choices?.[0]?.message?.content?.trim();
      if (out) {
        const recommendedPreset =
          params.focus === 'counter_position' ? detectPresetFromText(out) : null;
        const matchedComp = comps.find(
          (c) => c.id !== activeComp?.id && out.toLowerCase().includes(c.nameVi.toLowerCase())
        );
        return {
          analysisMarkdown: out.replace(/\[PRESET:[a-z_]+\]/gi, '').trim(),
          focus: params.focus,
          recommendedPreset,
          recommendedCompId: matchedComp?.id ?? null,
          framesAnalyzed: cleanedImages.length,
          modelUsed: deepseekVisionModel,
          providerUsed: 'DeepSeek Vision',
        };
      }
    } catch (err) {
      console.error(
        JSON.stringify({
          message: 'deepseek_vision_fallback',
          focus: params.focus,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  // 2. Secondary path: Google Gemini Vision (if GEMINI_API_KEY or AIza... session key is set)
  if (geminiKey && cleanedImages.length > 0) {
    try {
      const ai = new GoogleGenAI({ apiKey: geminiKey });
      const inputParts: Array<
        { type: 'image'; mime_type: 'image/jpeg' | 'image/png'; data: string } | { type: 'text'; text: string }
      > = [
        ...cleanedImages.map((data) => ({
          type: 'image' as const,
          mime_type: mime as 'image/jpeg' | 'image/png',
          data,
        })),
        { type: 'text', text: fullPromptText },
      ];

      const interaction = await ai.interactions.create({
        model: geminiVisionModel,
        input: inputParts,
        store: false,
      });

      const out = interaction.output_text?.trim();
      if (out) {
        const recommendedPreset =
          params.focus === 'counter_position' ? detectPresetFromText(out) : null;
        const matchedComp = comps.find(
          (c) => c.id !== activeComp?.id && out.toLowerCase().includes(c.nameVi.toLowerCase())
        );
        return {
          analysisMarkdown: out.replace(/\[PRESET:[a-z_]+\]/gi, '').trim(),
          focus: params.focus,
          recommendedPreset,
          recommendedCompId: matchedComp?.id ?? null,
          framesAnalyzed: cleanedImages.length,
          modelUsed: geminiVisionModel,
          providerUsed: 'Google Gemini Vision',
        };
      }
    } catch (err) {
      console.error(
        JSON.stringify({
          message: 'practice_snapshot_vision_fallback',
          focus: params.focus,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  // Deterministic helpful fallback when neither DEEPSEEK_API_KEY nor GEMINI_API_KEY is configured
  const uncontestedAlt =
    comps.find(
      (c) =>
        c.id !== activeComp?.id &&
        !(params.contestedCompNames ?? []).includes(c.nameVi)
    ) ?? comps[1] ?? comps[0];

  if (params.focus === 'counter_position') {
    return {
      analysisMarkdown: `### Soi vị trí Counter (${cleanedImages.length} ảnh · Chưa gắn DEEPSEEK_API_KEY)
- **Để DeepSeek Vision (\`deepseek-flash\`) nhìn trực tiếp vị trí từng tướng trong ảnh:** Dán \`DEEPSEEK_API_KEY\` (\`sk-...\`) vào \`.dev.vars\` / Cloudflare Secret hoặc ô khóa phiên tạm phía trên.
- **Mẹo xếp Counter nhanh vòng ${params.stage}:** Nếu thấy Carry địch đứng cùng góc với bạn mà bên họ có khống chế diện rộng (AoE), bấm ngay nút **Tản đội hình né AoE** hoặc **Lật gương 4×7** bên trên.
- **Đề xuất áp dụng nhanh:** Bạn có thể bấm nút bên dưới để áp dụng thế xếp **Lật gương 4×7** đồng bộ thẳng ra cửa sổ nổi PiP.`,
      focus: params.focus,
      recommendedPreset: 'mirror',
      recommendedCompId: null,
      framesAnalyzed: cleanedImages.length,
      modelUsed: 'Counter Guide (Chưa cài DeepSeek Vision Key)',
      providerUsed: 'Nội bộ',
    };
  }

  if (params.focus === 'scout_contested') {
    return {
      analysisMarkdown: `### Soi bài địch & Xoay bài (${cleanedImages.length} ảnh · Chưa gắn DEEPSEEK_API_KEY)
- **Để DeepSeek Vision (\`deepseek-flash\`) đọc mặt tướng trên ảnh bàn đối thủ:** Dán \`DEEPSEEK_API_KEY\` (\`sk-...\`) vào \`.dev.vars\` / Cloudflare Secret hoặc ô khóa phiên tạm phía trên.
- **Dùng ngay Lobby Scout 0ms (không cần key):** Ở cột bên trái, bấm nút **Bị tranh** lên bài đối thủ đang chơi — hệ thống lập tức lọc ra bài Uncontested giữ nguyên đồ ghép được!
- **Gợi ý bài xoay thay thế nổi bật từ D1:** ${
        uncontestedAlt
          ? `**[${uncontestedAlt.tier}] ${uncontestedAlt.nameVi}** (${uncontestedAlt.playstyle}, Top 4 ${uncontestedAlt.top4Rate}%).`
          : 'Xem cột Snap-Pivot bên trái.'
      }`,
      focus: params.focus,
      recommendedPreset: null,
      recommendedCompId: uncontestedAlt?.id ?? null,
      framesAnalyzed: cleanedImages.length,
      modelUsed: 'Scout Fallback (Chưa cài DeepSeek Vision Key)',
      providerUsed: 'Nội bộ',
    };
  }

  return {
    analysisMarkdown: `### Phân tích bàn mình vòng ${params.stage} (${cleanedImages.length} ảnh · Chưa gắn DEEPSEEK_API_KEY)
- **Để DeepSeek Vision (\`deepseek-flash\`) nhìn trực tiếp khung hình:** Thêm \`DEEPSEEK_API_KEY\` vào \`.dev.vars\` / Cloudflare Secret hoặc dán tạm \`sk-...\` ở ô bên trên.
- **Checklist nhanh vòng ${params.stage}:** Kiểm tra mốc lợi tức (30G–50G ở Stage 3, xả tiền Lv8 ở 4-2 nếu chơi Fast 8) và ghép trước 1 món sát thương + 1 món chống chịu giữ máu.
- **Bài tham chiếu hiện tại:** ${
      activeComp
        ? `**[${activeComp.tier}] ${activeComp.nameVi}** (${activeComp.playstyle}, Top 4 ${activeComp.top4Rate}%).`
        : 'Xem Top 3 bài gợi ý ở cột bên trái.'
    }`,
    focus: params.focus,
    recommendedPreset: null,
    recommendedCompId: activeComp?.id ?? null,
    framesAnalyzed: cleanedImages.length,
    modelUsed: 'Practice Checklist (Chưa cài DeepSeek Key)',
    providerUsed: 'Nội bộ',
  };
}

export async function adviseMyCurrentBoard(
  env: Env,
  plan: 'free' | 'pro',
  req: MyBoardAdviseRequest,
  comps: OwnedMetaComp[],
  items: OwnedMetaItem[]
): Promise<MyBoardAdviseResult> {
  const boardDesc =
    req.board.length > 0
      ? req.board
          .map(
            (u) =>
              `${u.unitName} ${u.stars}★ (${u.cost}G, H${u.row + 1}·Ô${u.col + 1}${
                u.items.length ? `, Đồ: ${u.items.join(' + ')}` : ''
              })`
          )
          .join('; ')
      : 'Chưa xếp tướng lên sân';

  const benchDesc =
    req.bench.length > 0
      ? req.bench.map((b) => `${b.unitName} ${b.stars}★ (${b.cost}G)`).join(', ')
      : 'Trống';

  const looseDesc =
    req.looseComponents.length > 0 ? req.looseComponents.join(', ') : 'Không có mảnh rời';

  const metaContext = buildCompactMetaContext(
    env.ACTIVE_SET_LABEL || 'Set 19',
    comps,
    items,
    req.targetCompId
  );

  // If user attached a screenshot of their live board, route through Vision first!
  if (req.imageBase64 && req.imageBase64.length > 120) {
    const snap = await analyzePracticeSnapshot(
      env,
      plan,
      {
        images: [req.imageBase64],
        mimeType: 'image/jpeg',
        focus: 'my_board',
        stage: req.stage,
        note: `Sân hiện tại: ${boardDesc}. Hàng chờ: ${benchDesc}. Mảnh rời: ${looseDesc}. Lv${req.level}, ${req.gold}G, ${req.hp}HP.${
          req.note ? ` ${req.note}` : ''
        }`,
        activeCompId: req.targetCompId,
        selectedComponents: req.looseComponents,
        sessionApiKey: req.sessionApiKey,
      },
      comps,
      items
    );
    return {
      adviceMarkdown: snap.analysisMarkdown,
      recommendedCompId: snap.recommendedCompId,
      modelUsed: snap.modelUsed,
      providerUsed: snap.providerUsed,
    };
  }

  const systemPrompt = `Bạn là Huấn luyện viên ĐTCL (TFT) trình độ Thách Đấu đang xem trực tiếp BÀN CỜ HIỆN TẠI của người chơi.
Hãy đưa ra ĐÚNG 3 HÀNH ĐỘNG NGAY LẬP TỨC (ngắn gọn, súc tích tối đa 145 từ bằng tiếng Việt):
- **1. Mua / Bán / Thêm tướng (+1):** Nên cho con nào từ hàng chờ vào sân, bán thay con nào yếu nhất hoặc tìm thêm tướng nào ở cấp tiếp theo.
- **2. Ghép đồ & Lắp lên ai:** Từ các mảnh đồ rời hiện có, ghép món nào ngay và lắp lên ĐÚNG tướng nào đang có trên bàn (hoặc chờ ghép món gì).
- **3. Nhịp Kinh tế & Đích đến Top 4:** Với Lv${req.level}, ${req.gold}G, ${req.hp}HP tại vòng ${req.stage} thì nên roll, lên cấp hay giữ lợi tức — và chốt hướng bài nào từ Meta D1.
TUYỆT ĐỐI KHÔNG bịa tỉ lệ thắng Lõi Công Nghệ.

${metaContext}`;

  const streakLabel =
    typeof req.streak === 'number'
      ? req.streak > 0
        ? `Chuỗi thắng +${req.streak}`
        : req.streak < 0
          ? `Chuỗi thua ${req.streak}`
          : 'Thắng-thua xen kẽ (0)'
      : 'Chưa khai báo';
  const shopDesc =
    req.shopUnits && req.shopUnits.length > 0 ? req.shopUnits.join(', ') : 'Chưa nhập Shop';

  const userPrompt = `TRẠNG THÁI BÀN CỜ HIỆN TẠI CỦA TÔI:
- Vòng: ${req.stage} | Cấp: Lv${req.level} | Vàng: ${req.gold}G | Máu: ${req.hp} HP | Chuỗi: ${streakLabel}
- Trên sân (${req.board.length} tướng): ${boardDesc}
- Hàng chờ (${req.bench.length} tướng): ${benchDesc}
- Cửa hàng (Shop): ${shopDesc}
- Mảnh đồ rời: ${looseDesc}${req.rewardSummary ? `\n- Kết quả hàm toán Reward Engine (0ms): ${req.rewardSummary}` : ''}${req.unlockSummary ? `\n- Mở khóa tướng Mùa 19 (32 tướng khóa): ${req.unlockSummary}` : ''}${req.note ? `\n- Câu hỏi thêm: ${req.note}` : ''}`;

  // Support optional session BYOK DeepSeek key cleanly too
  const sessionKey = (req.sessionApiKey || '').trim();
  const hasServerAi = resolveActiveAiConfig(env, plan, { fastOrVision: true }).provider !== 'none';

  if (hasServerAi) {
    try {
      const llm = await callServerLlm(env, plan, systemPrompt, userPrompt, { fast: true });
      if (llm.text) {
        const matched = comps.find((c) => llm.text.toLowerCase().includes(c.nameVi.toLowerCase()));
        return {
          adviceMarkdown: llm.text,
          recommendedCompId: matched?.id ?? req.targetCompId ?? null,
          modelUsed: llm.modelUsed,
          providerUsed: llm.providerUsed,
        };
      }
    } catch (err) {
      console.error(
        JSON.stringify({
          message: 'my_board_advise_fallback',
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  } else if (sessionKey.startsWith('sk-')) {
    try {
      const res = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionKey}`,
        },
        body: JSON.stringify({
          model: env.AI_MODEL_FREE || 'deepseek-flash',
          temperature: 0.3,
          max_tokens: 450,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const text = json.choices?.[0]?.message?.content?.trim();
        if (text) {
          const matched = comps.find((c) => text.toLowerCase().includes(c.nameVi.toLowerCase()));
          return {
            adviceMarkdown: text,
            recommendedCompId: matched?.id ?? req.targetCompId ?? null,
            modelUsed: env.AI_MODEL_FREE || 'deepseek-flash',
            providerUsed: 'DeepSeek (Session Key)',
          };
        }
      }
    } catch {
      // Fall through to instant D1 solver below
    }
  }

  // Deterministic D1 fallback tailored to the player's exact current board, bench, loose items & HP/Gold
  const boardNames = new Set(req.board.map((u) => u.unitName.toLowerCase()));
  const bestComp =
    (req.targetCompId ? comps.find((c) => c.id === req.targetCompId) : undefined) ??
    [...comps].sort((a, b) => {
      const hitA = a.units.filter((u) => boardNames.has(u.name.toLowerCase())).length;
      const hitB = b.units.filter((u) => boardNames.has(u.name.toLowerCase())).length;
      return hitB - hitA || a.avgPlace - b.avgPlace;
    })[0] ??
    comps[0];

  const counts = new Map<string, number>();
  for (const c of req.looseComponents) counts.set(c, (counts.get(c) ?? 0) + 1);
  const slam = items
    .filter((it) => {
      if (!it.isCraftable || it.recipe.length !== 2 || it.isEmblem) return false;
      const [a, b] = it.recipe;
      return a === b ? (counts.get(a) ?? 0) >= 2 : (counts.get(a) ?? 0) >= 1 && (counts.get(b) ?? 0) >= 1;
    })
    .sort((a, b) => a.avgPlace - b.avgPlace)[0];

  const isTankSlam = slam
    ? /giáp|thú tượng|áo choàng|vuốt rồng|trái tim|lời thề|nỏ sét|vương miện/i.test(slam.nameVi)
    : false;
  const openTank =
    [...req.board]
      .filter((u) => u.row <= 1 && u.items.length < 3)
      .sort((a, b) => b.stars - a.stars || b.cost - a.cost)[0] ??
    req.board.find((u) => u.items.length < 3);
  const openCarry =
    [...req.board]
      .filter((u) => u.row >= 2 && u.items.length < 3)
      .sort((a, b) => b.cost - a.cost || b.stars - a.stars)[0] ??
    req.board.find((u) => u.items.length < 3);
  const slamHolder = isTankSlam ? (openTank ?? openCarry) : (openCarry ?? openTank);

  const missingCore = bestComp
    ? bestComp.units
        .filter((u) => !boardNames.has(u.name.toLowerCase()))
        .slice(0, 3)
        .map((u) => u.name)
    : [];

  const capNote =
    req.board.length > req.level
      ? ` *(Lưu ý: đang xếp ${req.board.length}/${req.level} ô — cất ${req.board.length - req.level} tướng xuống hàng chờ hoặc lên cấp)*`
      : '';

  const econAction =
    req.hp <= 25 && req.gold >= 20
      ? `**Xả tiền ngay lập tức** về 0G–10G (máu chỉ còn ${req.hp} HP, không được chết ôm ${req.gold}G).`
      : req.gold >= 50
        ? `Đang dư **${req.gold}G** — giữ trên 50G mua kinh nghiệm đẩy cấp hoặc Slow Roll đúng mốc ${bestComp?.playstyle || 'Fast 8'}.`
        : `Giữ lợi tức chạm mốc 30G–50G ở vòng **${req.stage}** trước khi xả mạnh tại 4-2.`;

  const md = `- **1. Nâng cấp & Thay tướng:** ${
    req.rewardSummary
      ? `${req.rewardSummary}. `
      : ''
  }Bàn hiện tại (${req.board.length}/${req.level} tướng)${capNote} gần nhất với **[${bestComp?.tier || 'S'}] ${bestComp?.nameVi || 'Khung Meta'}** (${bestComp?.playstyle || 'Fast 8'}). Ưu tiên tìm thêm **${missingCore.join(', ') || 'tướng 4–5 tiền 2★'}**${req.bench.length > 0 ? ` và kiểm tra ghép 2★ từ hàng chờ (${req.bench.slice(0, 3).map((b) => b.unitName).join(', ')})` : ''}.
- **2. Ghép đồ & Lắp lên sân:** ${
    slam
      ? `Ghép ngay **${slam.nameVi}** (\`${slam.recipe.join(' + ')}\`, Avg ${slam.avgPlace}) lắp cho **${slamHolder?.unitName || (isTankSlam ? 'Tank tuyến đầu' : 'Carry chính')}** để giữ máu.`
      : `Chưa đủ cặp ghép từ mảnh rời — ưu tiên nhặt mảnh ở vòng đi chợ để hoàn thiện đồ chuẩn cho **${openCarry?.unitName || bestComp?.bisBuilds[0]?.unitName || 'Carry chính'}**.`
  }
- **3. Nhịp Kinh tế vòng ${req.stage}:** ${econAction}`;

  return {
    adviceMarkdown: md,
    recommendedCompId: bestComp?.id ?? null,
    modelUsed: 'D1 My-Board Advisor',
    providerUsed: 'Nội bộ (0ms)',
  };
}
