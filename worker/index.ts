import { Hono } from 'hono';
import {
  generateClimbRoadmap,
  generatePostGameReview,
  generateSingleMatchAudit,
  generateStrategyAdvice,
} from './aiProxy';
import {
  buildAutoTrackedDrills,
  computeClimbBenchmark,
  normalizeTargetRank,
  pickBalancedClimbPool,
  reEvaluateSavedDrills,
} from './climbAnalytics';
import { fetchRiotDDragonCatalog } from './ddragonCatalog';
import {
  answerNaturalLanguageExplorer,
  getLatestPatchDigestFromD1,
  queryExplorerData,
} from './explorerEngine';
import {
  adviseMyCurrentBoard,
  analyzePracticeSnapshot,
  answerQuickVoiceLookup,
  mintGeminiLiveEphemeralToken,
  scanBoardFromScreenshot,
} from './liveCoachApi';
import { getOwnedMetaFromD1, loadItemNameLookupFromD1, runRiotMetaSync } from './metaAggregator';
import {
  consumeAiQuota,
  deriveUsageKey,
  getQuotaStatus,
  verifySecretTimingSafe,
} from './quota';
import {
  buildDemoPlayerAnalysis,
  fetchPlayerAnalysisFromRiot,
  normalizeRegion,
} from './riotApi';
import {
  getActiveRewardWeightsFromD1,
  recordRewardDecisionFeedbackToD1,
} from './rewardWeights';
import {
  autoCompleteTeamBoard,
  loadTeamBuildFromD1,
  saveTeamBuildToD1,
} from './teamBuilderAi';
import type {
  BuilderUnitPlacement,
  ClimbDrill,
  ClimbPlanRecord,
  LiveCoachMode,
  LiveStageId,
  MyBoardAdviseRequest,
  PlayerAnalysisPayload,
  PlayerMatchRecord,
  RewardDecisionFeedbackRequest,
  ScanBoardRequest,
} from './types';

const app = new Hono<{ Bindings: Env }>();

function parsePlanHeader(headerVal: string | undefined): 'free' | 'pro' {
  // Demo preview header; in production replace with verified JWT / Stripe / SePay subscription lookup in D1
  return headerVal?.toLowerCase() === 'pro' ? 'pro' : 'free';
}

app.use('/api/*', async (c, next) => {
  const started = Date.now();
  await next();
  console.log(
    JSON.stringify({
      message: 'api_request',
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: Date.now() - started,
    })
  );
});

app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    service: 'tactician-desk-worker',
    setLabel: c.env.ACTIVE_SET_LABEL,
    riotConfigured: Boolean((c.env.RIOT_API_KEY || '').trim()),
    timestamp: Date.now(),
  });
});

