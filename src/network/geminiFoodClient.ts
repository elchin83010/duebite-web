import {
  DEFAULT_GEMINI_MODEL,
  normalizeGeminiModelName,
} from '../data/settingsStorage';

export interface DetectedAiFood {
  name: string;
  searchQuery: string;
  approxGrams: number;
  fallbackKcalPer100g: number | null;
  fallbackProteinPer100g: number | null;
  fallbackFatPer100g: number | null;
  fallbackCarbsPer100g: number | null;
  portionCount?: number | null;
  portionGrams?: number | null;
  portionName?: string;
}

export type GeminiErrorReason =
  | 'INVALID_API_KEY'
  | 'MODEL_UNAVAILABLE'
  | 'RATE_LIMITED'
  | 'BAD_REQUEST'
  | 'SERVER_UNAVAILABLE'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'EMPTY_OR_INVALID_RESPONSE'
  | 'UNKNOWN';

export type GeminiAnalysisResult =
  | { kind: 'success'; items: DetectedAiFood[] }
  | { kind: 'missing_api_key' }
  | { kind: 'failure'; reason: GeminiErrorReason; httpCode?: number };

export interface GeminiConnectionTestResult {
  success: boolean;
  httpCode: number | null;
  reason: GeminiErrorReason | null;
  elapsedMs: number;
  detail: string;
}

export const GEMINI_TIMEOUT_MS = 60_000;
const MAX_ELAPSED_FOR_RETRY_MS = 45_000;
const MAX_TRANSIENT_RETRIES = 1;
const RETRY_BASE_DELAY_MS = 1_000;

export function geminiEndpointUrl(modelName: string): string {
  const model = normalizeGeminiModelName(modelName);
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
}

export function isRetryableServerStatus(code: number): boolean {
  return code >= 500 && code <= 599;
}

export function isGemini3Model(modelName: string): boolean {
  return normalizeGeminiModelName(modelName).toLowerCase().startsWith('gemini-3');
}

export function minimalThinkingLevelFor(modelName: string): 'MINIMAL' | 'LOW' | null {
  const normalized = normalizeGeminiModelName(modelName).toLowerCase();
  if (
    normalized.startsWith('gemini-3.5-flash-lite') ||
    normalized.startsWith('gemini-3.6-flash') ||
    normalized.startsWith('gemini-3.1-flash-lite') ||
    normalized.startsWith('gemini-3-flash')
  ) {
    return 'MINIMAL';
  }
  if (normalized.startsWith('gemini-3') || normalized.startsWith('gemini-4')) {
    return 'LOW';
  }
  return null;
}

export function buildConnectionTestPayload(modelName: string = DEFAULT_GEMINI_MODEL): Record<string, unknown> {
  const generationConfig: Record<string, unknown> = { maxOutputTokens: 64 };
  const level = minimalThinkingLevelFor(modelName);
  if (level) {
    generationConfig.thinkingConfig = {
      thinkingLevel: level,
      includeThoughts: false,
    };
  }
  return {
    contents: [{ parts: [{ text: 'Reply with OK' }] }],
    generationConfig,
  };
}

