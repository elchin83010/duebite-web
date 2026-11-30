import {
  FoodSource,
  type BarcodeLookupResult,
  type FoodCandidate,
} from '../domain/types';
import { parseOpenFoodFactsServing, parseUsdaServing } from '../domain/servingParser';

export const SEARCH_TIMEOUT_MS = 10_000;
const KJ_PER_KCAL = 4.184;

export type SearchServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

function optNonNegNumber(obj: Record<string, unknown> | null | undefined, key: string): number | null {
  if (!obj || !(key in obj) || obj[key] === null || obj[key] === undefined || obj[key] === '') {
    return null;
  }
  const n = Number(obj[key]);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function asString(val: unknown): string {
  return typeof val === 'string' ? val.trim() : val !== null && val !== undefined ? String(val).trim() : '';
}

export function parseUsdaResponse(rawJson: string): FoodCandidate[] {
  if (!rawJson.trim()) return [];
  let root: unknown;
  try {
    root = JSON.parse(rawJson);
  } catch {
    return [];
  }
  if (!root || typeof root !== 'object') return [];
  const foods = (root as Record<string, unknown>).foods;
  if (!Array.isArray(foods)) return [];

  const results: FoodCandidate[] = [];
  for (const item of foods) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const fdcId = Number(obj.fdcId ?? -1);
    const name = asString(obj.description);
    if (!name) continue;
    const brand = asString(obj.brandOwner) || asString(obj.brandName);

    let kcal: number | null = null;
    let energyKj: number | null = null;
    let protein = 0;
    let fat = 0;
    let carbs = 0;
    let hasAnyMacro = false;

    const nutrients = obj.foodNutrients;
    if (Array.isArray(nutrients)) {
      for (const nItem of nutrients) {
        if (!nItem || typeof nItem !== 'object') continue;
        const n = nItem as Record<string, unknown>;
        const num = asString(n.nutrientNumber);
        const id = Number(n.nutrientId ?? -1);
        const unit = asString(n.unitName).toUpperCase();
        const value = Number(n.value);
        if (!Number.isFinite(value) || value < 0) continue;

        if (num === '1008' || num === '208' || id === 1008) {
          if (unit === 'KJ') {
            if (energyKj === null) energyKj = value;
          } else {
            kcal = value;
          }
        } else if (num === '1062' || num === '268' || id === 1062) {
          if (energyKj === null) energyKj = value;
        } else if (num === '1003' || num === '203' || id === 1003) {
          protein = value;
          hasAnyMacro = true;
        } else if (num === '1004' || num === '204' || id === 1004) {
          fat = value;
          hasAnyMacro = true;
        } else if (num === '1005' || num === '205' || id === 1005) {
          carbs = value;
          hasAnyMacro = true;
        }
      }
    }

    const resolvedKcal = kcal ?? (energyKj !== null ? energyKj / KJ_PER_KCAL : null);
    if (resolvedKcal === null && !hasAnyMacro) continue;

    const servingSize = optNonNegNumber(obj, 'servingSize');
    const servingSizeUnit = asString(obj.servingSizeUnit) || null;
    const householdServing = asString(obj.householdServingFullText) || null;
    const parsedServing = parseUsdaServing(servingSize, servingSizeUnit, householdServing);

    const key = Number.isFinite(fdcId) && fdcId > 0 ? `usda:${fdcId}` : `usda:${name.toLowerCase()}`;
    results.push({
      cacheKey: key,
      name,
      brand,
      kcalPer100g: resolvedKcal ?? 0,
      proteinPer100g: protein,
      fatPer100g: fat,
      carbsPer100g: carbs,
      sourceType: FoodSource.USDA,
      fromCache: false,
      barcode: '',
      lastGrams: 100,
      portionName: parsedServing.portionName,
      portionGrams: parsedServing.portionGrams,
    });
  }
  return results;
}

