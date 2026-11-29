import { describe, expect, it } from 'vitest';
import {
  parseOpenFoodFactsBarcodeResponse,
  parseOpenFoodFactsResponse,
  parseUsdaResponse,
} from './foodSearchService';
import { isBarcodeNutritionComplete } from '../domain/types';

describe('FoodSearchService parsers', () => {
  it('parses USDA foods including kJ to kcal conversion', () => {
    const json = JSON.stringify({
      foods: [
        {
          fdcId: 12345,
          description: 'Chicken breast, grilled',
          brandOwner: 'Farm Co',
          foodNutrients: [
            { nutrientId: 1008, unitName: 'KCAL', value: 165 },
            { nutrientId: 1003, unitName: 'G', value: 31 },
            { nutrientId: 1004, unitName: 'G', value: 3.6 },
            { nutrientId: 1005, unitName: 'G', value: 0 },
          ],
        },
        {
          fdcId: 67890,
          description: 'Oat drink',
          foodNutrients: [
            { nutrientNumber: '1062', unitName: 'KJ', value: 418.4 },
            { nutrientNumber: '203', unitName: 'G', value: 1 },
          ],
        },
      ],
    });
    const parsed = parseUsdaResponse(json);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      cacheKey: 'usda:12345',
      name: 'Chicken breast, grilled',
      brand: 'Farm Co',
      kcalPer100g: 165,
      proteinPer100g: 31,
      fatPer100g: 3.6,
      carbsPer100g: 0,
    });
    expect(parsed[1].kcalPer100g).toBeCloseTo(100, 3);
  });

  it('parses Open Food Facts search response', () => {
    const json = JSON.stringify({
      products: [
        {
          code: '3017620422003',
          product_name: 'Nutella',
          brands: 'Ferrero',
          nutriments: {
            'energy-kcal_100g': 539,
            proteins_100g: 6.3,
            fat_100g: 30.9,
            carbohydrates_100g: 57.5,
          },
        },
      ],
    });
    const parsed = parseOpenFoodFactsResponse(json);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      cacheKey: 'off:3017620422003',
      barcode: '3017620422003',
      name: 'Nutella',
      brand: 'Ferrero',
      kcalPer100g: 539,
    });
  });

  it('keeps unknown barcode nutrition fields as null instead of substituting 0', () => {
    const json = JSON.stringify({
      status: 1,
      product: {
        code: '4600000000001',
        product_name_ru: 'Кефир 2.5%',
        brands: 'Молочный',
        nutriments: {
          'energy-kcal_100g': 53,
          proteins_100g: 3,
          // fat_100g and carbohydrates_100g intentionally missing!
        },
      },
    });
    const res = parseOpenFoodFactsBarcodeResponse('4600000000001', json);
    expect(res.kind).toBe('found');
    if (res.kind === 'found') {
      expect(res.product.name).toBe('Кефир 2.5%');
      expect(res.product.kcalPer100g).toBe(53);
      expect(res.product.proteinPer100g).toBe(3);
      expect(res.product.fatPer100g).toBeNull();
      expect(res.product.carbsPer100g).toBeNull();
      expect(isBarcodeNutritionComplete(res.product)).toBe(false);
    }
  });
});