function buildPrompt(userText: string, languageTag: string): string {
  const langLower = languageTag.toLowerCase();
  const langName = langLower === 'ru' ? 'Russian' : langLower === 'tr' ? 'Turkish' : 'English';
  const textSection = userText
    ? `User description: "${userText}"`
    : 'Analyze the attached meal photo.';

  return [
    'You are a food portion identifier for a calorie diary app.',
    "Task: Identify ONLY the individual food products and their approximate eaten weight in grams from the user's text and/or photo.",
    'Do NOT invent exact lab database numbers; nutrition will be looked up from USDA / Open Food Facts databases using `search_query`.',
    'Provide `fallback_*_per_100g` ONLY as a rough nutritional estimate in case a product is missing from external food databases (never claim it is exact).',
    '',
    'Return strict JSON object with key "items":',
    '{',
    '  "items": [',
    '    {',
    `      "name": "Product name in ${langName}",`,
    '      "search_query": "Short generic English name for USDA/OFF lookup (e.g. \'chicken breast cooked\', \'boiled white rice\')",',
    '      "approx_grams": 150,',
    '      "portion_count": 2,',
    '      "portion_grams": 75,',
    '      "fallback_kcal_per_100g": 165,',
    '      "fallback_protein_per_100g": 31,',
    '      "fallback_fat_per_100g": 3.6,',
    '      "fallback_carbs_per_100g": 0',
    '    }',
    '  ]',
    '}',
    '',
    'Rules:',
    '- `approx_grams` must be a positive number > 0.',
    '- Include optional `portion_count` and `portion_grams` ONLY when the food is naturally counted in pieces/slices/bars/eggs; otherwise omit them or set null.',
    '- `search_query` must be concise English words representing the EXACT food form as eaten (e.g. "cheeseburger with bun", "boba milk tea spread", "caesar salad with chicken" — NEVER drop the food form like "spread", "jam", "chips", or "sauce", so "boba spread" does NOT become "milk tea").',
    '- If no food is visible or described, return {"items": []}.',
    textSection,
  ].join('\n');
}

export function buildRequestPayload(params: {
  modelName?: string;
  userText: string;
  jpegBase64: string | null;
  languageTag: string;
}): Record<string, unknown> {
  const modelName = params.modelName ?? DEFAULT_GEMINI_MODEL;
  const gemini3 = isGemini3Model(modelName);
  const parts: Array<Record<string, unknown>> = [];

  if (params.jpegBase64 && params.jpegBase64.length > 0) {
    parts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: params.jpegBase64,
      },
    });
  }
  parts.push({ text: buildPrompt(params.userText.trim(), params.languageTag) });

  const generationConfig: Record<string, unknown> = {
    responseMimeType: 'application/json',
  };
  if (gemini3) {
    generationConfig.mediaResolution = 'MEDIA_RESOLUTION_MEDIUM';
  }
  const level = minimalThinkingLevelFor(modelName);
  if (level) {
    generationConfig.thinkingConfig = {
      thinkingLevel: level,
      includeThoughts: false,
    };
  }

  return {
    contents: [{ parts }],
    generationConfig,
  };
}

function extractApiError(rawBody: string): { message: string; status: string } {
  try {
    const parsed = JSON.parse(rawBody) as { error?: { message?: unknown; status?: unknown } };
    return {
      message: typeof parsed?.error?.message === 'string' ? parsed.error.message.toLowerCase() : '',
      status: typeof parsed?.error?.status === 'string' ? parsed.error.status.toLowerCase() : '',
    };
  } catch {
    return { message: '', status: '' };
  }
}

export function classifyHttpError(code: number, rawBody: string): GeminiErrorReason {
  const { message: msg, status } = extractApiError(rawBody);
  if (code === 429) return 'RATE_LIMITED';
  if (code === 401 || code === 403) return 'INVALID_API_KEY';
  if (code === 404) return 'MODEL_UNAVAILABLE';
  if (code === 400) {
    if (msg.includes('api key') || msg.includes('api_key')) {
      return 'INVALID_API_KEY';
    }
    if (
      msg.includes('model') &&
      (msg.includes('not found') ||
        msg.includes('not supported') ||
        msg.includes('deprecated') ||
        msg.includes('unavailable') ||
        msg.includes('no longer available') ||
        msg.includes('invalid'))
    ) {
      return 'MODEL_UNAVAILABLE';
    }
    return 'BAD_REQUEST';
  }
  if (code >= 500 && code <= 599) return 'SERVER_UNAVAILABLE';
  if (status === 'not_found') return 'MODEL_UNAVAILABLE';
  if (status === 'resource_exhausted') return 'RATE_LIMITED';
  if (status === 'unauthenticated' || status === 'permission_denied') return 'INVALID_API_KEY';
  return 'UNKNOWN';
}

