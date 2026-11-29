import { describe, expect, it } from 'vitest';
import {
  GeminiFoodClient,
  buildRequestPayload,
  classifyHttpError,
  extractCandidateText,
  minimalThinkingLevelFor,
  parseGeminiFoodJson,
} from './geminiFoodClient';

describe('GeminiFoodClient', () => {
  it('builds Gemini 3 payload with mediaResolution and minimal thinkingConfig', () => {
    expect(minimalThinkingLevelFor('gemini-3.5-flash-lite')).toBe('MINIMAL');
    expect(minimalThinkingLevelFor('gemini-3.8-flash')).toBe('LOW');
    expect(minimalThinkingLevelFor('gemini-2.5-flash')).toBeNull();

    const payload = buildRequestPayload({
      modelName: 'gemini-3.5-flash-lite',
      userText: 'chicken 150g',
      jpegBase64: 'AAAA',
      languageTag: 'ru',
    });
    const genCfg = payload.generationConfig as Record<string, unknown>;
    expect(genCfg.responseMimeType).toBe('application/json');
    expect(genCfg.mediaResolution).toBe('MEDIA_RESOLUTION_MEDIUM');
    expect(genCfg.thinkingConfig).toEqual({ thinkingLevel: 'MINIMAL', includeThoughts: false });
  });

  it('extracts candidate text skipping thought parts and parses fenced JSON', () => {
    const raw = JSON.stringify({
      candidates: [
        {
          content: {
            parts: [
              { thought: true, text: 'internal reasoning' },
              {
                text: '```json\n{"items":[{"name":"Куриная грудка","search_query":"chicken breast cooked","approx_grams":180,"fallback_kcal_per_100g":165,"fallback_protein_per_100g":31,"fallback_fat_per_100g":3.6,"fallback_carbs_per_100g":0}]}\n```',
              },
            ],
          },
        },
      ],
    });
    const text = extractCandidateText(raw);
    expect(text).not.toBeNull();
    const items = parseGeminiFoodJson(text!);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: 'Куриная грудка',
      searchQuery: 'chicken breast cooked',
      approxGrams: 180,
      fallbackKcalPer100g: 165,
    });
  });

  it('classifies HTTP errors accurately', () => {
    expect(classifyHttpError(429, '{}')).toBe('RATE_LIMITED');
    expect(classifyHttpError(401, '{}')).toBe('INVALID_API_KEY');
    expect(classifyHttpError(404, '{}')).toBe('MODEL_UNAVAILABLE');
    expect(classifyHttpError(400, '{"error":{"message":"API key not valid"}}')).toBe(
      'INVALID_API_KEY',
    );
    expect(classifyHttpError(400, '{"error":{"message":"Model is deprecated"}}')).toBe(
      'MODEL_UNAVAILABLE',
    );
    expect(classifyHttpError(503, '{}')).toBe('SERVER_UNAVAILABLE');
  });

  it('returns missing_api_key when apiKey is empty without calling fetch', async () => {
    let called = false;
    const client = new GeminiFoodClient(async () => {
      called = true;
      return new Response('{}', { status: 200 });
    });
    const res = await client.recognizeFoods({
      apiKey: '  ',
      userText: 'apple',
      jpegBase64: null,
      languageTag: 'en',
    });
    expect(res.kind).toBe('missing_api_key');
    expect(called).toBe(false);
  });
});
