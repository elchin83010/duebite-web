import {
  FoodSource,
  cachedFoodToCandidate,
  historyKeyFor,
  type BarcodeLookupResult,
  type CachedFood,
  type DiaryEntry,
  type FoodCandidate,
  type FoodHistory,
  type FoodSearchResult,
} from '../domain/types';
import type { AppDatabase } from './database';
import { deduplicateAndRank } from '../domain/foodSearchRanking';
import { FoodSearchService, SEARCH_TIMEOUT_MS } from '../network/foodSearchService';

export const MAX_CACHE_ITEMS = 100;

export class FoodRepository {
  private readonly db: AppDatabase;
  private readonly searchService: FoodSearchService;

  constructor(db: AppDatabase, searchService: FoodSearchService) {
    this.db = db;
    this.searchService = searchService;
  }

  async searchFoods(
    query: string,
    usdaApiKey: string,
    options?: {
      includeRemote?: boolean;
      remoteTimeoutMs?: number;
      signal?: AbortSignal;
    },
  ): Promise<FoodSearchResult> {
    const includeRemote = options?.includeRemote ?? true;
    const remoteTimeoutMs = options?.remoteTimeoutMs ?? SEARCH_TIMEOUT_MS;
    const trimmed = query.trim();
    if (!trimmed) {
      return { items: [], offlineFallback: false, warningMessage: null };
    }

    const customMatches: FoodCandidate[] = (await this.db.searchCustomFoodsByName(trimmed)).map(
      (custom) => ({
        cacheKey: `custom:${custom.id}`,
        name: custom.name,
        brand: '',
        kcalPer100g: custom.kcalPer100g,
        proteinPer100g: custom.proteinPer100g,
        fatPer100g: custom.fatPer100g,
        carbsPer100g: custom.carbsPer100g,
        sourceType: FoodSource.CUSTOM,
        fromCache: false,
        barcode: custom.barcode,
        lastGrams: custom.lastGrams,
        portionName: custom.portionName ?? '',
        portionGrams: custom.portionGrams ?? null,
      }),
    );

    const cacheMatches: FoodCandidate[] = (await this.db.searchCachedFoodsByName(trimmed)).map(
      cachedFoodToCandidate,
    );

    if (!includeRemote) {
      return {
        items: deduplicateAndRank(trimmed, [...customMatches, ...cacheMatches]),
        offlineFallback: false,
        warningMessage: null,
      };
    }

    const [usdaResult, offResult] = await Promise.all([
      this.searchService.searchUsda(trimmed, usdaApiKey, remoteTimeoutMs, options?.signal),
      this.searchService.searchOpenFoodFacts(trimmed, remoteTimeoutMs, options?.signal),
    ]);

    const usdaList = usdaResult.ok ? usdaResult.data : [];
    const offList = offResult.ok ? offResult.data : [];

    // Interleave USDA and Open Food Facts so both databases stay visible near the top.
    const remoteItems: FoodCandidate[] = [];
    const maxLen = Math.max(usdaList.length, offList.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < usdaList.length) remoteItems.push(usdaList[i]);
      if (i < offList.length) remoteItems.push(offList[i]);
    }

    if (remoteItems.length > 0) {
      const now = Date.now();
      const toCache: CachedFood[] = [];
      for (const item of remoteItems.slice(0, 20)) {
        const existing = await this.db.getCachedFoodByKey(item.cacheKey);
        toCache.push({
          id: existing?.id,
          cacheKey: item.cacheKey,
          name: item.name,
          brand: item.brand,
          kcalPer100g: item.kcalPer100g,
          proteinPer100g: item.proteinPer100g,
          fatPer100g: item.fatPer100g,
          carbsPer100g: item.carbsPer100g,
          sourceType: item.sourceType,
          cachedAt: now,
          lastUsedAt: existing?.lastUsedAt ?? now,
          isFavorite: existing?.isFavorite ?? false,
          lastGrams: existing?.lastGrams ?? 100,
          barcode: item.barcode || existing?.barcode || '',
          portionName: item.portionName?.trim() ? item.portionName : (existing?.portionName ?? ''),
          portionGrams: item.portionGrams ?? existing?.portionGrams ?? null,
        });
      }
      await this.db.upsertCachedFoods(toCache);
      await this.db.trimCachedFoods(MAX_CACHE_ITEMS);
    }