export function extractCandidateText(rawBody: string): string | null {
  try {
    const root = JSON.parse(rawBody) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: unknown; thought?: unknown }> };
      }>;
    };
    const parts = root?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return null;
    let text = '';
    for (const part of parts) {
      if (!part || part.thought === true) continue;
      if (typeof part.text === 'string' && part.text.trim()) {
        text += part.text;
      }
    }
    return text.trim() ? text : null;
  } catch {
    return null;
  }
}

function stripMarkdownFences(text: string): string {
  let s = text.trim();
  if (s.startsWith('```')) {
    const firstNewline = s.indexOf('\n');
    if (firstNewline >= 0) {
      s = s.slice(firstNewline + 1);
    }
    if (s.endsWith('```')) {
      s = s.slice(0, -3);
    }
  }
  return s.trim();
}

function optNonNegNumber(obj: Record<string, unknown>, key: string): number | null {
  if (!(key in obj) || obj[key] === null || obj[key] === undefined || obj[key] === '') {
    return null;
  }
  const n = Number(obj[key]);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function parseGeminiFoodJson(rawText: string): DetectedAiFood[] {
  const cleaned = stripMarkdownFences(rawText).trim();
  if (!cleaned) return [];

  let parsedArray: unknown[];
  if (cleaned.startsWith('[')) {
    const arr = JSON.parse(cleaned);
    parsedArray = Array.isArray(arr) ? arr : [];
  } else if (cleaned.startsWith('{')) {
    const obj = JSON.parse(cleaned) as { items?: unknown };
    parsedArray = Array.isArray(obj.items) ? obj.items : [];
  } else {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      const obj = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as { items?: unknown };
      parsedArray = Array.isArray(obj.items) ? obj.items : [];
    } else {
      return [];
    }
  }

  const items: DetectedAiFood[] = [];
  for (const entry of parsedArray) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name) continue;
    const rawQuery = typeof obj.search_query === 'string' ? obj.search_query.trim() : '';
    const searchQuery = rawQuery || name;
    const grams = Number(obj.approx_grams);
    if (!Number.isFinite(grams) || grams <= 0) continue;

    const portionCountRaw = optNonNegNumber(obj, 'portion_count');
    const portionGramsRaw = optNonNegNumber(obj, 'portion_grams');
    const validPortionCount =
      portionCountRaw !== null && portionCountRaw > 0 && portionCountRaw <= 10_000
        ? portionCountRaw
        : null;
    const validPortionGrams =
      portionGramsRaw !== null && portionGramsRaw > 0 && portionGramsRaw <= 50_000
        ? portionGramsRaw
        : null;
    const portionName = typeof obj.portion_name === 'string' ? obj.portion_name.trim() : '';

    items.push({
      name,
      searchQuery,
      approxGrams: grams,
      fallbackKcalPer100g: optNonNegNumber(obj, 'fallback_kcal_per_100g'),
      fallbackProteinPer100g: optNonNegNumber(obj, 'fallback_protein_per_100g'),
      fallbackFatPer100g: optNonNegNumber(obj, 'fallback_fat_per_100g'),
      fallbackCarbsPer100g: optNonNegNumber(obj, 'fallback_carbs_per_100g'),
      portionCount: validPortionCount,
      portionGrams: validPortionGrams,
      portionName,
    });
  }
  return items;
}

