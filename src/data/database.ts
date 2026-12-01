import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  ActivityEntry,
  AppSettingRecord,
  BodyWeightEntry,
  CachedFood,
  CustomDish,
  CustomFood,
  DiaryEntry,
  FoodHistory,
} from '../domain/types';

export interface DueBiteDBSchema extends DBSchema {
  diary_entries: {
    key: number;
    value: DiaryEntry;
    indexes: {
      by_dateKey: string;
    };
  };
  custom_foods: {
    key: number;
    value: CustomFood;
    indexes: {
      by_barcode: string;
    };
  };
  cached_foods: {
    key: number;
    value: CachedFood;
    indexes: {
      by_cacheKey: string;
      by_lastUsedAt: number;
      by_barcode: string;
    };
  };
  food_history: {
    key: string;
    value: FoodHistory;
    indexes: {
      by_lastUsedAt: number;
      by_isFavorite: number;
      by_barcode: string;
    };
  };
  app_settings: {
    key: string;
    value: AppSettingRecord;
  };
  custom_dishes: {
    key: number;
    value: CustomDish;
  };
  body_weights: {
    key: string;
    value: BodyWeightEntry;
  };
  activity_entries: {
    key: number;
    value: ActivityEntry;
    indexes: {
      by_dateKey: string;
    };
  };
}

export const DB_NAME = 'duebite_database';
export const DB_VERSION = 3;

export class AppDatabase {
  private dbPromise: Promise<IDBPDatabase<DueBiteDBSchema>>;
  private readonly dbName: string;

  constructor(dbName: string = DB_NAME) {
    this.dbName = dbName;
    this.dbPromise = this.open();
  }

