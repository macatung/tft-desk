import type { QuotaStatus } from './types';

function todayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Constant-time secret verification using Web Crypto HMAC-SHA256
 * (avoids timing leaks per Cloudflare Workers security best practices).
 */
export async function verifySecretTimingSafe(
  provided: string,
  expected: string
): Promise<boolean> {
  if (!expected) return false;
  const enc = new TextEncoder();
  const keyBytes = crypto.getRandomValues(new Uint8Array(32));
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const [sigA, sigB] = await Promise.all([
    crypto.subtle.sign('HMAC', hmacKey, enc.encode(provided)),
    crypto.subtle.sign('HMAC', hmacKey, enc.encode(expected)),
  ]);
  const a = new Uint8Array(sigA);
  const b = new Uint8Array(sigB);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function deriveUsageKey(request: Request): Promise<string> {
  const clientId = request.headers.get('X-Client-Id')?.trim();
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For') ||
    'local-dev';
  const raw = clientId ? `cid:${clientId}` : `ip:${ip}`;
  return sha256Hex(raw);
}

export function resolveActiveAiConfig(
  env: Env,
  plan: 'free' | 'pro',
  options?: { fastOrVision?: boolean }
): {
  provider: 'deepseek' | 'gemini' | 'openai' | 'openrouter' | 'none';
  apiKey: string;
  model: string;
} {
  const preferred = (env.AI_PROVIDER || 'deepseek').toLowerCase();
  const deepseekKey = (env.DEEPSEEK_API_KEY || '').trim();
  const geminiKey = (env.GEMINI_API_KEY || '').trim();
  const openaiKey = (env.OPENAI_API_KEY || '').trim();
  const openrouterKey = (env.OPENROUTER_API_KEY || '').trim();
  const fastOrVision = Boolean(options?.fastOrVision);

  const pickDeepSeek = () => ({
    provider: 'deepseek' as const,
    apiKey: deepseekKey,
    model:
      fastOrVision || plan === 'free'
        ? env.AI_MODEL_VISION || env.AI_MODEL_FREE || 'deepseek-flash'
        : env.AI_MODEL_PRO || 'deepseek-v4-pro',
  });

  const pickGemini = () => ({
    provider: 'gemini' as const,
    apiKey: geminiKey,
    model:
      fastOrVision || plan === 'free'
        ? 'gemini-3.5-flash-lite'
        : 'gemini-4-hydrogen',
  });

  if (preferred === 'deepseek' && deepseekKey) return pickDeepSeek();
  if (preferred === 'gemini' && geminiKey) return pickGemini();
  if (preferred === 'openai' && openaiKey) {
    return {
      provider: 'openai',
      apiKey: openaiKey,
      model: fastOrVision || plan === 'free' ? 'gpt-5.4-mini' : 'gpt-5.4',
    };
  }
  if (preferred === 'openrouter' && openrouterKey) {
    return {
      provider: 'openrouter',
      apiKey: openrouterKey,
      model: fastOrVision || plan === 'free' ? 'deepseek/deepseek-flash' : 'deepseek/deepseek-v4-pro',
    };
  }

  // Fallback priority across any configured provider secret
  if (deepseekKey) return pickDeepSeek();
  if (geminiKey) return pickGemini();
  if (openaiKey) {
    return {
      provider: 'openai',
      apiKey: openaiKey,
      model: fastOrVision || plan === 'free' ? 'gpt-5.4-mini' : 'gpt-5.4',
    };
  }
  if (openrouterKey) {
    return {
      provider: 'openrouter',
      apiKey: openrouterKey,
      model: fastOrVision || plan === 'free' ? 'deepseek/deepseek-flash' : 'deepseek/deepseek-v4-pro',
    };
  }

  return {
    provider: 'none',
    apiKey: '',
    model:
      fastOrVision || plan === 'free'
        ? env.AI_MODEL_FREE || 'deepseek-flash'
        : env.AI_MODEL_PRO || 'deepseek-v4-pro',
  };
}

export async function getQuotaStatus(
  env: Env,
  usageKey: string,
  plan: 'free' | 'pro'
): Promise<QuotaStatus> {
  const date = todayUtcDate();
  const dailyLimit =
    plan === 'pro'
      ? Number(env.PRO_DAILY_AI_QUOTA || 100)
      : Number(env.FREE_DAILY_AI_QUOTA || 5);

  const row = await env.DB.prepare(
    'SELECT used_count FROM ai_usage WHERE usage_key = ? AND usage_date = ?'
  )
    .bind(usageKey, date)
    .first<{ used_count: number }>();

  const usedToday = row?.used_count ?? 0;
  const aiCfg = resolveActiveAiConfig(env, plan);

  return {
    plan,
    usedToday,
    dailyLimit,
    remaining: Math.max(0, dailyLimit - usedToday),
    resetDate: date,
    aiConfigured: aiCfg.provider !== 'none',
    riotApiConfigured: Boolean((env.RIOT_API_KEY || '').trim()),
    practiceVisionEnabled: String(env.ENABLE_PRACTICE_VISION || 'true').toLowerCase() !== 'false',
    activeProvider: aiCfg.provider === 'none' ? 'Chế độ phân tích nội bộ (chưa cài AI Key)' : aiCfg.provider,
    activeModel: aiCfg.model,
  };
}

export async function consumeAiQuota(
  env: Env,
  usageKey: string,
  plan: 'free' | 'pro'
): Promise<{ allowed: boolean; quota: QuotaStatus }> {
  const before = await getQuotaStatus(env, usageKey, plan);
  if (before.remaining <= 0) {
    return { allowed: false, quota: before };
  }

  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO ai_usage (usage_key, usage_date, plan, used_count, updated_at)
     VALUES (?, ?, ?, 1, ?)
     ON CONFLICT(usage_key, usage_date) DO UPDATE SET
       used_count = used_count + 1,
       plan = excluded.plan,
       updated_at = excluded.updated_at`
  )
    .bind(usageKey, before.resetDate, plan, now)
    .run();

  const after = await getQuotaStatus(env, usageKey, plan);
  return { allowed: true, quota: after };
}