export function parseOpenFoodFactsResponse(rawJson: string): FoodCandidate[] {
  if (!rawJson.trim()) return [];
  let root: unknown;
  try {
    root = JSON.parse(rawJson);
  } catch {
    return [];
  }
  if (!root || typeof root !== 'object') return [];
  const products = (root as Record<string, unknown>).products;
  if (!Array.isArray(products)) return [];

  const results: FoodCandidate[] = [];
  for (const item of products) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = asString(obj.product_name);
    if (!name) continue;
    const code = asString(obj.code);
    const brand = asString(obj.brands);
    const nutriments = obj.nutriments;
    if (!nutriments || typeof nutriments !== 'object') continue;
    const nutr = nutriments as Record<string, unknown>;

    const kcalDirect =
      optNonNegNumber(nutr, 'energy-kcal_100g') ?? optNonNegNumber(nutr, 'energy-kcal');
    const kj =
      optNonNegNumber(nutr, 'energy-kj_100g') ?? optNonNegNumber(nutr, 'energy_100g');
    const resolvedKcal = kcalDirect ?? (kj !== null ? kj / KJ_PER_KCAL : null);

    const protein = optNonNegNumber(nutr, 'proteins_100g') ?? 0;
    const fat = optNonNegNumber(nutr, 'fat_100g') ?? 0;
    const carbs = optNonNegNumber(nutr, 'carbohydrates_100g') ?? 0;

    const hasMacro =
      'proteins_100g' in nutr || 'fat_100g' in nutr || 'carbohydrates_100g' in nutr;
    if (resolvedKcal === null && !hasMacro) continue;

    const parsedServing = parseOpenFoodFactsServing(
      optNonNegNumber(obj, 'serving_quantity'),
      asString(obj.serving_size) || null,
    );

    const key = code ? `off:${code}` : `off:${name.toLowerCase()}:${brand.toLowerCase()}`;
    results.push({
      cacheKey: key,
      name,
      brand,
      kcalPer100g: resolvedKcal ?? 0,
      proteinPer100g: protein,
      fatPer100g: fat,
      carbsPer100g: carbs,
      sourceType: FoodSource.OPEN_FOOD_FACTS,
      fromCache: false,
      barcode: code,
      lastGrams: 100,
      portionName: parsedServing.portionName,
      portionGrams: parsedServing.portionGrams,
    });
  }
  return results;
}

/**
 * Parses Open Food Facts v2 barcode response.
 * IMPORTANT: Unknown nutrition values remain `null` — never replaced with 0.
 */
