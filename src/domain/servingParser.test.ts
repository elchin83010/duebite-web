import { describe, expect, it } from 'vitest';
import { parseOpenFoodFactsServing, parseUsdaServing } from './servingParser';

describe('servingParser', () => {
  it('parses USDA gram servings and rejects ml/oz/kg/mg', () => {
    expect(parseUsdaServing(45, 'g', '1 bar')).toEqual({
      portionGrams: 45,
      portionName: '1 bar',
    });
    expect(parseUsdaServing(30, 'GRM', '2 cookies')).toEqual({
      portionGrams: 30,
      portionName: '2 cookies',
    });
    // Never confuse ml or oz with grams
    expect(parseUsdaServing(250, 'ml', '1 cup')).toEqual({
      portionGrams: null,
      portionName: '',
    });
    expect(parseUsdaServing(1, 'oz', '1 oz')).toEqual({
      portionGrams: null,
      portionName: '',
    });
    expect(parseUsdaServing(500, 'mg', '1 tablet')).toEqual({
      portionGrams: null,
      portionName: '',
    });
  });

  it('parses Open Food Facts gram servings and rejects ml or missing units', () => {
    expect(parseOpenFoodFactsServing(45, '1 bar (45 g)')).toEqual({
      portionGrams: 45,
      portionName: '1 bar',
    });
    expect(parseOpenFoodFactsServing(28, '28g')).toEqual({
      portionGrams: 28,
      portionName: '',
    });
    expect(parseOpenFoodFactsServing(25, '1 шт (25 гр)')).toEqual({
      portionGrams: 25,
      portionName: '1 шт',
    });
    // Rejects ml even if serving_quantity is numeric
    expect(parseOpenFoodFactsServing(250, '250 ml')).toEqual({
      portionGrams: null,
      portionName: '',
    });
    // Never assumes serving_quantity is grams when serving_size text is absent
    expect(parseOpenFoodFactsServing(200, null)).toEqual({
      portionGrams: null,
      portionName: '',
    });
    expect(parseOpenFoodFactsServing(150, '1 cup')).toEqual({
      portionGrams: null,
      portionName: '',
    });
  });
});
