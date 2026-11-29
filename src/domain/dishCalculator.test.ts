import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { calculateDishPer100g, calculateDishTotals, dishToFoodCandidate } from './dishCalculator';
import { AppDatabase } from '../data/database';
import { createBackup, importBackup, parseBackupJson } from '../data/backupService';
import { FoodSource, MealType, type CustomDish } from './types';

let seq = 0;

describe('dishCalculator & CustomDish immutability', () => {
  let db: AppDatabase;

  beforeEach(() => {
    seq += 1;
    db = new AppDatabase(`duebite_dish_test_${Date.now()}_${seq}`);
  });

  afterEach(async () => {
    await db.close();
  });

  it('computes total dish macros and per-100g macros using cooked weight', () => {
    const ingredients = [
      {
        name: 'Dry Oats',
        grams: 100,
        kcalPer100g: 370,
        proteinPer100g: 12,
        fatPer100g: 6,
        carbsPer100g: 60,
        sourceType: FoodSource.USDA,
      },
      {
        name: 'Milk',
        grams: 300,
        kcalPer100g: 50,
        proteinPer100g: 3,
        fatPer100g: 2.5,
        carbsPer100g: 4.7,
        sourceType: FoodSource.USDA,
      },
    ];
    // Totals: kcal=370+150=520, P=12+9=21, F=6+7.5=13.5, C=60+14.1=74.1
    const totals = calculateDishTotals(ingredients);
    expect(totals.kcal).toBeCloseTo(520, 4);
    expect(totals.protein).toBeCloseTo(21, 4);

    // Cooked weight reduced by evaporation to 350g -> per 100g = totals * 100 / 350
    const per100 = calculateDishPer100g(ingredients, 350);
    expect(per100.kcal).toBeCloseTo((520 * 100) / 350, 4);
    expect(per100.protein).toBeCloseTo((21 * 100) / 350, 4);
  });

  it('does not alter past diary entries when the recipe is later edited, and exports/imports dishes', async () => {
    const dishId = await db.insertCustomDish({
      name: 'Chicken Soup',
      cookedWeightGrams: 500,
      createdAt: 1000,
      updatedAt: 1000,
      ingredients: [
        {
          name: 'Chicken',
          grams: 200,
          kcalPer100g: 165,
          proteinPer100g: 31,
          fatPer100g: 3.6,
          carbsPer100g: 0,
          sourceType: FoodSource.USDA,
        },
      ],
    });

    const originalDish: CustomDish = (await db.getAllCustomDishes())[0];
    const candidate = dishToFoodCandidate(originalDish);
    // Log 250g portion (snapshot per 100g = 66 kcal)
    await db.insertDiaryEntry({
      dateKey: '2026-11-29',
      foodName: candidate.name,
      grams: 250,
      kcalPer100g: candidate.kcalPer100g,
      proteinPer100g: candidate.proteinPer100g,
      fatPer100g: candidate.fatPer100g,
      carbsPer100g: candidate.carbsPer100g,
      sourceType: FoodSource.CUSTOM,
      isApprox: false,
      createdAt: 1001,
      mealType: MealType.LUNCH,
      dbProductName: '',
      barcode: '',
    });

    // Edit recipe: double chicken -> per100g becomes 132 kcal
    await db.updateCustomDish({
      ...originalDish,
      id: dishId,
      ingredients: [{ ...originalDish.ingredients[0], grams: 400 }],
      updatedAt: 2000,
    });

    // Past diary entry remains at original 66 kcal/100g
    const pastEntries = await db.getDiaryEntriesForDate('2026-11-29');
    expect(pastEntries[0].kcalPer100g).toBeCloseTo(66, 4);

    // Export & import roundtrip preserves customDishes
    const backup = await createBackup(db, { dailyKcalGoal: 2000, language: 'en' });
    const parsed = parseBackupJson(JSON.stringify(backup));
    expect(parsed.customDishes).toHaveLength(1);
    expect(parsed.customDishes[0].ingredients[0].grams).toBe(400);

    await importBackup(db, parsed, 'replace');
    const restoredDishes = await db.getAllCustomDishes();
    expect(restoredDishes).toHaveLength(1);
    expect(restoredDishes[0].name).toBe('Chicken Soup');
  });
});
