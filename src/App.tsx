import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconChart,
  IconDeveloper,
  IconDiary,
  IconFoods,
  IconSettings,
} from './components/Icons';
import { Snackbar, type SnackbarMessage } from './components/Snackbar';
import {
  createBackup,
  importBackup,
  type DueBiteBackup,
  type ImportMode,
} from './data/backupService';
import { AppDatabase } from './data/database';
import { FoodRepository } from './data/foodRepository';
import {
  OnboardingStorage,
  shouldAutoShowOnboarding,
} from './data/onboardingStorage';
import { SettingsStorage, type AppSettings } from './data/settingsStorage';
import { AiFoodResolver } from './domain/aiFoodResolver';
import { formatNumber, shiftDateKey, todayDateKey } from './domain/nutritionCalculator';
import {
  FoodSource,
  activityTypeLabelKey,
  defaultMealTypeForNow,
  type ActivityEntry,
  type BodyWeightEntry,
  type CachedFood,
  type CustomDish,
  type CustomFood,
  type DiaryEntry,
  type FoodCandidate,
  type FoodHistory,
  type MealTypeValue,
} from './domain/types';
import { createTranslator, getSavedLanguage, saveLanguage } from './i18n/locale';
import type { SupportedLanguage } from './i18n/strings';
import { FoodSearchService } from './network/foodSearchService';
import { GeminiFoodClient } from './network/geminiFoodClient';
import { DeveloperInfoDialog } from './ui/DeveloperInfoDialog';
import { OnboardingModal } from './ui/OnboardingModal';
import { AiFoodAnalyzeDialog } from './ui/diary/AiFoodDialog';
import { BarcodeProductDialog, type BarcodeSavedPayload } from './ui/diary/BarcodeProductDialog';
import { DiaryScreen } from './ui/diary/DiaryScreen';
import { FoodsScreen } from './ui/foods/FoodsScreen';
import { ProgressScreen } from './ui/progress/ProgressScreen';
import { BodyWeightSection } from './ui/progress/BodyWeightSection';
import { SettingsScreen } from './ui/settings/SettingsScreen';