  private open(): Promise<IDBPDatabase<DueBiteDBSchema>> {
    return openDB<DueBiteDBSchema>(this.dbName, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('diary_entries')) {
          const diaryStore = db.createObjectStore('diary_entries', {
            keyPath: 'id',
            autoIncrement: true,
          });
          diaryStore.createIndex('by_dateKey', 'dateKey');
        }
        if (!db.objectStoreNames.contains('custom_foods')) {
          const customStore = db.createObjectStore('custom_foods', {
            keyPath: 'id',
            autoIncrement: true,
          });
          customStore.createIndex('by_barcode', 'barcode');
        }
        if (!db.objectStoreNames.contains('cached_foods')) {
          const cachedStore = db.createObjectStore('cached_foods', {
            keyPath: 'id',
            autoIncrement: true,
          });
          cachedStore.createIndex('by_cacheKey', 'cacheKey', { unique: true });
          cachedStore.createIndex('by_lastUsedAt', 'lastUsedAt');
          cachedStore.createIndex('by_barcode', 'barcode');
        }
        if (!db.objectStoreNames.contains('food_history')) {
          const historyStore = db.createObjectStore('food_history', {
            keyPath: 'historyKey',
          });
          historyStore.createIndex('by_lastUsedAt', 'lastUsedAt');
          historyStore.createIndex('by_isFavorite', 'isFavorite');
          historyStore.createIndex('by_barcode', 'barcode');
        }
        if (!db.objectStoreNames.contains('app_settings')) {
          db.createObjectStore('app_settings', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('custom_dishes')) {
          db.createObjectStore('custom_dishes', {
            keyPath: 'id',
            autoIncrement: true,
          });
        }
        if (!db.objectStoreNames.contains('body_weights')) {
          db.createObjectStore('body_weights', { keyPath: 'dateKey' });
        }
        if (!db.objectStoreNames.contains('activity_entries')) {
          const activityStore = db.createObjectStore('activity_entries', {
            keyPath: 'id',
            autoIncrement: true,
          });
          activityStore.createIndex('by_dateKey', 'dateKey');
        }
      },
    });
  }

  async close(): Promise<void> {
    const db = await this.dbPromise;
    db.close();
  }

  // --- DiaryEntry DAO ---
  async getDiaryEntriesForDate(dateKey: string): Promise<DiaryEntry[]> {
    const db = await this.dbPromise;
    const rows = await db.getAllFromIndex('diary_entries', 'by_dateKey', dateKey);
    return rows.sort((a, b) => a.createdAt - b.createdAt || (a.id ?? 0) - (b.id ?? 0));
  }

  async getAllDiaryEntries(): Promise<DiaryEntry[]> {
    const db = await this.dbPromise;
    const rows = await db.getAll('diary_entries');
    return rows.sort((a, b) => a.createdAt - b.createdAt || (a.id ?? 0) - (b.id ?? 0));
  }

  async insertDiaryEntry(entry: DiaryEntry): Promise<number> {
    const db = await this.dbPromise;
    const copy = { ...entry };
    if (copy.id === undefined || copy.id === 0) {
      delete copy.id;
    }
    return db.put('diary_entries', copy);
  }

  async insertDiaryEntries(entries: DiaryEntry[]): Promise<number[]> {
    const db = await this.dbPromise;
    const tx = db.transaction('diary_entries', 'readwrite');
    const ids: number[] = [];
    for (const entry of entries) {
      const copy = { ...entry };
      if (copy.id === undefined || copy.id === 0) {
        delete copy.id;
      }
      const id = await tx.store.put(copy);
      ids.push(id);
    }
    await tx.done;
    return ids;
  }

  async updateDiaryEntry(entry: DiaryEntry): Promise<void> {
    const db = await this.dbPromise;
    await db.put('diary_entries', entry);
  }

  async deleteDiaryEntry(id: number): Promise<void> {
    const db = await this.dbPromise;
    await db.delete('diary_entries', id);
  }

  // --- CustomFood DAO ---
  async getAllCustomFoods(): Promise<CustomFood[]> {
    const db = await this.dbPromise;
    const rows = await db.getAll('custom_foods');
    return rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  async searchCustomFoodsByName(query: string): Promise<CustomFood[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const all = await this.getAllCustomFoods();
    return all.filter((f) => f.name.toLowerCase().includes(q));
  }

  async findCustomFoodByBarcode(barcode: string): Promise<CustomFood | undefined> {
    const clean = barcode.trim();
    if (!clean) return undefined;
    const db = await this.dbPromise;
    return db.getFromIndex('custom_foods', 'by_barcode', clean);
  }

  async insertCustomFood(food: CustomFood): Promise<number> {
    const db = await this.dbPromise;
    const copy = { ...food };
    if (copy.id === undefined || copy.id === 0) {
      delete copy.id;
    }
    return db.put('custom_foods', copy);
  }

  async updateCustomFood(food: CustomFood): Promise<void> {
    const db = await this.dbPromise;
    await db.put('custom_foods', food);
  }

  async deleteCustomFood(id: number): Promise<void> {
    const db = await this.dbPromise;
    await db.delete('custom_foods', id);
  }

  // --- CachedFood DAO ---
  async getAllCachedFoods(): Promise<CachedFood[]> {
    const db = await this.dbPromise;
    const rows = await db.getAll('cached_foods');
    return rows.sort((a, b) => b.lastUsedAt - a.lastUsedAt || b.cachedAt - a.cachedAt);
  }

  async getRecentCachedFoods(limit = 50): Promise<CachedFood[]> {
    const all = await this.getAllCachedFoods();
    return all.slice(0, limit);
  }

  async searchCachedFoodsByName(query: string, limit = 30): Promise<CachedFood[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const all = await this.getAllCachedFoods();
    return all
      .filter((f) => f.name.toLowerCase().includes(q) || f.brand.toLowerCase().includes(q))
      .slice(0, limit);
  }

  async getCachedFoodByKey(cacheKey: string): Promise<CachedFood | undefined> {
    const db = await this.dbPromise;
    return db.getFromIndex('cached_foods', 'by_cacheKey', cacheKey);
  }

  async findCachedFoodByBarcode(barcode: string): Promise<CachedFood | undefined> {
    const clean = barcode.trim();
    if (!clean) return undefined;
    const all = await this.getAllCachedFoods();
    return all.find(
      (f) =>
        f.barcode === clean ||
        f.cacheKey === `off:${clean}` ||
        f.cacheKey === `barcode:${clean}`,
    );
  }

  async upsertCachedFood(item: CachedFood): Promise<void> {
    const db = await this.dbPromise;
    const existing = await db.getFromIndex('cached_foods', 'by_cacheKey', item.cacheKey);
    const toSave: CachedFood = { ...item };
    if (existing?.id !== undefined) {
      toSave.id = existing.id;
    } else if (toSave.id === undefined || toSave.id === 0) {
      delete toSave.id;
    }
    await db.put('cached_foods', toSave);
  }

  async upsertCachedFoods(items: CachedFood[]): Promise<void> {
    const db = await this.dbPromise;
    const tx = db.transaction('cached_foods', 'readwrite');
    const keyIndex = tx.store.index('by_cacheKey');
    for (const item of items) {
      const existing = await keyIndex.get(item.cacheKey);
      const toSave: CachedFood = { ...item };
      if (existing?.id !== undefined) {
        toSave.id = existing.id;
      } else if (toSave.id === undefined || toSave.id === 0) {
        delete toSave.id;
      }
      await tx.store.put(toSave);
    }
    await tx.done;
  }

  async trimCachedFoods(maxItems = 100): Promise<void> {
    const db = await this.dbPromise;
    const all = await this.getAllCachedFoods();
    if (all.length <= maxItems) return;
    const keepIds = new Set(all.slice(0, maxItems).map((item) => item.id));
    const tx = db.transaction('cached_foods', 'readwrite');
    for (const item of all) {
      if (!item.isFavorite && item.id !== undefined && !keepIds.has(item.id)) {
        await tx.store.delete(item.id);
      }
    }
    await tx.done;
  }

  async clearCachedFoods(): Promise<void> {
    const db = await this.dbPromise;
    await db.clear('cached_foods');
  }

  // --- FoodHistory DAO ---
  async getAllFoodHistory(): Promise<FoodHistory[]> {
    const db = await this.dbPromise;
    const rows = await db.getAll('food_history');
    return rows.sort((a, b) => b.lastUsedAt - a.lastUsedAt);
  }

  async getRecentFoodHistory(limit = 40): Promise<FoodHistory[]> {
    const all = await this.getAllFoodHistory();
    return all.slice(0, limit);
  }

  async getFavoriteFoodHistory(): Promise<FoodHistory[]> {
    const all = await this.getAllFoodHistory();
    return all
      .filter((item) => item.isFavorite)
      .sort(
        (a, b) =>
          b.lastUsedAt - a.lastUsedAt ||
          a.foodName.localeCompare(b.foodName, undefined, { sensitivity: 'base' }),
      );
  }

  async getFoodHistoryByKey(historyKey: string): Promise<FoodHistory | undefined> {
    const db = await this.dbPromise;
    return db.get('food_history', historyKey);
  }

  async findFoodHistoryByBarcode(barcode: string): Promise<FoodHistory | undefined> {
    const clean = barcode.trim();
    if (!clean) return undefined;
    const all = await this.getAllFoodHistory();
    return all.find((h) => h.barcode === clean);
  }

  async findFoodHistoryByNameAndSource(
    name: string,
    sourceType: string,
  ): Promise<FoodHistory | undefined> {
    const target = name.trim().toLowerCase();
    const all = await this.getAllFoodHistory();
    return all.find(
      (h) => h.foodName.trim().toLowerCase() === target && h.sourceType === sourceType,
    );
  }

  async upsertFoodHistory(item: FoodHistory): Promise<void> {
    const db = await this.dbPromise;
    await db.put('food_history', item);
  }

  async setFoodHistoryFavorite(historyKey: string, isFavorite: boolean): Promise<void> {
    const db = await this.dbPromise;
    const existing = await db.get('food_history', historyKey);
    if (!existing) return;
    await db.put('food_history', { ...existing, isFavorite });
  }

  async deleteFoodHistory(historyKey: string): Promise<void> {
    const db = await this.dbPromise;
    await db.delete('food_history', historyKey);
  }

  // --- App Settings (IndexedDB) ---
  async getDailyProteinGoal(): Promise<number | null> {
    const db = await this.dbPromise;
    const record = await db.get('app_settings', 'dailyProteinGoalG');
    if (!record || record.value === null || record.value === undefined) return null;
    const n = Number(record.value);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  async setDailyProteinGoal(goalG: number | null): Promise<void> {
    const db = await this.dbPromise;
    if (goalG === null || !Number.isFinite(goalG) || goalG <= 0) {
      await db.delete('app_settings', 'dailyProteinGoalG');
    } else {
      await db.put('app_settings', { key: 'dailyProteinGoalG', value: goalG });
    }
  }

  async getAddActivityToGoal(): Promise<boolean> {
    const db = await this.dbPromise;
    const record = await db.get('app_settings', 'addActivityToGoal');
    return record?.value === true;
  }

  async setAddActivityToGoal(enabled: boolean): Promise<void> {
    const db = await this.dbPromise;
    await db.put('app_settings', { key: 'addActivityToGoal', value: enabled });
  }

  // --- CustomDish DAO ---
  async getAllCustomDishes(): Promise<CustomDish[]> {
    const db = await this.dbPromise;
    const rows = await db.getAll('custom_dishes');
    return rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  async insertCustomDish(dish: CustomDish): Promise<number> {
    const db = await this.dbPromise;
    const copy = { ...dish };
    if (copy.id === undefined || copy.id === 0) {
      delete copy.id;
    }
    return db.put('custom_dishes', copy);
  }

  async updateCustomDish(dish: CustomDish): Promise<void> {
    const db = await this.dbPromise;
    await db.put('custom_dishes', dish);
  }

  async deleteCustomDish(id: number): Promise<void> {
    const db = await this.dbPromise;
    await db.delete('custom_dishes', id);
  }

  // --- BodyWeight DAO ---
  async getAllBodyWeights(): Promise<BodyWeightEntry[]> {
    const db = await this.dbPromise;
    const rows = await db.getAll('body_weights');
    return rows.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  }

  async upsertBodyWeight(entry: BodyWeightEntry): Promise<void> {
    const db = await this.dbPromise;
    await db.put('body_weights', entry);
  }

  async deleteBodyWeight(dateKey: string): Promise<void> {
    const db = await this.dbPromise;
    await db.delete('body_weights', dateKey);
  }

  // --- ActivityEntry DAO ---
  async getActivitiesForDate(dateKey: string): Promise<ActivityEntry[]> {
    const db = await this.dbPromise;
    const rows = await db.getAllFromIndex('activity_entries', 'by_dateKey', dateKey);
    return rows.sort((a, b) => a.createdAt - b.createdAt || (a.id ?? 0) - (b.id ?? 0));
  }

  async getAllActivities(): Promise<ActivityEntry[]> {
    const db = await this.dbPromise;
    const rows = await db.getAll('activity_entries');
    return rows.sort((a, b) => a.createdAt - b.createdAt || (a.id ?? 0) - (b.id ?? 0));
  }

  async insertActivity(entry: ActivityEntry): Promise<number> {
    const db = await this.dbPromise;
    const copy = { ...entry };
    if (copy.id === undefined || copy.id === 0) {
      delete copy.id;
    }
    return db.put('activity_entries', copy);
  }

  async updateActivity(entry: ActivityEntry): Promise<void> {
    const db = await this.dbPromise;
    await db.put('activity_entries', entry);
  }

  async deleteActivity(id: number): Promise<void> {
    const db = await this.dbPromise;
    await db.delete('activity_entries', id);
  }

  // --- Diary date range helper (for 7-day chart) ---
  async getDiaryEntriesForDates(dateKeys: readonly string[]): Promise<Record<string, DiaryEntry[]>> {
    const db = await this.dbPromise;
    const out: Record<string, DiaryEntry[]> = {};
    for (const dateKey of dateKeys) {
      const rows = await db.getAllFromIndex('diary_entries', 'by_dateKey', dateKey);
      out[dateKey] = rows.sort((a, b) => a.createdAt - b.createdAt || (a.id ?? 0) - (b.id ?? 0));
    }
    return out;
  }

  // --- Bulk clear for import replace ---
  async clearAllStores(): Promise<void> {
    const db = await this.dbPromise;
    const tx = db.transaction(
      [
        'diary_entries',
        'custom_foods',
        'cached_foods',
        'food_history',
        'app_settings',
        'custom_dishes',
        'body_weights',
        'activity_entries',
      ],
      'readwrite',
    );
    await Promise.all([
      tx.objectStore('diary_entries').clear(),
      tx.objectStore('custom_foods').clear(),
      tx.objectStore('cached_foods').clear(),
      tx.objectStore('food_history').clear(),
      tx.objectStore('app_settings').clear(),
      tx.objectStore('custom_dishes').clear(),
      tx.objectStore('body_weights').clear(),
      tx.objectStore('activity_entries').clear(),
    ]);
    await tx.done;
  }
}
