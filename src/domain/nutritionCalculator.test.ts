import { describe, expect, it } from 'vitest';
import {
  calculateDayTotals,
  calculateMacros,
  calculatePortionValue,
  formatNumber,
  parseNonNegativeDouble,
  parsePositiveDouble,
  shiftDateKey,
  todayDateKey,
} from './nutritionCalculator';
import { FoodSource, MealType, defaultMealTypeForNow, type DiaryEntry } from './types';

describe('NutritionCalculator', () => {
  it('computes portion values using exact formula grams * valuePer100g / 100', () => {
    expect(calculatePortionValue(150, 165)).toBeCloseTo(247.5, 5);
    expect(calculatePortionValue(0, 165)).toBe(0);
    expect(calculatePortionValue(-10, 165)).toBe(0);
    expect(calculatePortionValue(100, -5)).toBe(0);
    expect(calculatePortionValue(Number.NaN, 100)).toBe(0);
  });

  it('sums daily totals across entries', () => {
    const entries: DiaryEntry[] = [
      {
        id: 1,
        dateKey: '2026-11-30',
        foodName: 'Chicken breast',
        grams: 180,
        kcalPer100g: 165,
        proteinPer100g: 31,
        fatPer100g: 3.6,
        carbsPer100g: 0,
        sourceType: FoodSource.USDA,
        isApprox: false,
        createdAt: 1,
        mealType: MealType.LUNCH,
        dbProductName: 'Chicken breast',
        barcode: '',
      },
      {
        id: 2,
        dateKey: '2026-11-30',
        foodName: 'Rice',
        grams: 150,
        kcalPer100g: 130,
        proteinPer100g: 2.7,
        fatPer100g: 0.3,
        carbsPer100g: 28,
        sourceType: FoodSource.USDA,
        isApprox: false,
        createdAt: 2,
        mealType: MealType.LUNCH,
        dbProductName: 'Rice',
        barcode: '',
      },
    ];
    const totals = calculateDayTotals(entries);
    expect(totals.kcal).toBeCloseTo(297 + 195, 5);
    expect(totals.protein).toBeCloseTo(55.8 + 4.05, 5);
    expect(totals.fat).toBeCloseTo(6.48 + 0.45, 5);
    expect(totals.carbs).toBeCloseTo(42, 5);
  });

  it('parses decimal numbers with dot or comma and rejects invalid input', () => {
    expect(parseNonNegativeDouble('12,5')).toBe(12.5);
    expect(parseNonNegativeDouble('0')).toBe(0);
    expect(parseNonNegativeDouble('-1')).toBeNull();
    expect(parseNonNegativeDouble('12abc')).toBeNull();
    expect(parsePositiveDouble('0')).toBeNull();
    expect(parsePositiveDouble('0.5')).toBe(0.5);
  });

  it('formats numbers matching android NutritionCalculator.formatNumber', () => {
    expect(formatNumber(12.04)).toBe('12');
    expect(formatNumber(12.34)).toBe('12.3');
    expect(formatNumber(247.5, 0)).toBe('248');
    expect(formatNumber(Number.NaN)).toBe('0');
  });

  it('shifts date keys cleanly across month and year boundaries', () => {
    expect(shiftDateKey('2026-01-01', -1)).toBe('2025-12-31');
    expect(shiftDateKey('2026-02-28', 1)).toBe('2026-03-01');
    expect(todayDateKey(new Date(2026, 10, 30))).toBe('2026-11-30');
  });

  it('picks default meal type by hour of day', () => {
    expect(defaultMealTypeForNow(new Date(2026, 0, 1, 8, 0))).toBe(MealType.BREAKFAST);
    expect(defaultMealTypeForNow(new Date(2026, 0, 1, 13, 0))).toBe(MealType.LUNCH);
    expect(defaultMealTypeForNow(new Date(2026, 0, 1, 19, 0))).toBe(MealType.DINNER);
    expect(defaultMealTypeForNow(new Date(2026, 0, 1, 23, 0))).toBe(MealType.SNACK);
  });

  it('calculates all macros together', () => {
    const m = calculateMacros(200, 100, 10, 5, 20);
    expect(m).toEqual({ kcal: 200, protein: 20, fat: 10, carbs: 40 });
  });
});