    const bothFailed = !usdaResult.ok && !offResult.ok;
    const partialWarning = bothFailed
      ? null
      : !usdaResult.ok
        ? `USDA: ${usdaResult.error}`
        : !offResult.ok
          ? `Open Food Facts: ${offResult.error}`
          : null;

    return {
      items: deduplicateAndRank(trimmed, [...customMatches, ...remoteItems, ...cacheMatches]),
      offlineFallback: bothFailed,
      warningMessage: partialWarning,
    };
  }

  async markCandidateUsed(
    candidate: FoodCandidate,
    grams: number = candidate.lastGrams,
    portion?: { portionName?: string; portionGrams?: number | null },
  ): Promise<void> {
    const now = Date.now();
    const resolvedPortionName =
      portion?.portionName !== undefined ? portion.portionName : candidate.portionName;
    const resolvedPortionGrams =
      portion?.portionGrams !== undefined ? portion.portionGrams : candidate.portionGrams;

    if (
      candidate.sourceType === FoodSource.USDA ||
      candidate.sourceType === FoodSource.OPEN_FOOD_FACTS
    ) {
      const existing = await this.db.getCachedFoodByKey(candidate.cacheKey);
      await this.db.upsertCachedFood({
        id: existing?.id,
        cacheKey: candidate.cacheKey,
        name: candidate.name,
        brand: candidate.brand,
        kcalPer100g: candidate.kcalPer100g,
        proteinPer100g: candidate.proteinPer100g,
        fatPer100g: candidate.fatPer100g,
        carbsPer100g: candidate.carbsPer100g,
        sourceType: candidate.sourceType,
        cachedAt: existing?.cachedAt ?? now,
        lastUsedAt: now,
        isFavorite: existing?.isFavorite ?? false,
        lastGrams: grams,
        barcode: candidate.barcode || existing?.barcode || '',
        portionName: resolvedPortionName?.trim()
          ? resolvedPortionName
          : (existing?.portionName ?? ''),
        portionGrams: resolvedPortionGrams ?? existing?.portionGrams ?? null,
      });
      await this.db.trimCachedFoods(MAX_CACHE_ITEMS);
    }

    const key = historyKeyFor({
      foodName: candidate.name,
      sourceType: candidate.sourceType,
      cacheKey: candidate.cacheKey,
      barcode: candidate.barcode,
    });
    const existingHistory = await this.db.getFoodHistoryByKey(key);
    await this.db.upsertFoodHistory({
      historyKey: key,
      foodName: candidate.name,
      dbProductName:
        candidate.sourceType === FoodSource.USDA ||
        candidate.sourceType === FoodSource.OPEN_FOOD_FACTS
          ? candidate.name
          : '',
      barcode: candidate.barcode,
      kcalPer100g: candidate.kcalPer100g,
      proteinPer100g: candidate.proteinPer100g,
      fatPer100g: candidate.fatPer100g,
      carbsPer100g: candidate.carbsPer100g,
      sourceType: candidate.sourceType,
      lastGrams: grams,
      isFavorite: existingHistory?.isFavorite ?? false,
      lastUsedAt: now,
      portionName: resolvedPortionName?.trim()
        ? resolvedPortionName
        : (existingHistory?.portionName ?? ''),
      portionGrams: resolvedPortionGrams ?? existingHistory?.portionGrams ?? null,
    });
  }

  async recordDiaryEntryUsed(entry: DiaryEntry, cacheKey = ''): Promise<void> {
    const matchedExisting =
      !entry.barcode.trim() && !cacheKey.trim()
        ? await this.db.findFoodHistoryByNameAndSource(entry.foodName, entry.sourceType)
        : undefined;
    const key =
      matchedExisting?.historyKey ??
      historyKeyFor({
        foodName: entry.foodName,
        sourceType: entry.sourceType,
        cacheKey,
        barcode: entry.barcode,
      });
    const existing = matchedExisting ?? (await this.db.getFoodHistoryByKey(key));
    await this.db.upsertFoodHistory({
      historyKey: key,
      foodName: entry.foodName,
      dbProductName: entry.dbProductName,
      barcode: entry.barcode,
      kcalPer100g: entry.kcalPer100g,
      proteinPer100g: entry.proteinPer100g,
      fatPer100g: entry.fatPer100g,
      carbsPer100g: entry.carbsPer100g,
      sourceType: entry.sourceType,
      lastGrams: entry.grams,
      isFavorite: existing?.isFavorite ?? false,
      lastUsedAt: Date.now(),
      portionName: entry.portionName?.trim()
        ? entry.portionName
        : (existing?.portionName ?? ''),
      portionGrams: entry.portionGrams ?? existing?.portionGrams ?? null,
    });
  }

  async toggleHistoryFavorite(item: FoodHistory): Promise<void> {
    await this.db.setFoodHistoryFavorite(item.historyKey, !item.isFavorite);
  }

  async toggleCandidateFavorite(candidate: FoodCandidate, grams = 100): Promise<boolean> {
    const key = historyKeyFor({
      foodName: candidate.name,
      sourceType: candidate.sourceType,
      cacheKey: candidate.cacheKey,
      barcode: candidate.barcode,
    });
    const existing = await this.db.getFoodHistoryByKey(key);
    const nextFav = !(existing?.isFavorite ?? false);
    await this.db.upsertFoodHistory({
      historyKey: key,
      foodName: candidate.name,
      dbProductName:
        candidate.sourceType === FoodSource.USDA ||
        candidate.sourceType === FoodSource.OPEN_FOOD_FACTS
          ? candidate.name
          : '',
      barcode: candidate.barcode,
      kcalPer100g: candidate.kcalPer100g,
      proteinPer100g: candidate.proteinPer100g,
      fatPer100g: candidate.fatPer100g,
      carbsPer100g: candidate.carbsPer100g,
      sourceType: candidate.sourceType,
      lastGrams: existing?.lastGrams ?? grams,
      isFavorite: nextFav,
      lastUsedAt: existing?.lastUsedAt ?? Date.now(),
      portionName: candidate.portionName?.trim()
        ? candidate.portionName
        : (existing?.portionName ?? ''),
      portionGrams: candidate.portionGrams ?? existing?.portionGrams ?? null,
    });
    return nextFav;
  }

  async lookupByBarcode(barcode: string, signal?: AbortSignal): Promise<BarcodeLookupResult> {
    const clean = barcode.trim();
    if (!clean) return { kind: 'not_found', barcode: clean };

    const custom = await this.db.findCustomFoodByBarcode(clean);
    if (custom) {
      return {
        kind: 'found',
        product: {
          barcode: clean,
          name: custom.name,
          brand: '',
          kcalPer100g: custom.kcalPer100g,
          proteinPer100g: custom.proteinPer100g,
          fatPer100g: custom.fatPer100g,
          carbsPer100g: custom.carbsPer100g,
          lastGrams: custom.lastGrams > 0 ? custom.lastGrams : 100,
          sourceType: FoodSource.CUSTOM,
          fromCache: true,
          portionName: custom.portionName ?? '',
          portionGrams: custom.portionGrams ?? null,
        },
      };
    }

    const cached = await this.db.findCachedFoodByBarcode(clean);
    if (cached) {
      return {
        kind: 'found',
        product: {
          barcode: clean,
          name: cached.name,
          brand: cached.brand,
          kcalPer100g: cached.kcalPer100g,
          proteinPer100g: cached.proteinPer100g,
          fatPer100g: cached.fatPer100g,
          carbsPer100g: cached.carbsPer100g,
          lastGrams: cached.lastGrams > 0 ? cached.lastGrams : 100,
          sourceType: cached.sourceType,
          fromCache: true,
          portionName: cached.portionName ?? '',
          portionGrams: cached.portionGrams ?? null,
        },
      };
    }

    const history = await this.db.findFoodHistoryByBarcode(clean);
    if (history) {
      return {
        kind: 'found',
        product: {
          barcode: clean,
          name: history.foodName,
          brand: '',
          kcalPer100g: history.kcalPer100g,
          proteinPer100g: history.proteinPer100g,
          fatPer100g: history.fatPer100g,
          carbsPer100g: history.carbsPer100g,
          lastGrams: history.lastGrams > 0 ? history.lastGrams : 100,
          sourceType: history.sourceType,
          fromCache: true,
          portionName: history.portionName ?? '',
          portionGrams: history.portionGrams ?? null,
        },
      };
    }

    return this.searchService.lookupBarcodeOpenFoodFacts(clean, SEARCH_TIMEOUT_MS, signal);
  }

  async saveScannedProduct(params: {
    barcode: string;
    name: string;
    brand: string;
    grams: number;
    kcalPer100g: number;
    proteinPer100g: number;
    fatPer100g: number;
    carbsPer100g: number;
    sourceType: string;
    portionName?: string;
    portionGrams?: number | null;
  }): Promise<FoodCandidate> {
    const cleanBarcode = params.barcode.trim();
    const now = Date.now();
    const defaultCacheKey =
      params.sourceType === FoodSource.OPEN_FOOD_FACTS
        ? `off:${cleanBarcode}`
        : `barcode:${cleanBarcode}`;
    const existing =
      (await this.db.getCachedFoodByKey(defaultCacheKey)) ??
      (await this.db.findCachedFoodByBarcode(cleanBarcode));
    const resolvedCacheKey = existing?.cacheKey ?? defaultCacheKey;
    const resolvedPortionName = params.portionName?.trim()
      ? params.portionName
      : (existing?.portionName ?? '');
    const resolvedPortionGrams = params.portionGrams ?? existing?.portionGrams ?? null;

    await this.db.upsertCachedFood({
      id: existing?.id,
      cacheKey: resolvedCacheKey,
      name: params.name.trim(),
      brand: params.brand.trim(),
      kcalPer100g: params.kcalPer100g,
      proteinPer100g: params.proteinPer100g,
      fatPer100g: params.fatPer100g,
      carbsPer100g: params.carbsPer100g,
      sourceType: params.sourceType,
      cachedAt: existing?.cachedAt ?? now,
      lastUsedAt: now,
      isFavorite: existing?.isFavorite ?? false,
      lastGrams: params.grams,
      barcode: cleanBarcode,
      portionName: resolvedPortionName,
      portionGrams: resolvedPortionGrams,
    });
    await this.db.trimCachedFoods(MAX_CACHE_ITEMS);

    const candidate: FoodCandidate = {
      cacheKey: resolvedCacheKey,
      name: params.name.trim(),
      brand: params.brand.trim(),
      kcalPer100g: params.kcalPer100g,
      proteinPer100g: params.proteinPer100g,
      fatPer100g: params.fatPer100g,
      carbsPer100g: params.carbsPer100g,
      sourceType: params.sourceType,
      fromCache: false,
      barcode: cleanBarcode,
      lastGrams: params.grams,
      portionName: resolvedPortionName,
      portionGrams: resolvedPortionGrams,
    };
    await this.markCandidateUsed(candidate, params.grams, {
      portionName: resolvedPortionName,
      portionGrams: resolvedPortionGrams,
    });
    return candidate;
  }
}
