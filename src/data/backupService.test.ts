import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppDatabase } from './database';
import { createBackup, importBackup, parseBackupJson } from './backupService';
import { FoodSource, MealType, ActivityType } from '../domain/types';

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
      portionName: 'piece',
      portionGrams: 180,
      portionCount: 1,
    });
    await db.insertActivity({
      dateKey: '2026-11-30',
      activityType: ActivityType.RUNNING,
      durationMinutes: 30,
      kcalBurned: 340,
      isApprox: true,
      createdAt: 1005,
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
      portionName: 'bowl',
      portionGrams: 250,
    });

    const backup = await createBackup(db, {
      dailyKcalGoal: 2200,
      dailyProteinGoalG: 140,
      addActivityToGoal: true,
      language: 'ru',
    });
    const raw = JSON.stringify(backup);
    expect(raw).not.toContain('geminiApiKey');
    expect(raw).not.toContain('usdaApiKey');

    const parsed = parseBackupJson(raw);
    expect(parsed.diaryEntries).toHaveLength(1);
    expect(parsed.diaryEntries[0].portionName).toBe('piece');
    expect(parsed.diaryEntries[0].portionGrams).toBe(180);
    expect(parsed.diaryEntries[0].portionCount).toBe(1);
    expect(parsed.customFoods).toHaveLength(1);
    expect(parsed.customFoods[0].portionGrams).toBe(250);
    expect(parsed.activityEntries).toHaveLength(1);
    expect(parsed.activityEntries[0].activityType).toBe(ActivityType.RUNNING);
    expect(parsed.settings).toEqual({
      dailyKcalGoal: 2200,
      dailyProteinGoalG: 140,
      addActivityToGoal: true,
      language: 'ru',
    });

    // Merge importing same backup should deduplicate diary, custom food, and activities
    await importBackup(db, parsed, 'merge');
    expect(await db.getAllDiaryEntries()).toHaveLength(1);
    expect(await db.getAllCustomFoods()).toHaveLength(1);
    expect(await db.getAllActivities()).toHaveLength(1);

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
    expect(afterReplace[0].portionName).toBe('piece');
    expect(await db.getDailyProteinGoal()).toBe(140);
    expect(await db.getAddActivityToGoal()).toBe(true);
    expect(await db.getAllActivities()).toHaveLength(1);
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
