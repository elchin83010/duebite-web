import {
  FoodSource,
  normalizeActivityType,
  normalizeMealType,
  type ActivityEntry,
  type BodyWeightEntry,
  type CachedFood,
  type CustomDish,
  type CustomFood,
  type DiaryEntry,
  type DishIngredient,
  type FoodHistory,
} from '../domain/types';
import { normalizeLanguage } from '../i18n/locale';
import type { SupportedLanguage } from '../i18n/strings';
import type { AppDatabase } from './database';
import { MAX_CACHE_ITEMS } from './foodRepository';

export const BACKUP_FORMAT = 'duebite-backup';
export const BACKUP_VERSION = 3;

export interface DueBiteBackup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  settings: {
    dailyKcalGoal: number;
    dailyProteinGoalG: number | null;
    language: SupportedLanguage;
    addActivityToGoal?: boolean;
  };
  diaryEntries: Omit<DiaryEntry, 'id'>[];
  customFoods: Omit<CustomFood, 'id'>[];
  customDishes: Omit<CustomDish, 'id'>[];
  cachedFoods: Omit<CachedFood, 'id'>[];
  foodHistory: FoodHistory[];
  bodyWeights: BodyWeightEntry[];
  activityEntries: Omit<ActivityEntry, 'id'>[];
}

export type ImportMode = 'merge' | 'replace';

function asFiniteNumber(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function asPositiveNumber(v: unknown, fallback = 100): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function asOptionalPositiveNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

export async function createBackup(
  db: AppDatabase,
  settings: {
    dailyKcalGoal: number;
    dailyProteinGoalG?: number | null;
    language: SupportedLanguage;
    addActivityToGoal?: boolean;
  },
): Promise<DueBiteBackup> {
  const [
    diaryEntries,
    customFoods,
    customDishes,
    cachedFoods,
    foodHistory,
    bodyWeights,
    activityEntries,
    storedProteinGoal,
    storedAddActivity,
  ] = await Promise.all([
    db.getAllDiaryEntries(),
    db.getAllCustomFoods(),
    db.getAllCustomDishes(),
    db.getAllCachedFoods(),
    db.getAllFoodHistory(),
    db.getAllBodyWeights(),
    db.getAllActivities(),
    db.getDailyProteinGoal(),
    db.getAddActivityToGoal(),
  ]);

  const resolvedProteinGoal =
    settings.dailyProteinGoalG !== undefined ? settings.dailyProteinGoalG : storedProteinGoal;
  const safeProteinGoal =
    resolvedProteinGoal !== null && Number.isFinite(resolvedProteinGoal) && resolvedProteinGoal > 0
      ? resolvedProteinGoal
      : null;

  const resolvedAddActivity =
    settings.addActivityToGoal !== undefined ? settings.addActivityToGoal : storedAddActivity;

  // Note: API keys are intentionally excluded from backups for security.
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: {
      dailyKcalGoal: Math.max(0, Math.round(settings.dailyKcalGoal)),
      dailyProteinGoalG: safeProteinGoal,
      language: settings.language,
      addActivityToGoal: Boolean(resolvedAddActivity),
    },
    diaryEntries: diaryEntries.map(({ id: _id, ...rest }) => rest),
    customFoods: customFoods.map(({ id: _id, ...rest }) => rest),
    customDishes: customDishes.map(({ id: _id, ...rest }) => rest),
    cachedFoods: cachedFoods.map(({ id: _id, ...rest }) => rest),
    foodHistory,
    bodyWeights,
    activityEntries: activityEntries.map(({ id: _id, ...rest }) => rest),
  };
}