const BarcodeScannerModal = lazy(() =>
  import('./ui/diary/BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal })),
);

type TabKey = 'diary' | 'foods' | 'progress' | 'settings';

export interface AppProps {
  database?: AppDatabase;
  foodSearchService?: FoodSearchService;
  geminiClient?: GeminiFoodClient;
}

export const App: React.FC<AppProps> = ({
  database,
  foodSearchService,
  geminiClient: injectedGemini,
}) => {
  const db = useMemo(() => database ?? new AppDatabase(), [database]);
  const searchService = useMemo(
    () => foodSearchService ?? new FoodSearchService(),
    [foodSearchService],
  );
  const foodRepository = useMemo(
    () => new FoodRepository(db, searchService),
    [db, searchService],
  );
  const geminiClient = useMemo(
    () => injectedGemini ?? new GeminiFoodClient(),
    [injectedGemini],
  );
  const aiFoodResolver = useMemo(
    () => new AiFoodResolver(foodRepository),
    [foodRepository],
  );

  const [selectedTab, setSelectedTab] = useState<TabKey>('diary');
  const [todayKey, setTodayKey] = useState<string>(() => todayDateKey());
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => todayDateKey());
  const [language, setLanguage] = useState<SupportedLanguage>(() => getSavedLanguage());
  const [settings, setSettings] = useState<AppSettings>(() => SettingsStorage.loadAll());
  const [dailyProteinGoalG, setDailyProteinGoalG] = useState<number | null>(null);
  const [addActivityToGoal, setAddActivityToGoal] = useState(false);
  const [showDeveloperInfo, setShowDeveloperInfo] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingInitialStep, setOnboardingInitialStep] = useState(0);
  const [onboardingPersistProgress, setOnboardingPersistProgress] = useState(false);

  const [dayCache, setDayCache] = useState<
    Record<string, { entries: DiaryEntry[]; activities: ActivityEntry[] }>
  >({});
  const [customFoods, setCustomFoods] = useState<CustomFood[]>([]);
  const [customDishes, setCustomDishes] = useState<CustomDish[]>([]);
  const [cachedFoods, setCachedFoods] = useState<CachedFood[]>([]);
  const [recentFoods, setRecentFoods] = useState<FoodHistory[]>([]);
  const [favoriteFoods, setFavoriteFoods] = useState<FoodHistory[]>([]);
  const [bodyWeights, setBodyWeights] = useState<BodyWeightEntry[]>([]);

  const [snackbar, setSnackbar] = useState<SnackbarMessage | null>(null);
  const snackbarTimerRef = useRef<number | null>(null);
  const [showAiDialog, setShowAiDialog] = useState(false);
  const [aiInitialMealType, setAiInitialMealType] = useState<MealTypeValue>(() =>
    defaultMealTypeForNow(),
  );
  const [showBarcodeScanner, setShowBarcodeScanner] = useState(false);
  const [activeBarcode, setActiveBarcode] = useState<string | null>(null);
  const [barcodeMealType, setBarcodeMealType] = useState<MealTypeValue>(() =>
    defaultMealTypeForNow(),
  );

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // Prevent accidental file drops outside dropzones from navigating away from the app.
  useEffect(() => {
    const preventFileOpen = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };
    window.addEventListener('dragover', preventFileOpen);
    window.addEventListener('drop', preventFileOpen);
    return () => {
      window.removeEventListener('dragover', preventFileOpen);
      window.removeEventListener('drop', preventFileOpen);
    };
  }, []);

  const t = useMemo(() => createTranslator(language), [language]);

  const favoriteKeys = useMemo(
    () => new Set(favoriteFoods.map((f) => f.historyKey)),
    [favoriteFoods],
  );

  const latestWeightKg = useMemo(() => {
    if (bodyWeights.length === 0) return null;
    const latest = bodyWeights[bodyWeights.length - 1];
    return latest && latest.weightKg > 0 ? latest.weightKg : null;
  }, [bodyWeights]);

  // Keep todayKey accurate across midnight / tab resume
  useEffect(() => {
    const syncToday = () => {
      const current = todayDateKey();
      setTodayKey((prev) => (prev === current ? prev : current));
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncToday();
    };
    window.addEventListener('focus', syncToday);
    document.addEventListener('visibilitychange', onVisibility);
    const interval = window.setInterval(syncToday, 30_000);
    return () => {
      window.removeEventListener('focus', syncToday);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(interval);
    };
  }, []);

  const loadDayData = useCallback(
    async (dateKey: string) => {
      const [rows, dayActivities] = await Promise.all([
        db.getDiaryEntriesForDate(dateKey),
        db.getActivitiesForDate(dateKey),
      ]);
      return { entries: rows, activities: dayActivities };
    },
    [db],
  );

  const refreshDiary = useCallback(
    async (dateKey: string) => {
      const prevKey = shiftDateKey(dateKey, -1);
      const nextKey = shiftDateKey(dateKey, 1);
      const [currentData, prevData, nextData] = await Promise.all([
        loadDayData(dateKey),
        loadDayData(prevKey),
        loadDayData(nextKey),
      ]);
      setDayCache((prev) => ({
        ...prev,
        [dateKey]: currentData,
        [prevKey]: prevData,
        [nextKey]: nextData,
      }));
    },
    [loadDayData],
  );

  const refreshSingleDay = useCallback(
    async (dateKey: string) => {
      const data = await loadDayData(dateKey);
      setDayCache((prev) => ({ ...prev, [dateKey]: data }));
    },
    [loadDayData],
  );

  const refreshLibraries = useCallback(async () => {
    const [customs, dishes, cached, recents, favs, weights, proteinGoal, addActGoal] =
      await Promise.all([
        db.getAllCustomFoods(),
        db.getAllCustomDishes(),
        db.getRecentCachedFoods(50),
        db.getRecentFoodHistory(40),
        db.getFavoriteFoodHistory(),
        db.getAllBodyWeights(),
        db.getDailyProteinGoal(),
        db.getAddActivityToGoal(),
      ]);
    setCustomFoods(customs);
    setCustomDishes(dishes);
    setCachedFoods(cached);
    setRecentFoods(recents);
    setFavoriteFoods(favs);
    setBodyWeights(weights);
    setDailyProteinGoalG(proteinGoal);
    setAddActivityToGoal(addActGoal);
  }, [db]);

  useEffect(() => {
    void refreshDiary(selectedDateKey);
  }, [refreshDiary, selectedDateKey]);

  useEffect(() => {
    void refreshLibraries();
  }, [refreshLibraries]);

  // First-launch onboarding check: show only for truly fresh users (no existing data).
  useEffect(() => {
    let active = true;
    const checkOnboarding = async () => {
      if (OnboardingStorage.isCompleted()) return;
      const [
        allDiary,
        allCustomFoods,
        allCustomDishes,
        allWeights,
        allActivities,
        allHistory,
      ] = await Promise.all([
        db.getAllDiaryEntries(),
        db.getAllCustomFoods(),
        db.getAllCustomDishes(),
        db.getAllBodyWeights(),
        db.getAllActivities(),
        db.getAllFoodHistory(),
      ]);
      if (!active) return;
      const currentSettings = SettingsStorage.loadAll();
      const shouldShow = shouldAutoShowOnboarding({
        isCompleted: OnboardingStorage.isCompleted(),
        existingData: {
          diaryCount: allDiary.length,
          customFoodCount: allCustomFoods.length,
          customDishCount: allCustomDishes.length,
          bodyWeightCount: allWeights.length,
          activityCount: allActivities.length,
          historyCount: allHistory.length,
          hasGeminiKey: currentSettings.geminiApiKey.trim().length > 0,
          hasUsdaKey: currentSettings.usdaApiKey.trim().length > 0,
        },
      });
      if (shouldShow) {
        setOnboardingInitialStep(OnboardingStorage.getSavedStep());
        setOnboardingPersistProgress(true);
        setShowOnboarding(true);
      } else {
        OnboardingStorage.markCompleted();
      }
    };
    void checkOnboarding();
    return () => {
      active = false;
    };
  }, [db]);

  const showSnackbar = useCallback(
    (
      message: string,
      options?: { actionLabel?: string; onAction?: () => void; durationMs?: number },
    ) => {
      if (snackbarTimerRef.current !== null) {
        window.clearTimeout(snackbarTimerRef.current);
      }
      const next: SnackbarMessage = {
        id: Date.now(),
        message,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      };
      setSnackbar(next);
      snackbarTimerRef.current = window.setTimeout(() => {
        setSnackbar((current) => (current?.id === next.id ? null : current));
      }, options?.durationMs ?? (options?.actionLabel ? 6000 : 3000));
    },
    [],
  );

  const dismissSnackbar = useCallback(() => {
    if (snackbarTimerRef.current !== null) {
      window.clearTimeout(snackbarTimerRef.current);
      snackbarTimerRef.current = null;
    }
    setSnackbar(null);
  }, []);

  const handleInsertEntry = useCallback(
    async (entry: DiaryEntry, cacheKey: string) => {
      await db.insertDiaryEntry(entry);
      await foodRepository.recordDiaryEntryUsed(entry, cacheKey);
      await Promise.all([refreshDiary(selectedDateKey), refreshLibraries()]);
    },
    [db, foodRepository, refreshDiary, refreshLibraries, selectedDateKey],
  );

  const handleUpdateEntry = useCallback(
    async (entry: DiaryEntry) => {
      await db.updateDiaryEntry(entry);
      await foodRepository.recordDiaryEntryUsed(entry);
      await Promise.all([refreshDiary(selectedDateKey), refreshLibraries()]);
    },
    [db, foodRepository, refreshDiary, refreshLibraries, selectedDateKey],
  );

  const handleDeleteEntry = useCallback(
    async (entry: DiaryEntry) => {
      if (entry.id === undefined) return;
      await db.deleteDiaryEntry(entry.id);
      await refreshDiary(selectedDateKey);
      showSnackbar(t('diary_deleted_snackbar', entry.foodName), {
        actionLabel: t('btn_undo'),
        durationMs: 6000,
        onAction: () => {
          void (async () => {
            await db.insertDiaryEntry(entry);
            await refreshDiary(selectedDateKey);
          })();
        },
      });
    },
    [db, refreshDiary, selectedDateKey, showSnackbar, t],
  );

  const handleRepeatEntry = useCallback(
    async (entry: DiaryEntry) => {
      const copy: DiaryEntry = {
        ...entry,
        id: undefined,
        dateKey: selectedDateKey,
        createdAt: Date.now(),
      };
      await db.insertDiaryEntry(copy);
      await foodRepository.recordDiaryEntryUsed(copy);
      await Promise.all([refreshDiary(selectedDateKey), refreshLibraries()]);
      showSnackbar(t('diary_repeated_snackbar', entry.foodName));
    },
    [db, foodRepository, refreshDiary, refreshLibraries, selectedDateKey, showSnackbar, t],
  );

  const handleInsertActivity = useCallback(
    async (entry: ActivityEntry) => {
      await db.insertActivity(entry);
      await refreshDiary(selectedDateKey);
    },
    [db, refreshDiary, selectedDateKey],
  );

  const handleUpdateActivity = useCallback(
    async (entry: ActivityEntry) => {
      await db.updateActivity(entry);
      await refreshDiary(selectedDateKey);
    },
    [db, refreshDiary, selectedDateKey],
  );

  const handleDeleteActivity = useCallback(
    async (entry: ActivityEntry) => {
      if (entry.id === undefined) return;
      await db.deleteActivity(entry.id);
      await refreshDiary(selectedDateKey);
      const label = t(activityTypeLabelKey(entry.activityType));
      showSnackbar(t('activity_deleted_snackbar', label), {
        actionLabel: t('btn_undo'),
        durationMs: 6000,
        onAction: () => {
          void (async () => {
            await db.insertActivity(entry);
            await refreshDiary(selectedDateKey);
          })();
        },
      });
    },
    [db, refreshDiary, selectedDateKey, showSnackbar, t],
  );

  const handleToggleHistoryFavorite = useCallback(
    async (history: FoodHistory) => {
      await foodRepository.toggleHistoryFavorite(history);
      await refreshLibraries();
    },
    [foodRepository, refreshLibraries],
  );

  const handleDeleteHistory = useCallback(
    async (history: FoodHistory) => {
      await db.deleteFoodHistory(history.historyKey);
      await refreshLibraries();
    },
    [db, refreshLibraries],
  );

  const handleToggleCandidateFavorite = useCallback(
    async (candidate: FoodCandidate) => {
      await foodRepository.toggleCandidateFavorite(candidate, candidate.lastGrams);
      await refreshLibraries();
    },
    [foodRepository, refreshLibraries],
  );

  const handleInsertCustomFood = useCallback(
    async (food: CustomFood) => {
      await db.insertCustomFood(food);
      await refreshLibraries();
    },
    [db, refreshLibraries],
  );

  const handleUpdateCustomFood = useCallback(
    async (food: CustomFood) => {
      await db.updateCustomFood(food);
      await refreshLibraries();
    },
    [db, refreshLibraries],
  );

  const handleDeleteCustomFood = useCallback(
    async (food: CustomFood) => {
      if (food.id === undefined) return;
      await db.deleteCustomFood(food.id);
      await db.deleteFoodHistory(`custom:${food.id}`);
      await refreshLibraries();
    },
    [db, refreshLibraries],
  );

  const handleInsertCustomDish = useCallback(
    async (dish: Omit<CustomDish, 'id' | 'createdAt' | 'updatedAt'>) => {
      const now = Date.now();
      await db.insertCustomDish({ ...dish, createdAt: now, updatedAt: now });
      await refreshLibraries();
    },
    [db, refreshLibraries],
  );

  const handleUpdateCustomDish = useCallback(
    async (dish: CustomDish) => {
      await db.updateCustomDish(dish);
      await refreshLibraries();
    },
    [db, refreshLibraries],
  );

  const handleDeleteCustomDish = useCallback(
    async (dish: CustomDish) => {
      if (dish.id === undefined) return;
      await db.deleteCustomDish(dish.id);
      await refreshLibraries();
    },
    [db, refreshLibraries],
  );

  const handleLogCandidateToDiary = useCallback(
    async (
      candidate: FoodCandidate,
      grams: number,
      portion?: { portionName: string; portionGrams: number | null; portionCount: number | null },
    ) => {
      const dbName =
        candidate.sourceType === FoodSource.USDA ||
        candidate.sourceType === FoodSource.OPEN_FOOD_FACTS
          ? candidate.name
          : '';
      const entry: DiaryEntry = {
        dateKey: selectedDateKey,
        foodName: candidate.name,
        grams,
        kcalPer100g: candidate.kcalPer100g,
        proteinPer100g: candidate.proteinPer100g,
        fatPer100g: candidate.fatPer100g,
        carbsPer100g: candidate.carbsPer100g,
        sourceType: candidate.sourceType,
        isApprox: false,
        createdAt: Date.now(),
        mealType: defaultMealTypeForNow(),
        dbProductName: dbName,
        barcode: candidate.barcode,
        portionName: portion?.portionName ?? candidate.portionName ?? '',
        portionGrams: portion?.portionGrams ?? candidate.portionGrams ?? null,
        portionCount: portion?.portionCount ?? null,
      };
      await foodRepository.markCandidateUsed(candidate, grams, {
        portionName: entry.portionName,
        portionGrams: entry.portionGrams,
      });
      await db.insertDiaryEntry(entry);
      await foodRepository.recordDiaryEntryUsed(entry, candidate.cacheKey);
      await Promise.all([refreshDiary(selectedDateKey), refreshLibraries()]);
      showSnackbar(t('diary_added_snackbar', candidate.name, formatNumber(grams)));
    },
    [db, foodRepository, refreshDiary, refreshLibraries, selectedDateKey, showSnackbar, t],
  );

  const handleLanguageChange = useCallback((next: SupportedLanguage) => {
    setLanguage(next);
    saveLanguage(next);
  }, []);

  const handleOpenOnboarding = useCallback((startStep = 0) => {
    setOnboardingInitialStep(startStep);
    setOnboardingPersistProgress(false);
    setShowOnboarding(true);
  }, []);

  const handleOnboardingStepChange = useCallback(
    (nextStep: number) => {
      if (onboardingPersistProgress) {
        OnboardingStorage.saveStep(nextStep);
      }
    },
    [onboardingPersistProgress],
  );

  const handleOnboardingFinishOrSkip = useCallback(() => {
    OnboardingStorage.markCompleted();
    setShowOnboarding(false);
    setOnboardingPersistProgress(false);
  }, []);

  const handleOnboardingSaveGoals = useCallback(
    async (dailyGoal: number, proteinGoalG: number | null) => {
      SettingsStorage.setDailyKcalGoal(dailyGoal);
      await db.setDailyProteinGoal(proteinGoalG);
      setSettings((prev) => ({ ...prev, dailyKcalGoal: Math.max(0, Math.round(dailyGoal)) }));
      setDailyProteinGoalG(proteinGoalG);
    },
    [db],
  );

  const handleOnboardingSaveGeminiKey = useCallback((apiKey: string) => {
    const trimmed = apiKey.trim();
    SettingsStorage.setGeminiApiKey(trimmed);
    setSettings((prev) => ({ ...prev, geminiApiKey: trimmed }));
  }, []);

  const handleOnboardingSaveUsdaKey = useCallback((apiKey: string) => {
    const trimmed = apiKey.trim();
    SettingsStorage.setUsdaApiKey(trimmed);
    setSettings((prev) => ({ ...prev, usdaApiKey: trimmed }));
  }, []);

  const handleSaveSettings = useCallback(
    async (params: {
      dailyGoal: number;
      dailyProteinGoalG: number | null;
      addActivityToGoal: boolean;
      geminiKey: string;
      geminiModel: string;
      usdaKey: string;
    }) => {
      const saved = SettingsStorage.saveAll({
        dailyKcalGoal: params.dailyGoal,
        geminiApiKey: params.geminiKey,
        geminiModel: params.geminiModel,
        usdaApiKey: params.usdaKey,
      });
      await Promise.all([
        db.setDailyProteinGoal(params.dailyProteinGoalG),
        db.setAddActivityToGoal(params.addActivityToGoal),
      ]);
      setSettings(saved);
      setDailyProteinGoalG(params.dailyProteinGoalG);
      setAddActivityToGoal(params.addActivityToGoal);
      showSnackbar(t('snackbar_settings_saved'));
    },
    [db, showSnackbar, t],
  );

  const handleExportBackup = useCallback(async () => {
    const backup = await createBackup(db, {
      dailyKcalGoal: settings.dailyKcalGoal,
      dailyProteinGoalG,
      addActivityToGoal,
      language,
    });
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `duebite-backup-${todayDateKey()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showSnackbar(t('snackbar_export_ok'));
  }, [addActivityToGoal, dailyProteinGoalG, db, language, settings.dailyKcalGoal, showSnackbar, t]);

  const handleImportBackup = useCallback(
    async (backup: DueBiteBackup, mode: ImportMode) => {
      await importBackup(db, backup, mode);
      SettingsStorage.setDailyKcalGoal(backup.settings.dailyKcalGoal);
      setSettings((prev) => ({
        ...prev,
        dailyKcalGoal: backup.settings.dailyKcalGoal,
      }));
      setLanguage(backup.settings.language);
      saveLanguage(backup.settings.language);
      setDayCache({});
      await Promise.all([refreshDiary(selectedDateKey), refreshLibraries()]);
      showSnackbar(createTranslator(backup.settings.language)('snackbar_import_ok'));
    },
    [db, refreshDiary, refreshLibraries, selectedDateKey, showSnackbar],
  );

  const handleSaveBodyWeight = useCallback(
    async (entry: BodyWeightEntry, previousDateKey?: string) => {
      if (previousDateKey && previousDateKey !== entry.dateKey) {
        await db.deleteBodyWeight(previousDateKey);
      }
      await db.upsertBodyWeight(entry);
      await refreshLibraries();
      showSnackbar(t('weight_saved_snackbar'));
    },
    [db, refreshLibraries, showSnackbar, t],
  );

  const handleDeleteBodyWeight = useCallback(
    async (dateKey: string) => {
      await db.deleteBodyWeight(dateKey);
      await refreshLibraries();
      showSnackbar(t('weight_deleted_snackbar'));
    },
    [db, refreshLibraries, showSnackbar, t],
  );

  const handleLoadEntriesForDate = useCallback(
    (dateKey: string) => db.getDiaryEntriesForDate(dateKey),
    [db],
  );

  const handleLoadEntriesForDates = useCallback(
    (dateKeys: readonly string[]) => db.getDiaryEntriesForDates(dateKeys),
    [db],
  );

  const handleCopyEntriesToDate = useCallback(
    async (targetDateKey: string, entriesToInsert: DiaryEntry[]) => {
      if (entriesToInsert.length === 0) return;
      const insertedIds = await db.insertDiaryEntries(entriesToInsert);
      for (const entry of entriesToInsert) {
        await foodRepository.recordDiaryEntryUsed(entry);
      }
      await Promise.all([refreshSingleDay(targetDateKey), refreshLibraries()]);
      const isToToday = targetDateKey === todayKey;
      const msg = isToToday
        ? t('copy_to_today_snackbar', entriesToInsert.length)
        : t('copy_success_snackbar', entriesToInsert.length);
      showSnackbar(msg, {
        actionLabel: t('btn_undo'),
        durationMs: 6000,
        onAction: () => {
          void (async () => {
            for (const id of insertedIds) {
              await db.deleteDiaryEntry(id);
            }
            await refreshSingleDay(targetDateKey);
          })();
        },
      });
    },
    [db, foodRepository, refreshLibraries, refreshSingleDay, showSnackbar, t, todayKey],
  );

  const handleOpenAiAnalyze = useCallback((mealType: MealTypeValue) => {
    setAiInitialMealType(mealType);
    setShowAiDialog(true);
  }, []);

  const handleSaveAiEntries = useCallback(
    async (entriesToSave: DiaryEntry[], usedCandidates: FoodCandidate[]) => {
      setShowAiDialog(false);
      for (const candidate of usedCandidates) {
        await foodRepository.markCandidateUsed(candidate);
      }
      await db.insertDiaryEntries(entriesToSave);
      for (const entry of entriesToSave) {
        await foodRepository.recordDiaryEntryUsed(entry);
      }
      await Promise.all([refreshDiary(selectedDateKey), refreshLibraries()]);
    },
    [db, foodRepository, refreshDiary, refreshLibraries, selectedDateKey],
  );

  const handleOpenBarcodeScan = useCallback((mealType: MealTypeValue) => {
    setBarcodeMealType(mealType);
    setShowBarcodeScanner(true);
  }, []);

  const handleSaveBarcodeProduct = useCallback(
    async (payload: BarcodeSavedPayload) => {
      setActiveBarcode(null);
      const savedCandidate = await foodRepository.saveScannedProduct({
        barcode: payload.barcode,
        name: payload.name,
        brand: payload.brand,
        grams: payload.grams,
        kcalPer100g: payload.kcalPer100g,
        proteinPer100g: payload.proteinPer100g,
        fatPer100g: payload.fatPer100g,
        carbsPer100g: payload.carbsPer100g,
        sourceType: payload.sourceType,
        portionName: payload.portionName,
        portionGrams: payload.portionGrams,
      });
      const dbName =
        payload.sourceType === FoodSource.OPEN_FOOD_FACTS ||
        payload.sourceType === FoodSource.USDA
          ? payload.name
          : '';
      const entry: DiaryEntry = {
        dateKey: selectedDateKey,
        foodName: payload.name,
        grams: payload.grams,
        kcalPer100g: payload.kcalPer100g,
        proteinPer100g: payload.proteinPer100g,
        fatPer100g: payload.fatPer100g,
        carbsPer100g: payload.carbsPer100g,
        sourceType: payload.sourceType,
        isApprox: false,
        createdAt: Date.now(),
        mealType: payload.mealType,
        dbProductName: dbName,
        barcode: payload.barcode,
        portionName: payload.portionName,
        portionGrams: payload.portionGrams,
        portionCount: payload.portionCount,
      };
      await db.insertDiaryEntry(entry);
      await foodRepository.recordDiaryEntryUsed(entry, savedCandidate.cacheKey);
      await Promise.all([refreshDiary(selectedDateKey), refreshLibraries()]);
      showSnackbar(t('barcode_saved_snackbar', payload.name));
    },
    [db, foodRepository, refreshDiary, refreshLibraries, selectedDateKey, showSnackbar, t],
  );

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="top-bar-inner">
          <button
            type="button"
            className="top-bar-dev-btn"
            aria-label={t('cd_developer_info')}
            title={t('cd_developer_info')}
            onClick={() => setShowDeveloperInfo(true)}
          >
            <span className="top-bar-dev-badge" aria-hidden="true">
              <IconDeveloper size={18} />
            </span>
          </button>
          <h1 className="top-bar-title">{t('app_name')}</h1>
          <span className="top-bar-spacer" aria-hidden="true" />
        </div>
      </header>

      <main className="app-main">
        {selectedTab === 'diary' && (
          <DiaryScreen
            selectedDateKey={selectedDateKey}
            todayKey={todayKey}
            onDateChange={setSelectedDateKey}
            dayCache={dayCache}
            customFoods={customFoods}
            customDishes={customDishes}
            recentFoods={recentFoods}
            favoriteFoods={favoriteFoods}
            dailyKcalGoal={settings.dailyKcalGoal}
            dailyProteinGoalG={dailyProteinGoalG}
            addActivityToGoal={addActivityToGoal}
            latestWeightKg={latestWeightKg}
            foodRepository={foodRepository}
            usdaApiKey={settings.usdaApiKey}
            language={language}
            t={t}
            onInsertEntry={(entry, cacheKey) => void handleInsertEntry(entry, cacheKey)}
            onUpdateEntry={(entry) => void handleUpdateEntry(entry)}
            onDeleteEntry={(entry) => void handleDeleteEntry(entry)}
            onRepeatEntry={(entry) => void handleRepeatEntry(entry)}
            onInsertActivity={(entry) => void handleInsertActivity(entry)}
            onUpdateActivity={(entry) => void handleUpdateActivity(entry)}
            onDeleteActivity={(entry) => void handleDeleteActivity(entry)}
            onToggleHistoryFavorite={(history) => void handleToggleHistoryFavorite(history)}
            onDeleteHistory={(history) => void handleDeleteHistory(history)}
            onOpenAiAnalyze={handleOpenAiAnalyze}
            onOpenBarcodeScan={handleOpenBarcodeScan}
            onLoadEntriesForDate={handleLoadEntriesForDate}
            onCopyEntriesToDate={(targetDate, list) =>
              handleCopyEntriesToDate(targetDate, list)
            }
          />
        )}

        {selectedTab === 'foods' && (
          <FoodsScreen
            customFoods={customFoods}
            customDishes={customDishes}
            cachedFoods={cachedFoods}
            recentFoods={recentFoods}
            favoriteFoods={favoriteFoods}
            foodRepository={foodRepository}
            usdaApiKey={settings.usdaApiKey}
            favoriteKeys={favoriteKeys}
            t={t}
            onToggleFavorite={(candidate) => void handleToggleCandidateFavorite(candidate)}
            onToggleHistoryFavorite={(history) => void handleToggleHistoryFavorite(history)}
            onDeleteHistory={(history) => void handleDeleteHistory(history)}
            onInsertCustomFood={(food) => void handleInsertCustomFood(food)}
            onUpdateCustomFood={(food) => void handleUpdateCustomFood(food)}
            onDeleteCustomFood={(food) => void handleDeleteCustomFood(food)}
            onInsertCustomDish={(dish) => void handleInsertCustomDish(dish)}
            onUpdateCustomDish={(dish) => void handleUpdateCustomDish(dish)}
            onDeleteCustomDish={(dish) => void handleDeleteCustomDish(dish)}
            onLogCandidateToDiary={(candidate, grams, portion) =>
              void handleLogCandidateToDiary(candidate, grams, portion)
            }
          />
        )}

        {selectedTab === 'progress' && (
          <ProgressScreen
            selectedDateKey={selectedDateKey}
            dailyKcalGoal={settings.dailyKcalGoal}
            dailyProteinGoalG={dailyProteinGoalG}
            language={language}
            t={t}
            loadEntriesForDates={handleLoadEntriesForDates}
            extraSections={
              <BodyWeightSection
                entries={bodyWeights}
                defaultDateKey={selectedDateKey}
                language={language}
                t={t}
                onSaveWeight={(entry, prevDate) => void handleSaveBodyWeight(entry, prevDate)}
                onDeleteWeight={(dateKey) => void handleDeleteBodyWeight(dateKey)}
              />
            }
          />
        )}

        {selectedTab === 'settings' && (
          <SettingsScreen
            currentLanguage={language}
            initialDailyGoal={settings.dailyKcalGoal}
            initialDailyProteinGoal={dailyProteinGoalG}
            initialAddActivityToGoal={addActivityToGoal}
            initialGeminiKey={settings.geminiApiKey}
            initialGeminiModel={settings.geminiModel}
            initialUsdaKey={settings.usdaApiKey}
            t={t}
            onLanguageSelected={handleLanguageChange}
            onTestGeminiConnection={(apiKey, model, signal) =>
              geminiClient.testConnection({ apiKey, modelName: model, signal })
            }
            onSaveSettings={(params) => void handleSaveSettings(params)}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
            onOpenOnboarding={handleOpenOnboarding}
          />
        )}
      </main>

      {showOnboarding && (
        <OnboardingModal
          initialStep={onboardingInitialStep}
          currentLanguage={language}
          initialDailyGoal={settings.dailyKcalGoal}
          initialDailyProteinGoal={dailyProteinGoalG}
          initialGeminiKey={settings.geminiApiKey}
          currentGeminiModel={settings.geminiModel}
          initialUsdaKey={settings.usdaApiKey}
          t={t}
          onStepChange={handleOnboardingStepChange}
          onLanguageSelected={handleLanguageChange}
          onSaveGoals={handleOnboardingSaveGoals}
          onSaveGeminiKey={handleOnboardingSaveGeminiKey}
          onSaveUsdaKey={handleOnboardingSaveUsdaKey}
          onTestGeminiConnection={(apiKey, model, signal) =>
            geminiClient.testConnection({ apiKey, modelName: model, signal })
          }
          onFinish={handleOnboardingFinishOrSkip}
          onSkip={handleOnboardingFinishOrSkip}
        />
      )}

      {showDeveloperInfo && (
        <DeveloperInfoDialog t={t} onDismiss={() => setShowDeveloperInfo(false)} />
      )}

      {showAiDialog && (
        <AiFoodAnalyzeDialog
          selectedDateKey={selectedDateKey}
          initialMealType={aiInitialMealType}
          geminiApiKey={settings.geminiApiKey}
          geminiModel={settings.geminiModel}
          usdaApiKey={settings.usdaApiKey}
          languageTag={language}
          geminiClient={geminiClient}
          aiFoodResolver={aiFoodResolver}
          foodRepository={foodRepository}
          t={t}
          onDismiss={() => setShowAiDialog(false)}
          onSaveEntries={(entriesToSave, usedCandidates) =>
            void handleSaveAiEntries(entriesToSave, usedCandidates)
          }
        />
      )}

      {showBarcodeScanner && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            t={t}
            onDismiss={() => {
              setShowBarcodeScanner(false);
              showSnackbar(t('barcode_cancelled'));
            }}
            onDetected={(code) => {
              setShowBarcodeScanner(false);
              setActiveBarcode(code);
            }}
          />
        </Suspense>
      )}

      {activeBarcode && (
        <BarcodeProductDialog
          barcode={activeBarcode}
          initialMealType={barcodeMealType}
          foodRepository={foodRepository}
          t={t}
          onDismiss={() => setActiveBarcode(null)}
          onSave={(payload) => void handleSaveBarcodeProduct(payload)}
        />
      )}

      <Snackbar item={snackbar} onDismiss={dismissSnackbar} />

      <nav className="bottom-nav" aria-label="Main navigation">
        <div className="bottom-nav-inner">
          <button
            type="button"
            className={`nav-item ${selectedTab === 'diary' ? 'active' : ''}`}
            onClick={() => setSelectedTab('diary')}
          >
            <span className="nav-pill">
              <IconDiary size={22} />
            </span>
            <span>{t('tab_diary')}</span>
          </button>
          <button
            type="button"
            className={`nav-item ${selectedTab === 'foods' ? 'active' : ''}`}
            onClick={() => setSelectedTab('foods')}
          >
            <span className="nav-pill">
              <IconFoods size={22} />
            </span>
            <span>{t('tab_foods')}</span>
          </button>
          <button
            type="button"
            className={`nav-item ${selectedTab === 'progress' ? 'active' : ''}`}
            onClick={() => setSelectedTab('progress')}
          >
            <span className="nav-pill">
              <IconChart size={22} />
            </span>
            <span>{t('tab_progress')}</span>
          </button>
          <button
            type="button"
            className={`nav-item ${selectedTab === 'settings' ? 'active' : ''}`}
            onClick={() => setSelectedTab('settings')}
          >
            <span className="nav-pill">
              <IconSettings size={22} />
            </span>
            <span>{t('tab_settings')}</span>
          </button>
        </div>
      </nav>
    </div>
  );
};

export default App;
