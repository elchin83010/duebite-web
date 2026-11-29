import {
  FoodSource,
  normalizeMealType,
  type CachedFood,
  type CustomFood,
  type DiaryEntry,
  type FoodHistory,
} from '../domain/types';
import { normalizeLanguage } from '../i18n/locale';
import type { SupportedLanguage } from '../i18n/strings';
import type { AppDatabase } from './database';
import { MAX_CACHE_ITEMS } from './foodRepository';

export const BACKUP_FORMAT = 'duebite-backup';
export const BACKUP_VERSION = 2;

export interface DueBiteBackup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  settings: {
    dailyKcalGoal: number;
    dailyProteinGoalG: number | null;
    language: SupportedLanguage;
  };
  diaryEntries: Omit<DiaryEntry, 'id'>[];
  customFoods: Omit<CustomFood, 'id'>[];
  cachedFoods: Omit<CachedFood, 'id'>[];
  foodHistory: FoodHistory[];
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

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

export async function createBackup(
  db: AppDatabase,
  settings: {
    dailyKcalGoal: number;
    dailyProteinGoalG?: number | null;
    language: SupportedLanguage;
  },
): Promise<DueBiteBackup> {
  const [diaryEntries, customFoods, cachedFoods, foodHistory, storedProteinGoal] = await Promise.all([
    db.getAllDiaryEntries(),
    db.getAllCustomFoods(),
    db.getAllCachedFoods(),
    db.getAllFoodHistory(),
    db.getDailyProteinGoal(),
  ]);

  const resolvedProteinGoal =
    settings.dailyProteinGoalG !== undefined ? settings.dailyProteinGoalG : storedProteinGoal;
  const safeProteinGoal =
    resolvedProteinGoal !== null && Number.isFinite(resolvedProteinGoal) && resolvedProteinGoal > 0
      ? resolvedProteinGoal
      : null;

  // Note: API keys are intentionally excluded from backups for security.
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: {
      dailyKcalGoal: Math.max(0, Math.round(settings.dailyKcalGoal)),
      dailyProteinGoalG: safeProteinGoal,
      language: settings.language,
    },
    diaryEntries: diaryEntries.map(({ id: _id, ...rest }) => rest),
    customFoods: customFoods.map(({ id: _id, ...rest }) => rest),
    cachedFoods: cachedFoods.map(({ id: _id, ...rest }) => rest),
    foodHistory,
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

  const diaryEntries: Omit<DiaryEntry, 'id'>[] = [];
  for (const item of obj.diaryEntries) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const dateKey = asString(r.dateKey).trim();
    const foodName = asString(r.foodName).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !foodName) continue;
    diaryEntries.push({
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
    });
  }

  const customFoods: Omit<CustomFood, 'id'>[] = [];
  for (const item of obj.customFoods) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const name = asString(r.name).trim();
    if (!name) continue;
    customFoods.push({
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
    });
  }

  const cachedFoods: Omit<CachedFood, 'id'>[] = [];
  for (const item of obj.cachedFoods) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const cacheKey = asString(r.cacheKey).trim();
    const name = asString(r.name).trim();
    if (!cacheKey || !name) continue;
    cachedFoods.push({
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
    });
  }

  const foodHistory: FoodHistory[] = [];
  for (const item of obj.foodHistory) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const historyKey = asString(r.historyKey).trim();
    const foodName = asString(r.foodName).trim();
    if (!historyKey || !foodName) continue;
    foodHistory.push({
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
    });
  }

  return {
    format: BACKUP_FORMAT,
    version: asFiniteNumber(obj.version, BACKUP_VERSION),
    exportedAt: asString(obj.exportedAt, new Date().toISOString()),
    settings: { dailyKcalGoal: goal, dailyProteinGoalG, language: lang },
    diaryEntries,
    customFoods,
    cachedFoods,
    foodHistory,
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
    await db.insertDiaryEntries(backup.diaryEntries);
    for (const food of backup.customFoods) {
      await db.insertCustomFood(food);
    }
    await db.upsertCachedFoods(backup.cachedFoods);
    await db.trimCachedFoods(MAX_CACHE_ITEMS);
    for (const hist of backup.foodHistory) {
      await db.upsertFoodHistory(hist);
    }
    return;
  }

  if (backup.settings.dailyProteinGoalG !== null) {
    await db.setDailyProteinGoal(backup.settings.dailyProteinGoalG);
  }

  // Merge mode: deduplicate diary entries and custom foods, upsert cache and history.
  const [existingDiary, existingCustom] = await Promise.all([
    db.getAllDiaryEntries(),
    db.getAllCustomFoods(),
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
}
