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

  it('rejects isolated patty/sauce when user asked for a whole dish like cheeseburger', () => {
    const res = evaluateCandidates('cheeseburger with bun', [
      makeCandidate('Beef patty cooked', FoodSource.USDA),
      makeCandidate('Burger sauce dressing', FoodSource.OPEN_FOOD_FACTS),
    ]);
    expect(res.confidence).toBe('NONE');
    expect(res.bestStrong).toBeNull();
    expect(res.suggestions).toHaveLength(0);
  });

  it('returns WEAK suggestions without auto-selecting when a token overlaps but whole-dish check fails', () => {
    const res = evaluateCandidates('burger with bun', [
      makeCandidate('Burger patty cooked', FoodSource.USDA),
    ]);
    expect(res.confidence).toBe('WEAK');
    expect(res.bestStrong).toBeNull();
    expect(res.suggestions).toHaveLength(1);
  });

  it('matches whole cheeseburger when present', () => {
    const res = evaluateCandidates('cheeseburger', [
      makeCandidate('Beef patty', FoodSource.USDA),
      makeCandidate('Cheeseburger', FoodSource.USDA),
    ]);
    expect(res.confidence).toBe('STRONG');
    expect(res.bestStrong?.name).toBe('Cheeseburger');
  });

  it('never matches Boba spread to Tea, hot, with milk (category mismatch spread vs drink)', () => {
    const res = evaluateCandidates(
      'milk tea',
      [makeCandidate('Tea, hot, with milk', FoodSource.USDA)],
      'Boba spread',
    );
    expect(res.confidence).toBe('NONE');
    expect(res.bestStrong).toBeNull();
    expect(res.suggestions).toHaveLength(0);

    const directRes = evaluateCandidates(
      'boba milk tea spread',
      [makeCandidate('Tea, hot, with milk', FoodSource.USDA)],
      'Boba spread',
    );
    expect(directRes.confidence).toBe('NONE');
    expect(directRes.bestStrong).toBeNull();
    expect(directRes.suggestions).toHaveLength(0);
  });

  it('offers relevant spread option as WEAK or STRONG when an actual spread candidate exists', () => {
    const res = evaluateCandidates(
      'boba milk tea spread',
      [
        makeCandidate('Tea, hot, with milk', FoodSource.USDA),
        makeCandidate('Milk tea cream spread', FoodSource.OPEN_FOOD_FACTS),
      ],
      'Boba spread',
    );
    expect(res.bestStrong?.name).not.toBe('Tea, hot, with milk');
    expect(res.suggestions.map((s) => s.name)).toEqual(['Milk tea cream spread']);
  });
});
