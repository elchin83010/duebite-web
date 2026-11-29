import { describe, expect, it } from 'vitest';
import { evaluateCandidates } from './aiFoodResolver';
import { FoodSource, type FoodCandidate } from './types';

function makeCandidate(name: string, sourceType: string = FoodSource.USDA): FoodCandidate {
  return {
    cacheKey: `${sourceType.toLowerCase()}:${name.toLowerCase()}`,
    name,
    brand: '',
    kcalPer100g: 200,
    proteinPer100g: 15,
    fatPer100g: 8,
    carbsPer100g: 10,
    sourceType,
    fromCache: false,
    barcode: '',
    lastGrams: 100,
  };
}

describe('AiFoodResolver.evaluateCandidates', () => {
  it('picks strong match for exact/close database items', () => {
    const res = evaluateCandidates('chicken breast cooked', [
      makeCandidate('Chicken breast, cooked, roasted', FoodSource.USDA),
      makeCandidate('Chicken bouillon powder', FoodSource.OPEN_FOOD_FACTS),
    ]);
    expect(res.confidence).toBe('STRONG');
    expect(res.bestStrong?.name).toBe('Chicken breast, cooked, roasted');
  });

  it('penalizes isolated patty/sauce when user asked for a whole dish like cheeseburger', () => {
    const res = evaluateCandidates('cheeseburger with bun', [
      makeCandidate('Beef patty cooked', FoodSource.USDA),
      makeCandidate('Burger sauce dressing', FoodSource.OPEN_FOOD_FACTS),
    ]);
    expect(res.confidence).toBe('WEAK');
    expect(res.bestStrong).toBeNull();
    expect(res.suggestions).toHaveLength(2);
  });

  it('matches whole cheeseburger when present', () => {
    const res = evaluateCandidates('cheeseburger', [
      makeCandidate('Beef patty', FoodSource.USDA),
      makeCandidate('Cheeseburger', FoodSource.USDA),
    ]);
    expect(res.confidence).toBe('STRONG');
    expect(res.bestStrong?.name).toBe('Cheeseburger');
  });
});