app.get('/api/catalog', async (c) => {
  try {
    const catalog = await fetchRiotDDragonCatalog();
    return c.json(catalog, 200, {
      'Cache-Control': 'public, max-age=3600',
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'api_catalog_error',
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return c.json({ error: 'Không thể tải danh mục mặt tướng từ Riot Data Dragon.' }, 500);
  }
});

app.get('/api/meta', async (c) => {
  try {
    const data = await getOwnedMetaFromD1(c.env.DB);
    return c.json({
      setLabel: c.env.ACTIVE_SET_LABEL,
      comps: data.comps,
      items: data.items,
      lastSync: data.lastSync,
      riotApiConfigured: Boolean((c.env.RIOT_API_KEY || '').trim()),
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'api_meta_error',
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return c.json(
      { error: 'Không thể đọc dữ liệu Meta từ D1. Hãy kiểm tra migration D1.' },
      500
    );
  }
});

app.get('/api/quota', async (c) => {
  const plan = parsePlanHeader(c.req.header('X-Demo-Plan'));
  const usageKey = await deriveUsageKey(c.req.raw);
  const quota = await getQuotaStatus(c.env, usageKey, plan);
  return c.json(quota);
});

app.post('/api/player/lookup', async (c) => {
  const body = await c.req
    .json<{ riotId?: string; region?: string; targetRank?: string; demo?: boolean }>()
    .catch(
      () =>
        ({} as { riotId?: string; region?: string; targetRank?: string; demo?: boolean })
    );

  const plan = parsePlanHeader(c.req.header('X-Demo-Plan'));
  const region = normalizeRegion(body.region || c.env.RIOT_DEFAULT_REGION);
  const targetRank = normalizeTargetRank(body.targetRank);
  const riotIdRaw = (body.riotId || '').trim();
  const riotKey = (c.env.RIOT_API_KEY || '').trim();
  const meta = await getOwnedMetaFromD1(c.env.DB);

  if (body.demo || !riotKey) {
    return c.json(
      buildDemoPlayerAnalysis(riotIdRaw || 'TacticianVN#VN2', region, meta.items, targetRank)
    );
  }

  const hashIdx = riotIdRaw.lastIndexOf('#');
  if (hashIdx <= 0 || hashIdx >= riotIdRaw.length - 1) {
    return c.json(
      { error: 'Riot ID phải đúng định dạng Tên#Tag (ví dụ: PlayerVN#VN2).' },
      400
    );
  }

  const gameName = riotIdRaw.slice(0, hashIdx).trim();
  const tagLine = riotIdRaw.slice(hashIdx + 1).trim();
  const matchLimit = plan === 'pro' ? 15 : 8;
  const cacheKey = `${region}:${gameName.toLowerCase()}#${tagLine.toLowerCase()}:${matchLimit}`;

  // Check 10-minute D1 player cache to stay well under Riot API rate limits
  const cached = await c.env.DB.prepare(
    'SELECT rank_summary_json, matches_json, cached_at FROM player_cache WHERE cache_key = ?'
  )
    .bind(cacheKey)
    .first<{ rank_summary_json: string; matches_json: string; cached_at: number }>();

  if (cached && Date.now() - cached.cached_at < 10 * 60 * 1000) {
    const parsed = JSON.parse(cached.matches_json) as PlayerAnalysisPayload;
    parsed.benchmark = computeClimbBenchmark(
      parsed.summary,
      parsed.matches,
      meta.items,
      targetRank
    );
    return c.json(parsed);
  }

  try {
    const itemLookup = await loadItemNameLookupFromD1(c.env.DB);
    const analysis = await fetchPlayerAnalysisFromRiot(
      gameName,
      tagLine,
      region,
      matchLimit,
      riotKey,
      itemLookup,
      meta.items,
      targetRank
    );

    await c.env.DB.prepare(
      `INSERT OR REPLACE INTO player_cache (
        cache_key, region, game_name, tag_line, puuid, rank_summary_json, matches_json, cached_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        cacheKey,
        region,
        gameName,
        tagLine,
        analysis.profile.riotId,
        JSON.stringify(analysis.profile),
        JSON.stringify(analysis),
        analysis.cachedAt
      )
      .run();

    return c.json(analysis);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không thể tra cứu Riot ID.';
    return c.json({ error: msg }, 400);
  }
});

app.post('/api/player/climb-plan/load', async (c) => {
  const body = await c.req
    .json<{ analysis?: PlayerAnalysisPayload; targetRank?: string }>()
    .catch(() => ({} as { analysis?: PlayerAnalysisPayload; targetRank?: string }));

  if (!body.analysis?.profile?.riotId) {
    return c.json({ plan: null });
  }

  const targetRank = normalizeTargetRank(body.targetRank || body.analysis.benchmark?.targetRank);
  const planKey = `${body.analysis.profile.region}:${body.analysis.profile.riotId.toLowerCase()}:${targetRank}`;

  const row = await c.env.DB.prepare('SELECT * FROM climb_plans WHERE plan_key = ?')
    .bind(planKey)
    .first<Record<string, unknown>>();

  if (!row) {
    return c.json({ plan: null });
  }

  const savedDrills = JSON.parse(String(row.drills_json || '[]')) as ClimbDrill[];
  const record: ClimbPlanRecord = {
    planKey: String(row.plan_key),
    riotId: String(row.riot_id),
    region: normalizeRegion(String(row.region)),
    targetRank: normalizeTargetRank(String(row.target_rank)),
    weakestPillars: JSON.parse(String(row.weakest_pillars_json || '[]')),
    drills: reEvaluateSavedDrills(savedDrills, body.analysis.summary),
    recommendedCompIds: JSON.parse(String(row.recommended_comp_ids_json || '[]')),
    planMarkdown: String(row.plan_markdown || ''),
    modelUsed: String(row.model_used || 'D1 Climb Engine'),
    providerUsed: String(row.provider_used || 'Nội bộ'),
    updatedAt: Number(row.updated_at || Date.now()),
  };

  return c.json({ plan: record });
});

app.post('/api/player/climb-plan', async (c) => {
  const body = await c.req
    .json<{ analysis?: PlayerAnalysisPayload; targetRank?: string }>()
    .catch(() => ({} as { analysis?: PlayerAnalysisPayload; targetRank?: string }));

  if (!body.analysis?.matches?.length) {
    return c.json({ error: 'Thiếu dữ liệu trận đấu để lập giáo án leo rank.' }, 400);
  }

  const plan = parsePlanHeader(c.req.header('X-Demo-Plan'));
  const usageKey = await deriveUsageKey(c.req.raw);
  const gate = await consumeAiQuota(c.env, usageKey, plan);
  if (!gate.allowed) {
    return c.json(
      {
        error: 'Đã hết lượt AI miễn phí hôm nay. Nâng cấp Pro để tạo giáo án không giới hạn.',
        quota: gate.quota,
      },
      429
    );
  }

  const targetRank = normalizeTargetRank(body.targetRank);
  const meta = await getOwnedMetaFromD1(c.env.DB);
  const benchmark = computeClimbBenchmark(
    body.analysis.summary,
    body.analysis.matches,
    meta.items,
    targetRank
  );
  const drills = buildAutoTrackedDrills(benchmark, body.analysis.summary);
  const recommendedCompIds = pickBalancedClimbPool(meta.comps);
  const recommendedComps = meta.comps.filter((comp) => recommendedCompIds.includes(comp.id));

  const aiOut = await generateClimbRoadmap(
    c.env,
    plan,
    body.analysis,
    benchmark,
    drills,
    recommendedComps,
    meta.comps,
    meta.items
  );

  const planKey = `${body.analysis.profile.region}:${body.analysis.profile.riotId.toLowerCase()}:${targetRank}`;
  const now = Date.now();

  await c.env.DB.prepare(
    `INSERT OR REPLACE INTO climb_plans (
      plan_key, riot_id, region, target_rank, weakest_pillars_json, drills_json,
      recommended_comp_ids_json, plan_markdown, model_used, provider_used, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      planKey,
      body.analysis.profile.riotId,
      body.analysis.profile.region,
      targetRank,
      JSON.stringify(benchmark.weakestPillarIds),
      JSON.stringify(drills),
      JSON.stringify(recommendedCompIds),
      aiOut.planMarkdown,
      aiOut.modelUsed,
      aiOut.providerUsed,
      now
    )
    .run();

  const record: ClimbPlanRecord = {
    planKey,
    riotId: body.analysis.profile.riotId,
    region: body.analysis.profile.region,
    targetRank,
    weakestPillars: benchmark.weakestPillarIds,
    drills,
    recommendedCompIds,
    planMarkdown: aiOut.planMarkdown,
    modelUsed: aiOut.modelUsed,
    providerUsed: aiOut.providerUsed,
    updatedAt: now,
  };

  return c.json({
    plan: record,
    benchmark,
    quota: gate.quota,
  });
});

app.post('/api/player/match-audit', async (c) => {
  const body = await c.req
    .json<{ match?: PlayerMatchRecord; targetRank?: string }>()
    .catch(() => ({} as { match?: PlayerMatchRecord; targetRank?: string }));

  if (!body.match?.matchId) {
    return c.json({ error: 'Thiếu dữ liệu trận đấu cần mổ xẻ.' }, 400);
  }

  const plan = parsePlanHeader(c.req.header('X-Demo-Plan'));
  const usageKey = await deriveUsageKey(c.req.raw);
  const gate = await consumeAiQuota(c.env, usageKey, plan);
  if (!gate.allowed) {
    return c.json(
      {
        error: 'Đã hết lượt AI miễn phí hôm nay. Nâng cấp Pro để mổ xẻ từng trận không giới hạn.',
        quota: gate.quota,
      },
      429
    );
  }

  const targetRank = normalizeTargetRank(body.targetRank);
  const meta = await getOwnedMetaFromD1(c.env.DB);
  const result = await generateSingleMatchAudit(
    c.env,
    plan,
    body.match,
    meta.comps,
    meta.items,
    targetRank
  );

  return c.json({
    ...result,
    quota: gate.quota,
  });
});

app.post('/api/player/review', async (c) => {
  const body = await c.req
    .json<{ analysis?: PlayerAnalysisPayload }>()
    .catch(() => ({} as { analysis?: PlayerAnalysisPayload }));

  if (!body.analysis || !body.analysis.matches?.length) {
    return c.json({ error: 'Thiếu dữ liệu lịch sử trận đấu để AI phân tích.' }, 400);
  }

  const plan = parsePlanHeader(c.req.header('X-Demo-Plan'));
  const usageKey = await deriveUsageKey(c.req.raw);
  const gate = await consumeAiQuota(c.env, usageKey, plan);

  if (!gate.allowed) {
    return c.json(
      {
        error:
          'Bạn đã dùng hết lượt AI Coach miễn phí hôm nay. Nâng cấp gói Pro để phân tích không giới hạn và bỏ quảng cáo.',
        quota: gate.quota,
      },
      429
    );
  }

  const meta = await getOwnedMetaFromD1(c.env.DB);
  const result = await generatePostGameReview(
    c.env,
    plan,
    body.analysis,
    meta.comps,
    meta.items
  );

  return c.json({
    ...result,
    quota: gate.quota,
  });
});

app.post('/api/coach/ask', async (c) => {
  const body = await c.req
    .json<{
      question?: string;
      selectedComponents?: string[];
      selectedCompId?: string;
      targetRank?: string;
    }>()
    .catch(
      () =>
        ({} as {
          question?: string;
          selectedComponents?: string[];
          selectedCompId?: string;
          targetRank?: string;
        })
    );

  const question = (body.question || '').trim();
  if (!question) {
    return c.json({ error: 'Vui lòng nhập câu hỏi chiến thuật.' }, 400);
  }
  if (question.length > 600) {
    return c.json({ error: 'Câu hỏi tối đa 600 ký tự.' }, 400);
  }

  const plan = parsePlanHeader(c.req.header('X-Demo-Plan'));
  const usageKey = await deriveUsageKey(c.req.raw);
  const gate = await consumeAiQuota(c.env, usageKey, plan);

  if (!gate.allowed) {
    return c.json(
      {
        error:
          'Bạn đã hết lượt hỏi AI miễn phí trong ngày. Nâng cấp Pro để mở khóa 100 lượt/ngày và model mạnh hơn.',
        quota: gate.quota,
      },
      429
    );
  }

  const targetRank = normalizeTargetRank(body.targetRank);
  const meta = await getOwnedMetaFromD1(c.env.DB);
  const result = await generateStrategyAdvice(
    c.env,
    plan,
    question,
    body.selectedComponents ?? [],
    body.selectedCompId,
    meta.comps,
    meta.items,
    targetRank
  );

  return c.json({
    ...result,
    quota: gate.quota,
  });
});

app.get('/api/patch-digest', async (c) => {
  const digest = await getLatestPatchDigestFromD1(c.env.DB);
  return c.json({ digest });
});

app.post('/api/explorer/query', async (c) => {
  const body = await c.req
    .json<{ search?: string; cost?: number; trait?: string; playstyle?: string }>()
    .catch(() => ({} as { search?: string; cost?: number; trait?: string; playstyle?: string }));

  const data = await queryExplorerData(c.env.DB, body);
  return c.json(data);
});

app.post('/api/explorer/ask', async (c) => {
  const body = await c.req
    .json<{ question?: string }>()
    .catch(() => ({} as { question?: string }));
  const question = (body.question || '').trim();
  if (!question) {
    return c.json({ error: 'Vui lòng nhập câu hỏi tra cứu dữ liệu.' }, 400);
  }

  const plan = parsePlanHeader(c.req.header('X-Demo-Plan'));
  const usageKey = await deriveUsageKey(c.req.raw);
  const gate = await consumeAiQuota(c.env, usageKey, plan);
  if (!gate.allowed) {
    return c.json(
      {
        error: 'Đã hết lượt AI miễn phí hôm nay. Nâng cấp Pro để hỏi AI Data Explorer không giới hạn.',
        quota: gate.quota,
      },
      429
    );
  }

  const result = await answerNaturalLanguageExplorer(c.env, plan, question);
  return c.json({ ...result, quota: gate.quota });
});

app.post('/api/builder/autocomplete', async (c) => {
  const body = await c.req
    .json<{
      board?: BuilderUnitPlacement[];
      targetLevel?: number;
      targetRank?: string;
    }>()
    .catch(
      () =>
        ({} as {
          board?: BuilderUnitPlacement[];
          targetLevel?: number;
          targetRank?: string;
        })
    );

  const plan = parsePlanHeader(c.req.header('X-Demo-Plan'));
  const usageKey = await deriveUsageKey(c.req.raw);
  const gate = await consumeAiQuota(c.env, usageKey, plan);
  if (!gate.allowed) {
    return c.json(
      {
        error: 'Đã hết lượt AI miễn phí hôm nay. Nâng cấp Pro để dùng AI Team Builder không giới hạn.',
        quota: gate.quota,
      },
      429
    );
  }

  const [meta, catalog] = await Promise.all([
    getOwnedMetaFromD1(c.env.DB),
    fetchRiotDDragonCatalog(),
  ]);
  const targetRank = normalizeTargetRank(body.targetRank);
  const result = await autoCompleteTeamBoard(
    c.env,
    plan,
    body.board ?? [],
    body.targetLevel ?? 8,
    targetRank,
    meta.comps,
    meta.items,
    catalog
  );

  return c.json({ ...result, quota: gate.quota });
});

app.post('/api/builds', async (c) => {
  const body = await c.req
    .json<{
      title?: string;
      playstyle?: string;
      board?: BuilderUnitPlacement[];
      notes?: string;
      aiScore?: number | null;
      aiSummary?: string | null;
    }>()
    .catch(() => ({} as Record<string, unknown>));

  const board = Array.isArray(body.board) ? (body.board as BuilderUnitPlacement[]) : [];
  if (board.length === 0) {
    return c.json({ error: 'Hãy đặt ít nhất 1 tướng lên bàn 4×7 trước khi lưu.' }, 400);
  }

  const saved = await saveTeamBuildToD1(c.env.DB, {
    title: typeof body.title === 'string' ? body.title : 'Đội hình ĐTCL tùy chỉnh',
    playstyle: typeof body.playstyle === 'string' ? body.playstyle : 'Fast 8',
    board,
    notes: typeof body.notes === 'string' ? body.notes : '',
    aiScore: typeof body.aiScore === 'number' ? body.aiScore : null,
    aiSummary: typeof body.aiSummary === 'string' ? body.aiSummary : null,
    tftSet: 'TFTSet19',
  });

  return c.json({ build: saved });
});

app.get('/api/builds/:slug', async (c) => {
  const slug = c.req.param('slug');
  const build = await loadTeamBuildFromD1(c.env.DB, slug);
  if (!build) {
    return c.json({ error: 'Không tìm thấy đội hình theo mã chia sẻ này.' }, 404);
  }
  return c.json({ build });
});

app.post('/api/live/token', async (c) => {
  const body = await c.req
    .json<{
      mode?: LiveCoachMode;
      stage?: LiveStageId;
      activeCompId?: string;
      sessionApiKey?: string;
    }>()
    .catch(
      () =>
        ({} as {
          mode?: LiveCoachMode;
          stage?: LiveStageId;
          activeCompId?: string;
          sessionApiKey?: string;
        })
    );

  const mode: LiveCoachMode =
    body.mode === 'practice_vision' ? 'practice_vision' : 'ranked_reference';
  const practiceEnabled =
    String(c.env.ENABLE_PRACTICE_VISION || 'true').toLowerCase() !== 'false';
  if (mode === 'practice_vision' && !practiceEnabled) {
    return c.json(
      { error: 'Chế độ Practice Vision đang tắt trên máy chủ production.' },
      403
    );
  }

  const plan = parsePlanHeader(c.req.header('X-Demo-Plan'));
  const usageKey = await deriveUsageKey(c.req.raw);
  const hasServerKey = Boolean((c.env.GEMINI_API_KEY || '').trim());
  const meta = await getOwnedMetaFromD1(c.env.DB);
  const stage: LiveStageId = body.stage || '2-1';

  let quota = await getQuotaStatus(c.env, usageKey, plan);
  if (hasServerKey) {
    const gate = await consumeAiQuota(c.env, usageKey, plan);
    if (!gate.allowed) {
      return c.json(
        {
          error: 'Đã hết lượt AI miễn phí hôm nay. Nâng cấp Pro để dùng Gemini 4 Live không giới hạn.',
          quota: gate.quota,
        },
        429
      );
    }
    quota = gate.quota;
  }

  const result = await mintGeminiLiveEphemeralToken(
    c.env,
    mode,
    stage,
    meta.comps,
    meta.items,
    body.activeCompId,
    body.sessionApiKey
  );

  return c.json({ ...result, quota });
});

app.post('/api/live/quick-ask', async (c) => {
  const body = await c.req
    .json<{
      question?: string;
      mode?: LiveCoachMode;
      stage?: LiveStageId;
      selectedComponents?: string[];
      activeCompId?: string;
    }>()
    .catch(
      () =>
        ({} as {
          question?: string;
          mode?: LiveCoachMode;
          stage?: LiveStageId;
          selectedComponents?: string[];
          activeCompId?: string;
        })
    );

  const question = (body.question || '').trim();
  if (!question) {
    return c.json({ error: 'Vui lòng nhập hoặc nói câu hỏi tra cứu.' }, 400);
  }

  const plan = parsePlanHeader(c.req.header('X-Demo-Plan'));
  const usageKey = await deriveUsageKey(c.req.raw);
  const statusBefore = await getQuotaStatus(c.env, usageKey, plan);
  let quota = statusBefore;

  if (statusBefore.aiConfigured) {
    const gate = await consumeAiQuota(c.env, usageKey, plan);
    if (!gate.allowed) {
      return c.json(
        {
          error: 'Đã hết lượt AI miễn phí hôm nay. Nâng cấp Pro để hỏi Voice Coach không giới hạn.',
          quota: gate.quota,
        },
        429
      );
    }
    quota = gate.quota;
  }

  const meta = await getOwnedMetaFromD1(c.env.DB);
  const result = await answerQuickVoiceLookup(
    c.env,
    plan,
    {
      question,
      mode: body.mode === 'practice_vision' ? 'practice_vision' : 'ranked_reference',
      stage: body.stage || '2-1',
      selectedComponents: Array.isArray(body.selectedComponents) ? body.selectedComponents : [],
      activeCompId: body.activeCompId,
    },
    meta.comps,
    meta.items
  );

  return c.json({ ...result, quota });
});

app.post('/api/live/practice-snapshot', async (c) => {
  const practiceEnabled =
    String(c.env.ENABLE_PRACTICE_VISION || 'true').toLowerCase() !== 'false';
  if (!practiceEnabled) {
    return c.json(
      { error: 'Chế độ Practice Vision đang tắt trên máy chủ production.' },
      403
    );
  }

  const body = await c.req
    .json<{
      imageBase64?: string;
      images?: string[];
      mimeType?: string;
      focus?: 'my_board' | 'scout_contested' | 'counter_position';
      stage?: LiveStageId;
      note?: string;
      activeCompId?: string;
      selectedComponents?: string[];
      contestedCompNames?: string[];
      sessionApiKey?: string;
    }>()
    .catch(
      () =>
        ({} as {
          imageBase64?: string;
          images?: string[];
          mimeType?: string;
          focus?: 'my_board' | 'scout_contested' | 'counter_position';
          stage?: LiveStageId;
          note?: string;
          activeCompId?: string;
          selectedComponents?: string[];
          contestedCompNames?: string[];
          sessionApiKey?: string;
        })
    );

  const rawImages = Array.isArray(body.images) && body.images.length > 0
    ? body.images.slice(0, 3)
    : body.imageBase64
      ? [body.imageBase64]
      : [];

  if (rawImages.length === 0) {
    return c.json({ error: 'Thiếu ảnh khung hình để phân tích luyện tập.' }, 400);
  }
  const totalBytes = rawImages.reduce((sum, img) => sum + img.length, 0);
  if (totalBytes > 4_200_000) {
    return c.json({ error: 'Tổng kích thước ảnh vượt quá giới hạn (tối đa 3 ảnh nén).' }, 413);
  }

  const plan = parsePlanHeader(c.req.header('X-Demo-Plan'));
  const usageKey = await deriveUsageKey(c.req.raw);
  const statusBefore = await getQuotaStatus(c.env, usageKey, plan);
  let quota = statusBefore;

  if (statusBefore.aiConfigured || Boolean(body.sessionApiKey?.trim())) {
    const gate = await consumeAiQuota(c.env, usageKey, plan);
    if (!gate.allowed) {
      return c.json(
        {
          error: 'Đã hết lượt AI miễn phí hôm nay. Nâng cấp Pro để phân tích thêm khung hình luyện tập.',
          quota: gate.quota,
        },
        429
      );
    }
    quota = gate.quota;
  }

  const meta = await getOwnedMetaFromD1(c.env.DB);
  const focus =
    body.focus === 'scout_contested' || body.focus === 'counter_position'
      ? body.focus
      : 'my_board';

  const result = await analyzePracticeSnapshot(
    c.env,
    plan,
    {
      images: rawImages,
      mimeType: body.mimeType || 'image/jpeg',
      focus,
      stage: body.stage || '3-2',
      note: body.note,
      activeCompId: body.activeCompId,
      selectedComponents: Array.isArray(body.selectedComponents) ? body.selectedComponents : [],
      contestedCompNames: Array.isArray(body.contestedCompNames) ? body.contestedCompNames : [],
      sessionApiKey: body.sessionApiKey,
    },
    meta.comps,
    meta.items
  );

  return c.json({ ...result, quota });
});

app.post('/api/my-board/advise', async (c) => {
  const body = await c.req
    .json<Partial<MyBoardAdviseRequest>>()
    .catch(() => ({} as Partial<MyBoardAdviseRequest>));

  const plan = parsePlanHeader(c.req.header('X-Demo-Plan'));
  const usageKey = await deriveUsageKey(c.req.raw);
  const statusBefore = await getQuotaStatus(c.env, usageKey, plan);
  let quota = statusBefore;

  if (statusBefore.aiConfigured || Boolean(body.sessionApiKey?.trim())) {
    const gate = await consumeAiQuota(c.env, usageKey, plan);
    if (!gate.allowed) {
      return c.json(
        {
          error: 'Đã hết lượt AI miễn phí hôm nay. Nâng cấp Pro để phân tích bàn cờ không giới hạn.',
          quota: gate.quota,
        },
        429
      );
    }
    quota = gate.quota;
  }

  const meta = await getOwnedMetaFromD1(c.env.DB);
  const req: MyBoardAdviseRequest = {
    stage: body.stage || '2-1',
    level: Number(body.level || 4),
    gold: Number(body.gold ?? 10),
    hp: Number(body.hp ?? 100),
    streak: typeof body.streak === 'number' ? body.streak : undefined,
    shopUnits: Array.isArray(body.shopUnits) ? body.shopUnits.slice(0, 5) : undefined,
    rewardSummary: typeof body.rewardSummary === 'string' ? body.rewardSummary.slice(0, 320) : undefined,
    unlockSummary: typeof body.unlockSummary === 'string' ? body.unlockSummary.slice(0, 320) : undefined,
    board: Array.isArray(body.board) ? body.board : [],
    bench: Array.isArray(body.bench) ? body.bench : [],
    looseComponents: Array.isArray(body.looseComponents) ? body.looseComponents : [],
    targetCompId: body.targetCompId,
    note: body.note,
    imageBase64: body.imageBase64,
    sessionApiKey: body.sessionApiKey,
  };

  const result = await adviseMyCurrentBoard(c.env, plan, req, meta.comps, meta.items);
  return c.json({ ...result, quota });
});

app.post('/api/my-board/scan-board', async (c) => {
  const body = await c.req
    .json<Partial<ScanBoardRequest>>()
    .catch(() => ({} as Partial<ScanBoardRequest>));

  if (!body.imageBase64) {
    return c.json({ error: 'Thiếu ảnh chụp màn hình (imageBase64).' }, 400);
  }

  const plan = parsePlanHeader(c.req.header('X-Demo-Plan'));
  const usageKey = await deriveUsageKey(c.req.raw);
  const statusBefore = await getQuotaStatus(c.env, usageKey, plan);
  let quota = statusBefore;

  if (statusBefore.aiConfigured || Boolean(body.sessionApiKey?.trim())) {
    const gate = await consumeAiQuota(c.env, usageKey, plan);
    if (!gate.allowed) {
      return c.json(
        {
          error: 'Đã hết lượt AI miễn phí hôm nay. Nâng cấp Pro hoặc dùng bộ quét Local 0đ.',
          quota: gate.quota,
        },
        429
      );
    }
    quota = gate.quota;
  }

  const catalog = await fetchRiotDDragonCatalog();
  const result = await scanBoardFromScreenshot(
    c.env,
    plan,
    {
      imageBase64: body.imageBase64,
      mimeType: body.mimeType,
      sessionApiKey: body.sessionApiKey,
    },
    catalog
  );
  return c.json({ ...result, quota });
});

app.get('/api/reward/weights', async (c) => {
  try {
    const profile = await getActiveRewardWeightsFromD1(c.env.DB, c.env.ACTIVE_SET_LABEL);
    return c.json(profile, 200, {
      'Cache-Control': 'public, max-age=120',
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'api_reward_weights_error',
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return c.json({ error: 'Không thể tải trọng số Reward Engine từ D1.' }, 500);
  }
});

app.post('/api/reward/feedback', async (c) => {
  const body = await c.req
    .json<Partial<RewardDecisionFeedbackRequest>>()
    .catch(() => ({} as Partial<RewardDecisionFeedbackRequest>));

  if (!body.actionType || !body.stage) {
    return c.json({ error: 'Thiếu actionType hoặc stage.' }, 400);
  }

  try {
    const res = await recordRewardDecisionFeedbackToD1(c.env.DB, c.env.ACTIVE_SET_LABEL, {
      patchVersion: body.patchVersion,
      stage: body.stage,
      streak: Number(body.streak ?? 0),
      actionType: body.actionType,
      predictedEv: Number(body.predictedEv ?? 0),
      followed: Boolean(body.followed),
      features: body.features,
    });
    return c.json(res);
  } catch (err) {
    console.error(
      JSON.stringify({
        message: 'api_reward_feedback_error',
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return c.json({ error: 'Không thể lưu telemetry quyết định.' }, 500);
  }
});

app.post('/api/admin/sync', async (c) => {
  const expected = (c.env.ADMIN_SYNC_SECRET || '').trim();
  if (expected) {
    const provided = c.req.header('X-Admin-Secret') || '';
    const valid = await verifySecretTimingSafe(provided, expected);
    if (!valid) {
      return c.json({ error: 'Sai hoặc thiếu X-Admin-Secret.' }, 401);
    }
  }
  const result = await runRiotMetaSync(c.env);
  return c.json(result, result.ok ? 200 : 400);
});

export default {
  fetch: app.fetch,
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    ctx.waitUntil(runRiotMetaSync(env));
  },
} satisfies ExportedHandler<Env>;