export function parseOpenFoodFactsBarcodeResponse(
  barcode: string,
  rawJson: string,
): BarcodeLookupResult {
  const clean = barcode.trim();
  if (!rawJson.trim()) return { kind: 'not_found', barcode: clean };
  let root: unknown;
  try {
    root = JSON.parse(rawJson);
  } catch {
    return { kind: 'network_error', barcode: clean, message: 'Invalid JSON' };
  }
  if (!root || typeof root !== 'object') {
    return { kind: 'not_found', barcode: clean };
  }
  const rootObj = root as Record<string, unknown>;
  const status = Number(rootObj.status ?? 0);
  const product = rootObj.product;
  if (status !== 1 || !product || typeof product !== 'object') {
    return { kind: 'not_found', barcode: clean };
  }
  const prod = product as Record<string, unknown>;
  const name =
    asString(prod.product_name) ||
    asString(prod.product_name_ru) ||
    asString(prod.product_name_en) ||
    asString(prod.product_name_tr);
  const brand = asString(prod.brands);
  const nutr =
    prod.nutriments && typeof prod.nutriments === 'object'
      ? (prod.nutriments as Record<string, unknown>)
      : null;

  const kcalDirect =
    optNonNegNumber(nutr, 'energy-kcal_100g') ?? optNonNegNumber(nutr, 'energy-kcal');
  const kj =
    optNonNegNumber(nutr, 'energy-kj_100g') ?? optNonNegNumber(nutr, 'energy_100g');
  const resolvedKcal = kcalDirect ?? (kj !== null ? kj / KJ_PER_KCAL : null);

  const protein = optNonNegNumber(nutr, 'proteins_100g');
  const fat = optNonNegNumber(nutr, 'fat_100g');
  const carbs = optNonNegNumber(nutr, 'carbohydrates_100g');

  if (!name && resolvedKcal === null && protein === null && fat === null && carbs === null) {
    return { kind: 'not_found', barcode: clean };
  }

  const parsedServing = parseOpenFoodFactsServing(
    optNonNegNumber(prod, 'serving_quantity'),
    asString(prod.serving_size) || null,
  );

  return {
    kind: 'found',
    product: {
      barcode: clean || asString(prod.code),
      name,
      brand,
      kcalPer100g: resolvedKcal,
      proteinPer100g: protein,
      fatPer100g: fat,
      carbsPer100g: carbs,
      lastGrams: 100,
      sourceType: FoodSource.OPEN_FOOD_FACTS,
      fromCache: false,
      portionName: parsedServing.portionName,
      portionGrams: parsedServing.portionGrams,
    },
  };
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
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
    return await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export class FoodSearchService {
  private readonly fetchImpl: typeof fetch;

  constructor(fetchImpl: typeof fetch = (input, init) => fetch(input, init)) {
    this.fetchImpl = fetchImpl;
  }

  async searchUsda(
    query: string,
    apiKey: string,
    timeoutMs: number = SEARCH_TIMEOUT_MS,
    signal?: AbortSignal,
  ): Promise<SearchServiceResult<FoodCandidate[]>> {
    const trimmed = query.trim();
    if (!trimmed) return { ok: true, data: [] };
    const effectiveKey = apiKey.trim() || 'DEMO_KEY';
    const url = new URL('https://api.nal.usda.gov/fdc/v1/foods/search');
    url.searchParams.set('query', trimmed);
    url.searchParams.set('pageSize', '15');
    url.searchParams.set('api_key', effectiveKey);

    try {
      const response = await fetchWithTimeout(this.fetchImpl, url.toString(), timeoutMs, signal);
      const body = await response.text();
      if (!response.ok) {
        return { ok: false, error: `USDA HTTP ${response.status}` };
      }
      return { ok: true, data: parseUsdaResponse(body) };
    } catch (err) {
      if (signal?.aborted) throw err;
      const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.message === 'TIMEOUT');
      return { ok: false, error: isTimeout ? 'USDA timeout' : 'Network error' };
    }
  }

  async searchOpenFoodFacts(
    query: string,
    timeoutMs: number = SEARCH_TIMEOUT_MS,
    signal?: AbortSignal,
  ): Promise<SearchServiceResult<FoodCandidate[]>> {
    const trimmed = query.trim();
    if (!trimmed) return { ok: true, data: [] };
    const url = new URL('https://world.openfoodfacts.org/cgi/search.pl');
    url.searchParams.set('search_terms', trimmed);
    url.searchParams.set('search_simple', '1');
    url.searchParams.set('action', 'process');
    url.searchParams.set('json', '1');
    url.searchParams.set('page_size', '15');
    url.searchParams.set('fields', 'code,product_name,brands,nutriments,serving_size,serving_quantity');

    try {
      const response = await fetchWithTimeout(this.fetchImpl, url.toString(), timeoutMs, signal);
      const body = await response.text();
      if (!response.ok) {
        return { ok: false, error: `Open Food Facts HTTP ${response.status}` };
      }
      return { ok: true, data: parseOpenFoodFactsResponse(body) };
    } catch (err) {
      if (signal?.aborted) throw err;
      const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.message === 'TIMEOUT');
      return { ok: false, error: isTimeout ? 'Open Food Facts timeout' : 'Network error' };
    }
  }

  async lookupBarcodeOpenFoodFacts(
    barcode: string,
    timeoutMs: number = SEARCH_TIMEOUT_MS,
    signal?: AbortSignal,
  ): Promise<BarcodeLookupResult> {
    const clean = barcode.trim();
    if (!clean) return { kind: 'not_found', barcode: clean };
    const url = new URL(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(clean)}.json`,
    );
    url.searchParams.set(
      'fields',
      'code,product_name,product_name_en,product_name_ru,product_name_tr,brands,nutriments,serving_size,serving_quantity',
    );

    try {
      const response = await fetchWithTimeout(this.fetchImpl, url.toString(), timeoutMs, signal);
      if (response.status === 404) {
        return { kind: 'not_found', barcode: clean };
      }
      const body = await response.text();
      if (!response.ok) {
        return { kind: 'network_error', barcode: clean, message: `HTTP ${response.status}` };
      }
      return parseOpenFoodFactsBarcodeResponse(clean, body);
    } catch (err) {
      if (signal?.aborted) throw err;
      const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.message === 'TIMEOUT');
      if (isTimeout) {
        return { kind: 'timeout', barcode: clean };
      }
      return {
        kind: 'network_error',
        barcode: clean,
        message: err instanceof Error ? err.message : 'Network error',
      };
    }
  }
}
