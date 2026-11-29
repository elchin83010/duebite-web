import type { StringKey } from '../i18n/strings';

export const FoodSource = {
  CUSTOM: 'CUSTOM',
  MANUAL: 'MANUAL',
  USDA: 'USDA',
  OPEN_FOOD_FACTS: 'OPEN_FOOD_FACTS',
  CACHE: 'CACHE',
  AI_ESTIMATE: 'AI_ESTIMATE',
} as const;

export type FoodSourceType = (typeof FoodSource)[keyof typeof FoodSource] | string;

export function foodSourceLabelKey(sourceType: string): StringKey {
  switch (sourceType.toUpperCase()) {
    case FoodSource.CUSTOM:
      return 'source_custom';
    case FoodSource.USDA:
      return 'source_usda';
    case FoodSource.OPEN_FOOD_FACTS:
      return 'source_off';
    case FoodSource.CACHE:
      return 'source_cache';
    case FoodSource.AI_ESTIMATE:
      return 'source_ai';
    default:
      return 'source_manual';
  }
}

export const MealType = {
  BREAKFAST: 'BREAKFAST',
  LUNCH: 'LUNCH',
  DINNER: 'DINNER',
  SNACK: 'SNACK',
} as const;

export type MealTypeValue = (typeof MealType)[keyof typeof MealType];

export const ALL_MEAL_TYPES: readonly MealTypeValue[] = [
  MealType.BREAKFAST,
  MealType.LUNCH,
  MealType.DINNER,
  MealType.SNACK,
];

export function normalizeMealType(raw?: string | null): MealTypeValue {
  switch (raw?.trim().toUpperCase()) {
    case MealType.BREAKFAST:
      return MealType.BREAKFAST;
    case MealType.LUNCH:
      return MealType.LUNCH;
    case MealType.DINNER:
      return MealType.DINNER;
    case MealType.SNACK:
      return MealType.SNACK;
    default:
      return MealType.SNACK;
  }
}

export function mealTypeLabelKey(mealType: string): StringKey {
  switch (normalizeMealType(mealType)) {
    case MealType.BREAKFAST:
      return 'meal_breakfast';
    case MealType.LUNCH:
      return 'meal_lunch';
    case MealType.DINNER:
      return 'meal_dinner';
    default:
      return 'meal_snack';
  }
}

export function defaultMealTypeForNow(date: Date = new Date()): MealTypeValue {
  const hour = date.getHours();
  if (hour >= 5 && hour <= 10) return MealType.BREAKFAST;
  if (hour >= 11 && hour <= 15) return MealType.LUNCH;
  if (hour >= 16 && hour <= 21) return MealType.DINNER;
  return MealType.SNACK;
}

export interface DiaryEntry {
  id?: number;
  dateKey: string;
  foodName: string;
  grams: number;
  kcalPer100g: number;
  proteinPer100g: number;
  fatPer100g: number;
  carbsPer100g: number;
  sourceType: string;
  isApprox: boolean;
  createdAt: number;
  mealType: MealTypeValue;
  dbProductName: string;
  barcode: string;
}

export interface CustomFood {
  id?: number;
  name: string;
  kcalPer100g: number;
  proteinPer100g: number;
  fatPer100g: number;
  carbsPer100g: number;
  createdAt: number;
  isFavorite: boolean;
  lastGrams: number;
  lastUsedAt: number;
  barcode: string;
}

export interface CachedFood {
  id?: number;
  cacheKey: string;
  name: string;
  brand: string;
  kcalPer100g: number;
  proteinPer100g: number;
  fatPer100g: number;
  carbsPer100g: number;
  sourceType: string;
  cachedAt: number;
  lastUsedAt: number;
  isFavorite: boolean;
  lastGrams: number;
  barcode: string;
}

export interface FoodHistory {
  historyKey: string;
  foodName: string;
  dbProductName: string;
  barcode: string;
  kcalPer100g: number;
  proteinPer100g: number;
  fatPer100g: number;
  carbsPer100g: number;
  sourceType: string;
  lastGrams: number;
  isFavorite: boolean;
  lastUsedAt: number;
}

export interface DishIngredient {
  name: string;
  grams: number;
  kcalPer100g: number;
  proteinPer100g: number;
  fatPer100g: number;
  carbsPer100g: number;
  sourceType: string;
  cacheKey?: string;
  barcode?: string;
}

export interface CustomDish {
  id?: number;
  name: string;
  ingredients: DishIngredient[];
  cookedWeightGrams: number;
  createdAt: number;
  updatedAt: number;
}

export interface BodyWeightEntry {
  dateKey: string;
  weightKg: number;
  updatedAt: number;
}

export interface AppSettingRecord {
  key: string;
  value: unknown;
}

export interface FoodCandidate {
  cacheKey: string;
  name: string;
  brand: string;
  kcalPer100g: number;
  proteinPer100g: number;
  fatPer100g: number;
  carbsPer100g: number;
  sourceType: string;
  fromCache: boolean;
  barcode: string;
  lastGrams: number;
}

export interface FoodSearchResult {
  items: FoodCandidate[];
  offlineFallback: boolean;
  warningMessage: string | null;
}

export interface MacroTotals {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
}

export const ZERO_MACROS: MacroTotals = {
  kcal: 0,
  protein: 0,
  fat: 0,
  carbs: 0,
};

export interface BarcodeLookupProduct {
  barcode: string;
  name: string;
  brand: string;
  kcalPer100g: number | null;
  proteinPer100g: number | null;
  fatPer100g: number | null;
  carbsPer100g: number | null;
  lastGrams: number;
  sourceType: string;
  fromCache: boolean;
}

export function isBarcodeNutritionComplete(product: BarcodeLookupProduct): boolean {
  return (
    product.name.trim().length > 0 &&
    product.kcalPer100g !== null &&
    product.proteinPer100g !== null &&
    product.fatPer100g !== null &&
    product.carbsPer100g !== null
  );
}

export type BarcodeLookupResult =
  | { kind: 'found'; product: BarcodeLookupProduct }
  | { kind: 'not_found'; barcode: string }
  | { kind: 'network_error'; barcode: string; message: string }
  | { kind: 'timeout'; barcode: string };

export function historyKeyFor(params: {
  foodName: string;
  sourceType: string;
  cacheKey?: string;
  barcode?: string;
}): string {
  const cleanBarcode = (params.barcode ?? '').trim();
  if (cleanBarcode.length > 0) return `barcode:${cleanBarcode}`;
  const cleanCache = (params.cacheKey ?? '').trim();
  if (cleanCache.length > 0) return cleanCache;
  const normalizedName = params.foodName.trim().toLowerCase().replace(/\s+/g, ' ');
  return `${params.sourceType.toLowerCase()}:${normalizedName}`;
}

export function cachedFoodToCandidate(cached: CachedFood): FoodCandidate {
  return {
    cacheKey: cached.cacheKey,
    name: cached.name,
    brand: cached.brand,
    kcalPer100g: cached.kcalPer100g,
    proteinPer100g: cached.proteinPer100g,
    fatPer100g: cached.fatPer100g,
    carbsPer100g: cached.carbsPer100g,
    sourceType: cached.sourceType,
    fromCache: true,
    barcode: cached.barcode,
    lastGrams: cached.lastGrams,
  };
}
