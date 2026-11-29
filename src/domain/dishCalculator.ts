import { calculateMacros } from './nutritionCalculator';
import {
  FoodSource,
  ZERO_MACROS,
  type CustomDish,
  type DishIngredient,
  type FoodCandidate,
  type MacroTotals,
} from './types';

export function calculateDishTotals(ingredients: readonly DishIngredient[]): MacroTotals {
  let kcal = 0;
  let protein = 0;
  let fat = 0;
  let carbs = 0;
  for (const ing of ingredients) {
    const m = calculateMacros(
      ing.grams,
      ing.kcalPer100g,
      ing.proteinPer100g,
      ing.fatPer100g,
      ing.carbsPer100g,
    );
    kcal += m.kcal;
    protein += m.protein;
    fat += m.fat;
    carbs += m.carbs;
  }
  return { kcal, protein, fat, carbs };
}

export function calculateDishPer100g(
  ingredients: readonly DishIngredient[],
  cookedWeightGrams: number,
): MacroTotals {
  if (!Number.isFinite(cookedWeightGrams) || cookedWeightGrams <= 0) {
    return ZERO_MACROS;
  }
  const totals = calculateDishTotals(ingredients);
  const factor = 100.0 / cookedWeightGrams;
  return {
    kcal: totals.kcal * factor,
    protein: totals.protein * factor,
    fat: totals.fat * factor,
    carbs: totals.carbs * factor,
  };
}

export function dishToFoodCandidate(dish: CustomDish): FoodCandidate {
  const per100 = calculateDishPer100g(dish.ingredients, dish.cookedWeightGrams);
  return {
    cacheKey: `dish:${dish.id ?? dish.name.toLowerCase()}`,
    name: dish.name,
    brand: '',
    kcalPer100g: per100.kcal,
    proteinPer100g: per100.protein,
    fatPer100g: per100.fat,
    carbsPer100g: per100.carbs,
    sourceType: FoodSource.CUSTOM,
    fromCache: false,
    barcode: '',
    lastGrams: Math.min(250, dish.cookedWeightGrams > 0 ? dish.cookedWeightGrams : 100),
  };
}
