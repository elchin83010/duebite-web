import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppDatabase } from './database';
import { FoodRepository } from './foodRepository';
import { FoodSearchService } from '../network/foodSearchService';
import { FoodSource } from '../domain/types';

let counter = 0;

describe('AppDatabase & FoodRepository (IndexedDB)', () => {
  let db: AppDatabase;

  beforeEach(() => {
    counter += 1;
    db = new AppDatabase(`duebite_test_${Date.now()}_${counter}`);
  });

  afterEach(async () => {
    await db.close();
  });

  it('interleaves USDA and Open Food Facts results, caches them, and merges custom foods first', async () => {
    await db.insertCustomFood({
      name: 'Homemade Yogurt',
      kcalPer100g: 70,
      proteinPer100g: 5,
      fatPer100g: 3,
      carbsPer100g: 5,
      createdAt: Date.now(),
      isFavorite: false,
      lastGrams: 150,
      lastUsedAt: 0,
      barcode: '',
    });

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('api.nal.usda.gov')) {
        return new Response(
          JSON.stringify({
            foods: [
              {
                fdcId: 1,
                description: 'Yogurt Plain USDA',
                foodNutrients: [
                  { nutrientId: 1008, unitName: 'KCAL', value: 61 },
                  { nutrientId: 1003, unitName: 'G', value: 3.5 },
                ],
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          products: [
            {
              code: '111',
              product_name: 'Yogurt OFF',
              brands: 'BrandX',
              nutriments: { 'energy-kcal_100g': 65, proteins_100g: 4 },
            },
          ],
        }),
        { status: 200 },
      );
    };

    const repo = new FoodRepository(db, new FoodSearchService(mockFetch));
    const res = await repo.searchFoods('yogurt', '');
    expect(res.offlineFallback).toBe(false);
    expect(res.items).toHaveLength(3);
    expect(new Set(res.items.map((i) => i.sourceType))).toEqual(
      new Set([FoodSource.CUSTOM, FoodSource.USDA, FoodSource.OPEN_FOOD_FACTS]),
    );
    // Ranking puts closer title matches ("Yogurt OFF", "Yogurt Plain USDA") ahead of "Homemade Yogurt".
    expect(res.items[0].name).toBe('Yogurt OFF');

    const cached = await db.getAllCachedFoods();
    expect(cached).toHaveLength(2);
  });

  it('falls back to local cache when both remote APIs fail', async () => {
    await db.upsertCachedFood({
      cacheKey: 'off:222',
      name: 'Cached Oats',
      brand: 'OatCo',
      kcalPer100g: 370,
      proteinPer100g: 12,
      fatPer100g: 6,
      carbsPer100g: 60,
      sourceType: FoodSource.OPEN_FOOD_FACTS,
      cachedAt: 100,
      lastUsedAt: 100,
      isFavorite: false,
      lastGrams: 50,
      barcode: '222',
    });

    const failingFetch: typeof fetch = async () => {
      throw new Error('Offline');
    };
    const repo = new FoodRepository(db, new FoodSearchService(failingFetch));
    const res = await repo.searchFoods('oats', '');
    expect(res.offlineFallback).toBe(true);
    expect(res.items).toHaveLength(1);
    expect(res.items[0].name).toBe('Cached Oats');
  });

  it('saves and retrieves scanned barcode locally before calling network', async () => {
    let networkCalls = 0;
    const mockFetch: typeof fetch = async () => {
      networkCalls += 1;
      return new Response(JSON.stringify({ status: 0 }), { status: 404 });
    };
    const repo = new FoodRepository(db, new FoodSearchService(mockFetch));
    await repo.saveScannedProduct({
      barcode: '4601234567890',
      name: 'Local Bar',
      brand: 'Fit',
      grams: 45,
      kcalPer100g: 400,
      proteinPer100g: 20,
      fatPer100g: 15,
      carbsPer100g: 45,
      sourceType: FoodSource.MANUAL,
    });

    const found = await repo.lookupByBarcode('4601234567890');
    expect(networkCalls).toBe(0);
    expect(found.kind).toBe('found');
    if (found.kind === 'found') {
      expect(found.product.name).toBe('Local Bar');
      expect(found.product.lastGrams).toBe(45);
      expect(found.product.fromCache).toBe(true);
    }
  });
});