export function parseBackupJson(rawText: string): DueBiteBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid JSON');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup object');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.format !== BACKUP_FORMAT) {
    throw new Error('Unsupported backup format');
  }
  if (
    !Array.isArray(obj.diaryEntries) ||
    !Array.isArray(obj.customFoods) ||
    !Array.isArray(obj.cachedFoods) ||
    !Array.isArray(obj.foodHistory)
  ) {
    throw new Error('Missing backup collections');
  }

  const rawSettings =
    obj.settings && typeof obj.settings === 'object'
      ? (obj.settings as Record<string, unknown>)
      : {};
  const lang = normalizeLanguage(asString(rawSettings.language)) ?? 'en';
  const goal = Math.round(asFiniteNumber(rawSettings.dailyKcalGoal, 2000));
  const rawProtein = rawSettings.dailyProteinGoalG;
  const proteinGoalNum =
    rawProtein === null || rawProtein === undefined || rawProtein === ''
      ? null
      : Number(rawProtein);
  const dailyProteinGoalG =
    proteinGoalNum !== null && Number.isFinite(proteinGoalNum) && proteinGoalNum > 0
      ? proteinGoalNum
      : null;
  const addActivityToGoal =
    typeof rawSettings.addActivityToGoal === 'boolean'
      ? rawSettings.addActivityToGoal
      : undefined;

  const diaryEntries: Omit<DiaryEntry, 'id'>[] = [];
  for (const item of obj.diaryEntries) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const dateKey = asString(r.dateKey).trim();
    const foodName = asString(r.foodName).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !foodName) continue;
    const entry: Omit<DiaryEntry, 'id'> = {
      dateKey,
      foodName,
      grams: asPositiveNumber(r.grams, 100),
      kcalPer100g: asFiniteNumber(r.kcalPer100g, 0),
      proteinPer100g: asFiniteNumber(r.proteinPer100g, 0),
      fatPer100g: asFiniteNumber(r.fatPer100g, 0),
      carbsPer100g: asFiniteNumber(r.carbsPer100g, 0),
      sourceType: asString(r.sourceType, FoodSource.MANUAL) || FoodSource.MANUAL,
      isApprox: Boolean(r.isApprox),
      createdAt: asFiniteNumber(r.createdAt, Date.now()),
      mealType: normalizeMealType(asString(r.mealType)),
      dbProductName: asString(r.dbProductName),
      barcode: asString(r.barcode),
    };
    const pName = asString(r.portionName);
    const pGrams = asOptionalPositiveNumber(r.portionGrams);
    const pCount = asOptionalPositiveNumber(r.portionCount);
    if (pName) entry.portionName = pName;
    if (pGrams !== null) entry.portionGrams = pGrams;
    if (pCount !== null) entry.portionCount = pCount;
    diaryEntries.push(entry);
  }

  const customFoods: Omit<CustomFood, 'id'>[] = [];
  for (const item of obj.customFoods) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const name = asString(r.name).trim();
    if (!name) continue;
    const food: Omit<CustomFood, 'id'> = {
      name,
      kcalPer100g: asFiniteNumber(r.kcalPer100g, 0),
      proteinPer100g: asFiniteNumber(r.proteinPer100g, 0),
      fatPer100g: asFiniteNumber(r.fatPer100g, 0),
      carbsPer100g: asFiniteNumber(r.carbsPer100g, 0),
      createdAt: asFiniteNumber(r.createdAt, Date.now()),
      isFavorite: Boolean(r.isFavorite),
      lastGrams: asPositiveNumber(r.lastGrams, 100),
      lastUsedAt: asFiniteNumber(r.lastUsedAt, 0),
      barcode: asString(r.barcode),
    };
    const pName = asString(r.portionName);
    const pGrams = asOptionalPositiveNumber(r.portionGrams);
    if (pName) food.portionName = pName;
    if (pGrams !== null) food.portionGrams = pGrams;
    customFoods.push(food);
  }

  const cachedFoods: Omit<CachedFood, 'id'>[] = [];
  for (const item of obj.cachedFoods) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const cacheKey = asString(r.cacheKey).trim();
    const name = asString(r.name).trim();
    if (!cacheKey || !name) continue;
    const cached: Omit<CachedFood, 'id'> = {
      cacheKey,
      name,
      brand: asString(r.brand),
      kcalPer100g: asFiniteNumber(r.kcalPer100g, 0),
      proteinPer100g: asFiniteNumber(r.proteinPer100g, 0),
      fatPer100g: asFiniteNumber(r.fatPer100g, 0),
      carbsPer100g: asFiniteNumber(r.carbsPer100g, 0),
      sourceType: asString(r.sourceType, FoodSource.CACHE) || FoodSource.CACHE,
      cachedAt: asFiniteNumber(r.cachedAt, Date.now()),
      lastUsedAt: asFiniteNumber(r.lastUsedAt, Date.now()),
      isFavorite: Boolean(r.isFavorite),
      lastGrams: asPositiveNumber(r.lastGrams, 100),
      barcode: asString(r.barcode),
    };
    const pName = asString(r.portionName);
    const pGrams = asOptionalPositiveNumber(r.portionGrams);
    if (pName) cached.portionName = pName;
    if (pGrams !== null) cached.portionGrams = pGrams;
    cachedFoods.push(cached);
  }

  const foodHistory: FoodHistory[] = [];
  for (const item of obj.foodHistory) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const historyKey = asString(r.historyKey).trim();
    const foodName = asString(r.foodName).trim();
    if (!historyKey || !foodName) continue;
    const hist: FoodHistory = {
      historyKey,
      foodName,
      dbProductName: asString(r.dbProductName),
      barcode: asString(r.barcode),
      kcalPer100g: asFiniteNumber(r.kcalPer100g, 0),
      proteinPer100g: asFiniteNumber(r.proteinPer100g, 0),
      fatPer100g: asFiniteNumber(r.fatPer100g, 0),
      carbsPer100g: asFiniteNumber(r.carbsPer100g, 0),
      sourceType: asString(r.sourceType, FoodSource.MANUAL) || FoodSource.MANUAL,
      lastGrams: asPositiveNumber(r.lastGrams, 100),
      isFavorite: Boolean(r.isFavorite),
      lastUsedAt: asFiniteNumber(r.lastUsedAt, Date.now()),
    };
    const pName = asString(r.portionName);
    const pGrams = asOptionalPositiveNumber(r.portionGrams);
    if (pName) hist.portionName = pName;
    if (pGrams !== null) hist.portionGrams = pGrams;
    foodHistory.push(hist);
  }

  const customDishes: Omit<CustomDish, 'id'>[] = [];
  if (Array.isArray(obj.customDishes)) {
    for (const item of obj.customDishes) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const name = asString(r.name).trim();
      const rawIngredients = Array.isArray(r.ingredients) ? r.ingredients : [];
      const ingredients: DishIngredient[] = [];
      for (const ingItem of rawIngredients) {
        if (!ingItem || typeof ingItem !== 'object') continue;
        const ir = ingItem as Record<string, unknown>;
        const ingName = asString(ir.name).trim();
        if (!ingName) continue;
        ingredients.push({
          name: ingName,
          grams: asPositiveNumber(ir.grams, 100),
          kcalPer100g: asFiniteNumber(ir.kcalPer100g, 0),
          proteinPer100g: asFiniteNumber(ir.proteinPer100g, 0),
          fatPer100g: asFiniteNumber(ir.fatPer100g, 0),
          carbsPer100g: asFiniteNumber(ir.carbsPer100g, 0),
          sourceType: asString(ir.sourceType, FoodSource.MANUAL) || FoodSource.MANUAL,
          cacheKey: asString(ir.cacheKey) || undefined,
          barcode: asString(ir.barcode) || undefined,
        });
      }
      if (!name || ingredients.length === 0) continue;
      customDishes.push({
        name,
        ingredients,
        cookedWeightGrams: asPositiveNumber(r.cookedWeightGrams, 100),
        createdAt: asFiniteNumber(r.createdAt, Date.now()),
        updatedAt: asFiniteNumber(r.updatedAt, Date.now()),
      });
    }
  }

  const bodyWeights: BodyWeightEntry[] = [];
  if (Array.isArray(obj.bodyWeights)) {
    for (const item of obj.bodyWeights) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const dateKey = asString(r.dateKey).trim();
      const weightKg = Number(r.weightKg);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !Number.isFinite(weightKg) || weightKg <= 0) {
        continue;
      }
      bodyWeights.push({
        dateKey,
        weightKg,
        updatedAt: asFiniteNumber(r.updatedAt, Date.now()),
      });
    }
  }

  const activityEntries: Omit<ActivityEntry, 'id'>[] = [];
  if (Array.isArray(obj.activityEntries)) {
    for (const item of obj.activityEntries) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const dateKey = asString(r.dateKey).trim();
      const duration = Math.round(Number(r.durationMinutes));
      const kcal = Number(r.kcalBurned);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) ||
        !Number.isFinite(duration) ||
        duration < 1 ||
        duration > 1440 ||
        !Number.isFinite(kcal) ||
        kcal <= 0
      ) {
        continue;
      }
      activityEntries.push({
        dateKey,
        activityType: normalizeActivityType(asString(r.activityType)),
        durationMinutes: duration,
        kcalBurned: kcal,
        isApprox:
          typeof r.isApprox === 'boolean'
            ? r.isApprox
            : typeof r.isManualKcal === 'boolean'
              ? !r.isManualKcal
              : true,
        createdAt: asFiniteNumber(r.createdAt, Date.now()),
      });
    }
  }

  return {
    format: BACKUP_FORMAT,
    version: asFiniteNumber(obj.version, BACKUP_VERSION),
    exportedAt: asString(obj.exportedAt, new Date().toISOString()),
    settings: {
      dailyKcalGoal: goal,
      dailyProteinGoalG,
      language: lang,
      ...(addActivityToGoal !== undefined ? { addActivityToGoal } : {}),
    },
    diaryEntries,
    customFoods,
    customDishes,
    cachedFoods,
    foodHistory,
    bodyWeights,
    activityEntries,
  };
}