function delayMs(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('TIMEOUT')), timeoutMs);
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export class GeminiFoodClient {
  private readonly fetchImpl: typeof fetch;

  constructor(fetchImpl: typeof fetch = (input, init) => fetch(input, init)) {
    this.fetchImpl = fetchImpl;
  }

  async recognizeFoods(params: {
    apiKey: string;
    modelName?: string;
    userText: string;
    jpegBase64: string | null;
    languageTag: string;
    signal?: AbortSignal;
  }): Promise<GeminiAnalysisResult> {
    const cleanKey = params.apiKey.trim();
    if (!cleanKey) {
      return { kind: 'missing_api_key' };
    }

    const model = normalizeGeminiModelName(params.modelName ?? DEFAULT_GEMINI_MODEL);
    const url = geminiEndpointUrl(model);
    const payload = buildRequestPayload({
      modelName: model,
      userText: params.userText.trim(),
      jpegBase64: params.jpegBase64,
      languageTag: params.languageTag,
    });

    const overallStarted = Date.now();
    let lastCode: number | undefined;
    let lastReason: GeminiErrorReason = 'UNKNOWN';

    try {
      for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt++) {
        if (attempt > 0) {
          const elapsed = Date.now() - overallStarted;
          if (elapsed >= MAX_ELAPSED_FOR_RETRY_MS) break;
          await delayMs(RETRY_BASE_DELAY_MS * attempt, params.signal);
        }

        const remainingMs = Math.max(5_000, GEMINI_TIMEOUT_MS - (Date.now() - overallStarted));
        const response = await fetchWithTimeout(
          this.fetchImpl,
          url,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'x-goog-api-key': cleanKey,
            },
            body: JSON.stringify(payload),
          },
          remainingMs,
          params.signal,
        );

        const body = await response.text();
        if (response.ok) {
          const text = extractCandidateText(body);
          if (!text) {
            return { kind: 'failure', reason: 'EMPTY_OR_INVALID_RESPONSE' };
          }
          try {
            const parsed = parseGeminiFoodJson(text);
            return { kind: 'success', items: parsed };
          } catch {
            return { kind: 'failure', reason: 'EMPTY_OR_INVALID_RESPONSE' };
          }
        }

        lastCode = response.status;
        lastReason = classifyHttpError(response.status, body);
        if (!isRetryableServerStatus(response.status)) {
          return { kind: 'failure', reason: lastReason, httpCode: lastCode };
        }
      }

      return { kind: 'failure', reason: lastReason, httpCode: lastCode };
    } catch (err) {
      if (params.signal?.aborted) throw err;
      if (err instanceof Error && (err.name === 'AbortError' || err.message === 'TIMEOUT')) {
        return { kind: 'failure', reason: 'TIMEOUT' };
      }
      if (err instanceof SyntaxError) {
        return { kind: 'failure', reason: 'EMPTY_OR_INVALID_RESPONSE' };
      }
      return { kind: 'failure', reason: 'NETWORK' };
    }
  }

  async testConnection(params: {
    apiKey: string;
    modelName?: string;
    signal?: AbortSignal;
  }): Promise<GeminiConnectionTestResult> {
    const cleanKey = params.apiKey.trim();
    const model = normalizeGeminiModelName(params.modelName ?? DEFAULT_GEMINI_MODEL);
    const url = geminiEndpointUrl(model);
    const payload = buildConnectionTestPayload(model);
    const started = Date.now();

    try {
      const response = await fetchWithTimeout(
        this.fetchImpl,
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'x-goog-api-key': cleanKey,
          },
          body: JSON.stringify(payload),
        },
        GEMINI_TIMEOUT_MS,
        params.signal,
      );
      const body = await response.text();
      const elapsedMs = Date.now() - started;

      if (response.ok) {
        return {
          success: true,
          httpCode: response.status,
          reason: null,
          elapsedMs,
          detail: `HTTP ${response.status}`,
        };
      }
      return {
        success: false,
        httpCode: response.status,
        reason: classifyHttpError(response.status, body),
        elapsedMs,
        detail: `HTTP ${response.status}`,
      };
    } catch (err) {
      if (params.signal?.aborted) throw err;
      const elapsedMs = Date.now() - started;
      const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.message === 'TIMEOUT');
      const reason: GeminiErrorReason = isTimeout ? 'TIMEOUT' : 'NETWORK';
      return {
        success: false,
        httpCode: null,
        reason,
        elapsedMs,
        detail: reason,
      };
    }
  }
}
