import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppDatabase } from './database';
import { createBackup, importBackup, parseBackupJson } from './backupService';
import { FoodSource, MealType } from '../domain/types';

let seq = 0;

describe('backupService (export & import)', () => {
  let db: AppDatabase;

  beforeEach(() => {
    seq += 1;
    db = new AppDatabase(`duebite_backup_test_${Date.now()}_${seq}`);
  });

  afterEach(async () => {
    await db.close();
  });

  it('exports all user data without API keys and roundtrips via replace and merge', async () => {
    await db.insertDiaryEntry({
      dateKey: '2026-11-30',
      foodName: 'Apple',
      grams: 180,
      kcalPer100g: 52,
      proteinPer100g: 0.3,
      fatPer100g: 0.2,
      carbsPer100g: 14,
      sourceType: FoodSource.USDA,
      isApprox: false,
      createdAt: 1000,
      mealType: MealType.SNACK,
      dbProductName: 'Apple',
      barcode: '',
    });
    await db.insertCustomFood({
      name: 'My Porridge',
      kcalPer100g: 95,
      proteinPer100g: 3.5,
      fatPer100g: 2.0,
      carbsPer100g: 15.0,
      createdAt: 1001,
      isFavorite: true,
      lastGrams: 250,
      lastUsedAt: 1001,
      barcode: '',
    });

    const backup = await createBackup(db, {
      dailyKcalGoal: 2200,
      dailyProteinGoalG: 140,
      language: 'ru',
    });
    const raw = JSON.stringify(backup);
    expect(raw).not.toContain('geminiApiKey');
    expect(raw).not.toContain('usdaApiKey');

    const parsed = parseBackupJson(raw);
    expect(parsed.diaryEntries).toHaveLength(1);
    expect(parsed.customFoods).toHaveLength(1);
    expect(parsed.settings).toEqual({
      dailyKcalGoal: 2200,
      dailyProteinGoalG: 140,
      language: 'ru',
    });

    // Merge importing same backup should deduplicate diary and custom food
    await importBackup(db, parsed, 'merge');
    expect(await db.getAllDiaryEntries()).toHaveLength(1);
    expect(await db.getAllCustomFoods()).toHaveLength(1);

    // Replace clears previous extra entry
    await db.insertDiaryEntry({
      dateKey: '2026-11-30',
      foodName: 'Temporary item',
      grams: 50,
      kcalPer100g: 100,
      proteinPer100g: 1,
      fatPer100g: 1,
      carbsPer100g: 1,
      sourceType: FoodSource.MANUAL,
      isApprox: false,
      createdAt: 2000,
      mealType: MealType.DINNER,
      dbProductName: '',
      barcode: '',
    });
    expect(await db.getAllDiaryEntries()).toHaveLength(2);

    await importBackup(db, parsed, 'replace');
    const afterReplace = await db.getAllDiaryEntries();
    expect(afterReplace).toHaveLength(1);
    expect(afterReplace[0].foodName).toBe('Apple');
    expect(await db.getDailyProteinGoal()).toBe(140);
  });

  it('imports legacy v1 backups without dailyProteinGoalG cleanly', () => {
    const legacy = JSON.stringify({
      format: 'duebite-backup',
      version: 1,
      exportedAt: '2026-11-30T00:00:00.000Z',
      settings: { dailyKcalGoal: 1900, language: 'en' },
      diaryEntries: [],
      customFoods: [],
      cachedFoods: [],
      foodHistory: [],
    });
    const parsed = parseBackupJson(legacy);
    expect(parsed.settings.dailyProteinGoalG).toBeNull();
    expect(parsed.settings.dailyKcalGoal).toBe(1900);
  });

  it('rejects malformed or foreign JSON backups', () => {
    expect(() => parseBackupJson('not json')).toThrow();
    expect(() => parseBackupJson(JSON.stringify({ format: 'other' }))).toThrow();
  });
});