export async function importBackup(
  db: AppDatabase,
  backup: DueBiteBackup,
  mode: ImportMode,
): Promise<void> {
  if (mode === 'replace') {
    await db.clearAllStores();
    await db.setDailyProteinGoal(backup.settings.dailyProteinGoalG);
    if (backup.settings.addActivityToGoal !== undefined) {
      await db.setAddActivityToGoal(backup.settings.addActivityToGoal);
    }
    await db.insertDiaryEntries(backup.diaryEntries);
    for (const food of backup.customFoods) {
      await db.insertCustomFood(food);
    }
    for (const dish of backup.customDishes) {
      await db.insertCustomDish(dish);
    }
    await db.upsertCachedFoods(backup.cachedFoods);
    await db.trimCachedFoods(MAX_CACHE_ITEMS);
    for (const hist of backup.foodHistory) {
      await db.upsertFoodHistory(hist);
    }
    for (const bw of backup.bodyWeights) {
      await db.upsertBodyWeight(bw);
    }
    for (const act of backup.activityEntries) {
      await db.insertActivity(act);
    }
    return;
  }

  if (backup.settings.dailyProteinGoalG !== null) {
    await db.setDailyProteinGoal(backup.settings.dailyProteinGoalG);
  }
  if (backup.settings.addActivityToGoal !== undefined) {
    await db.setAddActivityToGoal(backup.settings.addActivityToGoal);
  }

  // Merge mode: deduplicate diary entries, custom foods, dishes, and activities; upsert cache & history.
  const [existingDiary, existingCustom, existingDishes, existingActivities] = await Promise.all([
    db.getAllDiaryEntries(),
    db.getAllCustomFoods(),
    db.getAllCustomDishes(),
    db.getAllActivities(),
  ]);

  const diaryKeys = new Set(
    existingDiary.map(
      (e) => `${e.dateKey}|${e.createdAt}|${e.foodName.toLowerCase()}|${e.grams}`,
    ),
  );
  const newDiary = backup.diaryEntries.filter((e) => {
    const k = `${e.dateKey}|${e.createdAt}|${e.foodName.toLowerCase()}|${e.grams}`;
    if (diaryKeys.has(k)) return false;
    diaryKeys.add(k);
    return true;
  });
  if (newDiary.length > 0) {
    await db.insertDiaryEntries(newDiary);
  }

  const customKeys = new Set(
    existingCustom.map((f) => `${f.name.toLowerCase()}|${f.kcalPer100g}|${f.barcode}`),
  );
  for (const food of backup.customFoods) {
    const k = `${food.name.toLowerCase()}|${food.kcalPer100g}|${food.barcode}`;
    if (!customKeys.has(k)) {
      customKeys.add(k);
      await db.insertCustomFood(food);
    }
  }

  const dishKeys = new Set(
    existingDishes.map(
      (d) => `${d.name.toLowerCase()}|${d.cookedWeightGrams}|${d.ingredients.length}`,
    ),
  );
  for (const dish of backup.customDishes) {
    const k = `${dish.name.toLowerCase()}|${dish.cookedWeightGrams}|${dish.ingredients.length}`;
    if (!dishKeys.has(k)) {
      dishKeys.add(k);
      await db.insertCustomDish(dish);
    }
  }

  if (backup.cachedFoods.length > 0) {
    await db.upsertCachedFoods(backup.cachedFoods);
    await db.trimCachedFoods(MAX_CACHE_ITEMS);
  }

  for (const hist of backup.foodHistory) {
    const existing = await db.getFoodHistoryByKey(hist.historyKey);
    if (!existing) {
      await db.upsertFoodHistory(hist);
    } else {
      await db.upsertFoodHistory({
        ...(hist.lastUsedAt >= existing.lastUsedAt ? hist : existing),
        isFavorite: existing.isFavorite || hist.isFavorite,
      });
    }
  }

  const existingWeights = new Map(
    (await db.getAllBodyWeights()).map((w) => [w.dateKey, w]),
  );
  for (const bw of backup.bodyWeights) {
    const existing = existingWeights.get(bw.dateKey);
    if (!existing || bw.updatedAt >= existing.updatedAt) {
      await db.upsertBodyWeight(bw);
    }
  }

  const activityKeys = new Set(
    existingActivities.map(
      (a) =>
        `${a.dateKey}|${a.activityType}|${a.durationMinutes}|${Math.round(a.kcalBurned)}|${a.createdAt}`,
    ),
  );
  for (const act of backup.activityEntries) {
    const k = `${act.dateKey}|${act.activityType}|${act.durationMinutes}|${Math.round(act.kcalBurned)}|${act.createdAt}`;
    if (!activityKeys.has(k)) {
      activityKeys.add(k);
      await db.insertActivity(act);
    }
  }
}
