import React, { useMemo, useState } from 'react';
import {
  IconActivity,
  IconAdd,
  IconAi,
  IconBarcode,
  IconCopy,
  IconDelete,
  IconRepeat,
  IconSearch,
  IconStar,
  IconStarOutline,
} from '../../components/Icons';
import { Modal } from '../../components/Modal';
import type { FoodRepository } from '../../data/foodRepository';
import { effectiveKcalGoal, totalBurnedKcal } from '../../domain/activityCalculator';
import { calculateDishPer100g, dishToFoodCandidate } from '../../domain/dishCalculator';
import {
  calculateDayTotals,
  calculateEntryMacros,
  calculateMacros,
  formatDateDisplay,
  formatNumber,
  parseNonNegativeDouble,
  shiftDateKey,
  todayDateKey,
} from '../../domain/nutritionCalculator';
import {
  ALL_MEAL_TYPES,
  FoodSource,
  activityTypeLabelKey,
  defaultMealTypeForNow,
  foodSourceLabelKey,
  mealTypeLabelKey,
  normalizeMealType,
  type ActivityEntry,
  type CustomDish,
  type CustomFood,
  type DiaryEntry,
  type FoodHistory,
  type MealTypeValue,
} from '../../domain/types';
import type { Translator } from '../../i18n/locale';
import type { SupportedLanguage } from '../../i18n/strings';
import { SwapDatabaseFoodDialog } from '../SwapDatabaseFoodDialog';
import { ActivityDialog, type ActivitySavedPayload } from './ActivityDialog';
import { CopyMealsModal, type CopyModalMode } from './CopyMealsModal';
import {
  PortionAmountInput,
  resolvePortionAmount,
  type ResolvedPortionAmount,
} from './PortionAmountInput';

interface EntryDraft {
  foodName: string;
  grams: string;
  kcalPer100g: string;
  proteinPer100g: string;
  fatPer100g: string;
  carbsPer100g: string;
  sourceType: string;
  isApprox: boolean;
  mealType: MealTypeValue;
  dbProductName: string;
  cacheKey: string;
  barcode: string;
  portionName: string;
  portionGrams: number | null;
  portionCount: number | null;
}

interface QuickLogDraft {
  cacheKey: string;
  foodName: string;
  dbProductName: string;
  barcode: string;
  kcalPer100g: number;
  proteinPer100g: number;
  fatPer100g: number;
  carbsPer100g: number;
  sourceType: string;
  initialGrams: number;
  initialMealType: MealTypeValue;
  portionName: string;
  portionGrams: number | null;
  hasDbPortion?: boolean;
}

function emptyDraft(sourceType: string, mealType: MealTypeValue): EntryDraft {
  return {
    foodName: '',
    grams: '100',
    kcalPer100g: '',
    proteinPer100g: '0',
    fatPer100g: '0',
    carbsPer100g: '0',
    sourceType,
    isApprox: false,
    mealType,
    dbProductName: '',
    cacheKey: '',
    barcode: '',
    portionName: '',
    portionGrams: null,
    portionCount: null,
  };
}

export interface DiaryScreenProps {
  selectedDateKey: string;
  onDateChange: (dateKey: string) => void;
  entries: DiaryEntry[];
  activities: ActivityEntry[];
  customFoods: CustomFood[];
  customDishes: CustomDish[];
  recentFoods: FoodHistory[];
  favoriteFoods: FoodHistory[];
  dailyKcalGoal: number;
  dailyProteinGoalG: number | null;
  addActivityToGoal: boolean;
  latestWeightKg: number | null;
  foodRepository: FoodRepository;
  usdaApiKey: string;
  language: SupportedLanguage;
  t: Translator;
  onInsertEntry: (entry: DiaryEntry, cacheKey: string) => void;
  onUpdateEntry: (entry: DiaryEntry) => void;
  onDeleteEntry: (entry: DiaryEntry) => void;
  onRepeatEntry: (entry: DiaryEntry) => void;
  onInsertActivity: (entry: ActivityEntry) => void;
  onUpdateActivity: (entry: ActivityEntry) => void;
  onDeleteActivity: (entry: ActivityEntry) => void;
  onToggleHistoryFavorite: (history: FoodHistory) => void;
  onOpenAiAnalyze: (mealType: MealTypeValue) => void;
  onOpenBarcodeScan: (mealType: MealTypeValue) => void;
  onLoadEntriesForDate: (dateKey: string) => Promise<DiaryEntry[]>;
  onCopyEntriesToDate: (targetDateKey: string, entriesToInsert: DiaryEntry[]) => void;
}

export const DiaryScreen: React.FC<DiaryScreenProps> = ({
  selectedDateKey,
  onDateChange,
  entries,
  activities,
  customFoods,
  customDishes,
  recentFoods,
  favoriteFoods,
  dailyKcalGoal,
  dailyProteinGoalG,
  addActivityToGoal,
  latestWeightKg,
  foodRepository,
  usdaApiKey,
  language,
  t,
  onInsertEntry,
  onUpdateEntry,
  onDeleteEntry,
  onRepeatEntry,
  onInsertActivity,
  onUpdateActivity,
  onDeleteActivity,
  onToggleHistoryFavorite,
  onOpenAiAnalyze,
  onOpenBarcodeScan,
  onLoadEntriesForDate,
  onCopyEntriesToDate,
}) => {
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [dateInputValue, setDateInputValue] = useState(selectedDateKey);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showCustomFoodPicker, setShowCustomFoodPicker] = useState(false);
  const [showCustomDishPicker, setShowCustomDishPicker] = useState(false);
  const [showInlineSearchDialog, setShowInlineSearchDialog] = useState(false);
  const [activeMealForAdd, setActiveMealForAdd] = useState<MealTypeValue>(() =>
    defaultMealTypeForNow(),
  );

  const [editingEntry, setEditingEntry] = useState<DiaryEntry | null>(null);
  const [creatingEntryDraft, setCreatingEntryDraft] = useState<EntryDraft | null>(null);
  const [quickLogItem, setQuickLogItem] = useState<QuickLogDraft | null>(null);
  const [copyModalMode, setCopyModalMode] = useState<CopyModalMode | null>(null);
  const [showAddActivityDialog, setShowAddActivityDialog] = useState(false);
  const [editingActivity, setEditingActivity] = useState<ActivityEntry | null>(null);

  const totals = useMemo(() => calculateDayTotals(entries), [entries]);
  const burnedKcal = useMemo(() => totalBurnedKcal(activities), [activities]);
  const effectiveGoal = useMemo(
    () => effectiveKcalGoal(dailyKcalGoal, burnedKcal, addActivityToGoal),
    [dailyKcalGoal, burnedKcal, addActivityToGoal],
  );

  const groupedMeals = useMemo(() => {
    const byMeal = new Map<MealTypeValue, DiaryEntry[]>();
    for (const entry of entries) {
      const meal = normalizeMealType(entry.mealType);
      const list = byMeal.get(meal) ?? [];
      list.push(entry);
      byMeal.set(meal, list);
    }
    return ALL_MEAL_TYPES.map((meal) => ({
      meal,
      list: byMeal.get(meal) ?? [],
    })).filter((group) => group.list.length > 0);
  }, [entries]);

  const uniqueRecentFoods = useMemo(() => {
    const seen = new Set<string>();
    const out: FoodHistory[] = [];
    for (const item of recentFoods) {
      const key = item.foodName.trim().toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(item);
        if (out.length >= 20) break;
      }
    }
    return out;
  }, [recentFoods]);

  const todayKey = todayDateKey();
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const dateDisplay = formatDateDisplay(selectedDateKey, language);
  const dateTitle =
    selectedDateKey === todayKey
      ? `${t('today_label')} · ${dateDisplay}`
      : selectedDateKey === yesterdayKey
        ? `${t('yesterday_label')} · ${dateDisplay}`
        : dateDisplay;

  const progressPct =
    effectiveGoal > 0 ? Math.min(100, Math.max(0, (totals.kcal / effectiveGoal) * 100)) : 0;
  const hasProteinGoal = dailyProteinGoalG !== null && dailyProteinGoalG > 0;
  const proteinProgressPct = hasProteinGoal
    ? Math.min(100, Math.max(0, (totals.protein / dailyProteinGoalG) * 100))
    : 0;
  const proteinDiff = hasProteinGoal ? dailyProteinGoalG - totals.protein : 0;
  const pieceUnit = t('unit_pieces_short');

  return (
    <div className="stack">
      {/* Date Selector Bar */}
      <div className="surface-tonal row" style={{ padding: '4px 6px' }}>
        <button
          type="button"
          className="icon-btn"
          aria-label={t('cd_prev_day')}
          onClick={() => onDateChange(shiftDateKey(selectedDateKey, -1))}
          style={{ fontSize: '1.4rem' }}
        >
          ‹
        </button>
        <button
          type="button"
          className="date-btn truncate"
          onClick={() => {
            setDateInputValue(selectedDateKey);
            setShowDatePicker(true);
          }}
        >
          {dateTitle}
        </button>
        {selectedDateKey !== todayKey && (
          <button
            type="button"
            className="btn btn-text text-xs"
            onClick={() => onDateChange(todayDateKey())}
          >
            {t('today_label')}
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={t('cd_next_day')}
          onClick={() => onDateChange(shiftDateKey(selectedDateKey, 1))}
          style={{ fontSize: '1.4rem' }}
        >
          ›
        </button>
      </div>

      {/* Daily Totals Card */}
      <section className="card-primary stack" style={{ padding: 14 }}>
        <div className="row-between" style={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
          <div>
            <div className="text-sm" style={{ opacity: 0.9, fontWeight: 500 }}>
              {t('diary_total_title')}
            </div>
            <div style={{ fontSize: '1.75rem', fontWeight: 700, lineHeight: 1.2 }}>
              {formatNumber(totals.kcal, 0)} {t('unit_kcal')}
            </div>
          </div>
          {burnedKcal > 0 && (
            <div className="text-xs" style={{ fontWeight: 600, opacity: 0.92 }}>
              {t('diary_burned_label', formatNumber(burnedKcal, 0))}
            </div>
          )}
        </div>

        {effectiveGoal > 0 && (
          <div className="stack-sm" style={{ gap: 4 }}>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <div className="text-xs" style={{ opacity: 0.88 }}>
              {addActivityToGoal && burnedKcal > 0
                ? t(
                    'diary_goal_progress_with_activity',
                    formatNumber(totals.kcal, 0),
                    String(effectiveGoal),
                    String(dailyKcalGoal),
                    formatNumber(burnedKcal, 0),
                  )
                : t('diary_goal_progress', formatNumber(totals.kcal, 0), String(effectiveGoal))}
            </div>
          </div>
        )}

        {hasProteinGoal && (
          <div className="stack-sm" style={{ gap: 4 }} data-testid="diary-protein-goal">
            <div className="row-between text-xs" style={{ opacity: 0.92, fontWeight: 600 }}>
              <span>
                {t(
                  'diary_protein_progress',
                  formatNumber(totals.protein),
                  formatNumber(dailyProteinGoalG),
                )}
              </span>
              <span>
                {proteinDiff > 0.05
                  ? t('diary_protein_remaining', formatNumber(proteinDiff))
                  : Math.abs(proteinDiff) < 0.05
                    ? t('diary_protein_goal_met')
                    : t('diary_protein_goal_exceeded', formatNumber(Math.abs(proteinDiff)))}
              </span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill-secondary"
                style={{ width: `${proteinProgressPct}%` }}
              />
            </div>
          </div>
        )}

        <div className="grid-3">
          {[
            { label: t('macro_protein_full'), val: totals.protein },
            { label: t('macro_fat_full'), val: totals.fat },
            { label: t('macro_carbs_full'), val: totals.carbs },
          ].map((pill) => (
            <div
              key={pill.label}
              style={{
                backgroundColor: 'color-mix(in srgb, var(--md-surface-card) 84%, transparent)',
                color: 'var(--md-on-surface)',
                borderRadius: 10,
                padding: '8px 10px',
                textAlign: 'center',
              }}
            >
              <div className="text-xs muted truncate">{pill.label}</div>
              <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>
                {formatNumber(pill.val)} {t('unit_grams')}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Activity Card (directly below Daily Totals Card) */}
      <section className="card stack-sm activity-card" style={{ padding: 14 }} data-testid="diary-activity-card">
        <div className="row-between" style={{ flexWrap: 'wrap' }}>
          <div className="row" style={{ gap: 6 }}>
            <IconActivity size={18} className="text-primary" />
            <h2 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700 }}>
              {t('diary_activities_title')}
            </h2>
          </div>
          <span className="text-xs text-primary" style={{ fontWeight: 600 }}>
            {t('diary_burned_label', formatNumber(burnedKcal, 0))}
          </span>
        </div>

        {activities.length === 0 ? (
          <div className="muted text-xs">{t('diary_activities_empty')}</div>
        ) : (
          <div className="stack-sm">
            {activities.map((act) => (
              <div
                key={act.id ?? `${act.activityType}_${act.createdAt}`}
                className="activity-entry-row"
                role="button"
                tabIndex={0}
                onClick={() => setEditingActivity(act)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setEditingActivity(act);
                  }
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>
                    {t(activityTypeLabelKey(act.activityType))}
                  </div>
                  <div className="muted text-xs">
                    {t('activity_duration_short', act.durationMinutes)}
                  </div>
                </div>
                <div style={{ fontWeight: 700, fontSize: '0.92rem', whiteSpace: 'nowrap' }}>
                  -{formatNumber(act.kcalBurned, 0)} {t('unit_kcal')}
                </div>
                <button
                  type="button"
                  className="icon-btn icon-btn-48"
                  aria-label={t('cd_delete')}
                  title={t('cd_delete')}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteActivity(act);
                  }}
                >
                  <IconDelete size={18} />
                </button>
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          className="btn btn-tonal btn-full activity-add-btn"
          onClick={() => setShowAddActivityDialog(true)}
        >
          {t('activity_btn_add_prominent')}
        </button>
      </section>

      {/* Diary Entries Table or Empty State */}
      {entries.length === 0 ? (
        <div className="card-subtle stack" style={{ padding: 24, textAlign: 'center', alignItems: 'center' }}>
          <div style={{ fontWeight: 600, fontSize: '1rem' }}>{t('diary_empty_title')}</div>
          <div className="muted text-sm">{t('diary_empty_desc')}</div>
          <button
            type="button"
            className="btn btn-tonal"
            style={{ marginTop: 4 }}
            onClick={() =>
              setCopyModalMode({
                kind: 'yesterday',
                sourceDateKey: shiftDateKey(selectedDateKey, -1),
                targetDateKey: selectedDateKey,
              })
            }
          >
            <IconRepeat size={16} />
            {t('action_same_as_yesterday')}
          </button>
        </div>
      ) : (
        <section style={{ borderRadius: 12, overflow: 'hidden', boxShadow: 'var(--md-shadow-1)' }}>
          <div className="diary-metrics-grid diary-table-header">
            <div className="num-col">{t('macro_kcal_short')}</div>
            <div className="num-col">{t('macro_protein_short')}</div>
            <div className="num-col">{t('macro_fat_short')}</div>
            <div className="num-col">{t('macro_carbs_short')}</div>
            <div className="diary-actions-spacer" />
          </div>

          {groupedMeals.map(({ meal, list }) => {
            const mealTotals = calculateDayTotals(list);
            return (
              <div key={meal}>
                <div className="diary-meal-header">
                  <span className="text-primary text-sm" style={{ fontWeight: 700 }}>
                    {t(mealTypeLabelKey(meal))}
                  </span>
                  <div className="row" style={{ gap: 6 }}>
                    <span className="muted text-xs">
                      {formatNumber(mealTotals.kcal, 0)} {t('unit_kcal')} ·{' '}
                      {t('macro_protein_short')} {formatNumber(mealTotals.protein)} ·{' '}
                      {t('macro_fat_short')} {formatNumber(mealTotals.fat)} ·{' '}
                      {t('macro_carbs_short')} {formatNumber(mealTotals.carbs)}
                    </span>
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm text-primary"
                      aria-label={t('action_copy_meal')}
                      title={t('action_copy_meal')}
                      onClick={() =>
                        setCopyModalMode({
                          kind: 'meal',
                          sourceDateKey: selectedDateKey,
                          mealType: meal,
                          sourceEntries: list,
                        })
                      }
                    >
                      <IconCopy size={15} />
                    </button>
                  </div>
                </div>

                {list.map((entry) => {
                  const macros = calculateEntryMacros(entry);
                  const showDbName =
                    entry.dbProductName.trim().length > 0 &&
                    entry.dbProductName.trim().toLowerCase() !==
                      entry.foodName.trim().toLowerCase();
                  const amountLabel =
                    entry.portionCount && entry.portionCount > 0 && entry.portionGrams && entry.portionGrams > 0
                      ? t(
                          'portion_diary_display',
                          formatNumber(entry.portionCount),
                          pieceUnit,
                          formatNumber(entry.grams),
                        )
                      : `${formatNumber(entry.grams)} ${t('unit_grams')}`;
                  return (
                    <div
                      key={entry.id ?? `${entry.foodName}_${entry.createdAt}`}
                      className="diary-row diary-row-v2"
                      role="button"
                      tabIndex={0}
                      onClick={() => setEditingEntry(entry)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setEditingEntry(entry);
                        }
                      }}
                    >
                      {/* Top section: name, optional DB match, amount + non-wrapping [source][≈] */}
                      <div className="diary-row-top">
                        <div className="diary-row-name">{entry.foodName}</div>
                        {showDbName && (
                          <div className="text-primary text-xs truncate">
                            {t('entry_db_name_label', entry.dbProductName)}
                          </div>
                        )}
                        <div className="diary-row-meta">
                          <span className="muted text-xs">{amountLabel}</span>
                          <span className="diary-source-badge-group">
                            <span className="tag">{t(foodSourceLabelKey(entry.sourceType))}</span>
                            {entry.isApprox && (
                              <span className="tag tag-highlight">{t('badge_approx_short')}</span>
                            )}
                          </span>
                        </div>
                      </div>

                      {/* Bottom section: kcal | P | F | C | divider | Repeat (48px) + Delete (48px) */}
                      <div className="diary-metrics-grid diary-row-bottom">
                        <div className="num-col" style={{ fontWeight: 600, fontSize: '0.94rem' }}>
                          {formatNumber(macros.kcal, 0)}
                        </div>
                        <div className="num-col text-xs">{formatNumber(macros.protein)}</div>
                        <div className="num-col text-xs">{formatNumber(macros.fat)}</div>
                        <div className="num-col text-xs">{formatNumber(macros.carbs)}</div>

                        <div
                          className="diary-row-actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="diary-actions-divider" aria-hidden="true" />
                          <button
                            type="button"
                            className="icon-btn icon-btn-48 text-primary"
                            aria-label={t('action_repeat')}
                            title={t('action_repeat')}
                            onClick={() => onRepeatEntry(entry)}
                          >
                            <IconRepeat size={20} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-48"
                            aria-label={t('cd_delete')}
                            title={t('cd_delete')}
                            onClick={() => onDeleteEntry(entry)}
                          >
                            <IconDelete size={20} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}

          <div className="diary-metrics-grid diary-table-footer">
            <div className="num-col">{formatNumber(totals.kcal, 0)}</div>
            <div className="num-col text-sm">{formatNumber(totals.protein)}</div>
            <div className="num-col text-sm">{formatNumber(totals.fat)}</div>
            <div className="num-col text-sm">{formatNumber(totals.carbs)}</div>
            <div className="diary-footer-label">{t('diary_table_total')}</div>
          </div>
        </section>
      )}

      {/* Floating Action Button */}
      <button
        type="button"
        className="fab"
        aria-label={t('cd_add_entry')}
        onClick={() => {
          setActiveMealForAdd(defaultMealTypeForNow());
          setShowAddDialog(true);
        }}
      >
        <IconAdd size={26} />
      </button>

      {/* Date Picker Dialog */}
      {showDatePicker && (
        <Modal
          title={t('tab_diary')}
          onDismiss={() => setShowDatePicker(false)}
          actions={
            <>
              <button
                type="button"
                className="btn btn-text"
                onClick={() => setShowDatePicker(false)}
              >
                {t('btn_cancel')}
              </button>
              <button
                type="button"
                className="btn btn-text"
                onClick={() => {
                  if (dateInputValue) {
                    onDateChange(dateInputValue);
                  }
                  setShowDatePicker(false);
                }}
              >
                {t('btn_ok')}
              </button>
            </>
          }
        >
          <div className="field">
            <div className="field-input-wrap">
              <input
                type="date"
                className="field-input"
                value={dateInputValue}
                onChange={(e) => setDateInputValue(e.target.value)}
              />
            </div>
          </div>
        </Modal>
      )}

      {/* Add Food Menu Dialog */}
      {showAddDialog && (
        <Modal
          title={t('dialog_pick_source_title')}
          onDismiss={() => setShowAddDialog(false)}
          actions={
            <button
              type="button"
              className="btn btn-text"
              onClick={() => setShowAddDialog(false)}
            >
              {t('btn_cancel')}
            </button>
          }
        >
          <div className="chip-row">
            {ALL_MEAL_TYPES.map((meal) => (
              <button
                key={meal}
                type="button"
                className={`chip ${activeMealForAdd === meal ? 'selected' : ''}`}
                onClick={() => setActiveMealForAdd(meal)}
              >
                {t(mealTypeLabelKey(meal))}
              </button>
            ))}
          </div>

          <div className="chip-wrap" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn-tonal"
              onClick={() => {
                setShowAddDialog(false);
                setCreatingEntryDraft(emptyDraft(FoodSource.MANUAL, activeMealForAdd));
              }}
            >
              {t('action_manual_entry')}
            </button>
            <button
              type="button"
              className="btn btn-tonal"
              onClick={() => {
                setShowAddDialog(false);
                setShowInlineSearchDialog(true);
              }}
            >
              <IconSearch size={16} />
              {t('btn_search')}
            </button>
            <button
              type="button"
              className="btn btn-tonal"
              onClick={() => {
                setShowAddDialog(false);
                onOpenAiAnalyze(activeMealForAdd);
              }}
            >
              <IconAi size={16} />
              {t('action_ai_entry')}
            </button>
            <button
              type="button"
              className="btn btn-tonal"
              onClick={() => {
                setShowAddDialog(false);
                onOpenBarcodeScan(activeMealForAdd);
              }}
            >
              <IconBarcode size={16} />
              {t('action_scan_barcode')}
            </button>
            <button
              type="button"
              className="btn btn-tonal"
              onClick={() => {
                setShowAddDialog(false);
                setShowAddActivityDialog(true);
              }}
            >
              <IconActivity size={16} />
              {t('action_add_activity')}
            </button>
            <button
              type="button"
              className="btn btn-outlined"
              onClick={() => {
                setShowAddDialog(false);
                setCopyModalMode({
                  kind: 'yesterday',
                  sourceDateKey: shiftDateKey(selectedDateKey, -1),
                  targetDateKey: selectedDateKey,
                });
              }}
            >
              <IconRepeat size={16} />
              {t('action_same_as_yesterday')}
            </button>
            {customFoods.length > 0 && (
              <button
                type="button"
                className="btn btn-outlined"
                onClick={() => {
                  setShowAddDialog(false);
                  setShowCustomFoodPicker(true);
                }}
              >
                {t('action_from_my_foods')}
              </button>
            )}
            {customDishes.length > 0 && (
              <button
                type="button"
                className="btn btn-outlined"
                onClick={() => {
                  setShowAddDialog(false);
                  setShowCustomDishPicker(true);
                }}
              >
                {t('action_from_my_dishes')}
              </button>
            )}
          </div>

          {favoriteFoods.length > 0 && (
            <>
              <hr className="divider" />
              <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{t('section_favorites')}</div>
              <div className="stack-sm">
                {favoriteFoods.map((item) => (
                  <HistoryFoodRow
                    key={`fav_${item.historyKey}`}
                    item={item}
                    t={t}
                    onToggleFavorite={() => onToggleHistoryFavorite(item)}
                    onSelect={() => {
                      setShowAddDialog(false);
                      setQuickLogItem({
                        cacheKey: item.historyKey,
                        foodName: item.foodName,
                        dbProductName: item.dbProductName,
                        barcode: item.barcode,
                        kcalPer100g: item.kcalPer100g,
                        proteinPer100g: item.proteinPer100g,
                        fatPer100g: item.fatPer100g,
                        carbsPer100g: item.carbsPer100g,
                        sourceType: item.sourceType,
                        initialGrams: item.lastGrams > 0 ? item.lastGrams : 100,
                        initialMealType: activeMealForAdd,
                        portionName: item.portionName ?? '',
                        portionGrams: item.portionGrams ?? null,
                      });
                    }}
                  />
                ))}
              </div>
            </>
          )}

          {uniqueRecentFoods.length > 0 && (
            <>
              <hr className="divider" />
              <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{t('section_recent')}</div>
              <div className="stack-sm">
                {uniqueRecentFoods.map((item) => (
                  <HistoryFoodRow
                    key={`rec_${item.historyKey}`}
                    item={item}
                    t={t}
                    onToggleFavorite={() => onToggleHistoryFavorite(item)}
                    onSelect={() => {
                      setShowAddDialog(false);
                      setQuickLogItem({
                        cacheKey: item.historyKey,
                        foodName: item.foodName,
                        dbProductName: item.dbProductName,
                        barcode: item.barcode,
                        kcalPer100g: item.kcalPer100g,
                        proteinPer100g: item.proteinPer100g,
                        fatPer100g: item.fatPer100g,
                        carbsPer100g: item.carbsPer100g,
                        sourceType: item.sourceType,
                        initialGrams: item.lastGrams > 0 ? item.lastGrams : 100,
                        initialMealType: activeMealForAdd,
                        portionName: item.portionName ?? '',
                        portionGrams: item.portionGrams ?? null,
                      });
                    }}
                  />
                ))}
              </div>
            </>
          )}
        </Modal>
      )}

      {/* Inline Database Search Dialog */}
      {showInlineSearchDialog && (
        <SwapDatabaseFoodDialog
          initialQuery=""
          usdaApiKey={usdaApiKey}
          foodRepository={foodRepository}
          t={t}
          onDismiss={() => setShowInlineSearchDialog(false)}
          onSelect={(chosen) => {
            setShowInlineSearchDialog(false);
            const dbName =
              chosen.sourceType === FoodSource.USDA ||
              chosen.sourceType === FoodSource.OPEN_FOOD_FACTS
                ? chosen.name
                : '';
            setQuickLogItem({
              cacheKey: chosen.cacheKey,
              foodName: chosen.name,
              dbProductName: dbName,
              barcode: chosen.barcode,
              kcalPer100g: chosen.kcalPer100g,
              proteinPer100g: chosen.proteinPer100g,
              fatPer100g: chosen.fatPer100g,
              carbsPer100g: chosen.carbsPer100g,
              sourceType: chosen.sourceType,
              initialGrams: chosen.lastGrams > 0 ? chosen.lastGrams : 100,
              initialMealType: activeMealForAdd,
              portionName: chosen.portionName ?? '',
              portionGrams: chosen.portionGrams ?? null,
              hasDbPortion:
                !chosen.fromCache &&
                Boolean(chosen.portionGrams && chosen.portionGrams > 0) &&
                (chosen.sourceType === FoodSource.USDA ||
                  chosen.sourceType === FoodSource.OPEN_FOOD_FACTS),
            });
          }}
        />
      )}

      {/* Custom Food Picker Dialog */}
      {showCustomFoodPicker && (
        <Modal
          title={t('action_from_my_foods')}
          onDismiss={() => setShowCustomFoodPicker(false)}
          actions={
            <button
              type="button"
              className="btn btn-text"
              onClick={() => setShowCustomFoodPicker(false)}
            >
              {t('btn_cancel')}
            </button>
          }
        >
          <div className="stack-sm">
            {customFoods.map((food) => (
              <button
                key={food.id}
                type="button"
                className="surface-tonal"
                style={{
                  textAlign: 'left',
                  border: 'none',
                  padding: 12,
                  cursor: 'pointer',
                  width: '100%',
                }}
                onClick={() => {
                  setShowCustomFoodPicker(false);
                  setQuickLogItem({
                    cacheKey: `custom:${food.id}`,
                    foodName: food.name,
                    dbProductName: '',
                    barcode: food.barcode,
                    kcalPer100g: food.kcalPer100g,
                    proteinPer100g: food.proteinPer100g,
                    fatPer100g: food.fatPer100g,
                    carbsPer100g: food.carbsPer100g,
                    sourceType: FoodSource.CUSTOM,
                    initialGrams: food.lastGrams > 0 ? food.lastGrams : 100,
                    initialMealType: activeMealForAdd,
                    portionName: food.portionName ?? '',
                    portionGrams: food.portionGrams ?? null,
                  });
                }}
              >
                <div style={{ fontWeight: 600 }}>{food.name}</div>
                <div className="muted text-xs" style={{ marginTop: 2 }}>
                  {t(
                    'food_per_100g_summary',
                    formatNumber(food.kcalPer100g, 0),
                    formatNumber(food.proteinPer100g),
                    formatNumber(food.fatPer100g),
                    formatNumber(food.carbsPer100g),
                  )}
                </div>
              </button>
            ))}
          </div>
        </Modal>
      )}

      {/* Custom Dish Picker Dialog */}
      {showCustomDishPicker && (
        <Modal
          title={t('action_from_my_dishes')}
          onDismiss={() => setShowCustomDishPicker(false)}
          actions={
            <button
              type="button"
              className="btn btn-text"
              onClick={() => setShowCustomDishPicker(false)}
            >
              {t('btn_cancel')}
            </button>
          }
        >
          <div className="stack-sm">
            {customDishes.map((dish) => {
              const per100 = calculateDishPer100g(dish.ingredients, dish.cookedWeightGrams);
              const cand = dishToFoodCandidate(dish);
              return (
                <button
                  key={dish.id}
                  type="button"
                  className="surface-tonal"
                  style={{
                    textAlign: 'left',
                    border: 'none',
                    padding: 12,
                    cursor: 'pointer',
                    width: '100%',
                  }}
                  onClick={() => {
                    setShowCustomDishPicker(false);
                    setQuickLogItem({
                      cacheKey: cand.cacheKey,
                      foodName: cand.name,
                      dbProductName: '',
                      barcode: '',
                      kcalPer100g: cand.kcalPer100g,
                      proteinPer100g: cand.proteinPer100g,
                      fatPer100g: cand.fatPer100g,
                      carbsPer100g: cand.carbsPer100g,
                      sourceType: FoodSource.CUSTOM,
                      initialGrams: cand.lastGrams,
                      initialMealType: activeMealForAdd,
                      portionName: '',
                      portionGrams: null,
                    });
                  }}
                >
                  <div style={{ fontWeight: 600 }}>{dish.name}</div>
                  <div className="muted text-xs" style={{ marginTop: 2 }}>
                    {t(
                      'food_per_100g_summary',
                      formatNumber(per100.kcal, 0),
                      formatNumber(per100.protein),
                      formatNumber(per100.fat),
                      formatNumber(per100.carbs),
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </Modal>
      )}

      {/* Quick Grams Log Dialog */}
      {quickLogItem && (
        <QuickGramsLogDialog
          draft={quickLogItem}
          t={t}
          onDismiss={() => setQuickLogItem(null)}
          onConfirm={(resolved, mealType) => {
            onInsertEntry(
              {
                dateKey: selectedDateKey,
                foodName: quickLogItem.foodName,
                grams: resolved.grams,
                kcalPer100g: quickLogItem.kcalPer100g,
                proteinPer100g: quickLogItem.proteinPer100g,
                fatPer100g: quickLogItem.fatPer100g,
                carbsPer100g: quickLogItem.carbsPer100g,
                sourceType: quickLogItem.sourceType,
                isApprox: false,
                createdAt: Date.now(),
                mealType,
                dbProductName: quickLogItem.dbProductName,
                barcode: quickLogItem.barcode,
                portionName: resolved.portionName,
                portionGrams: resolved.portionGrams,
                portionCount: resolved.portionCount,
              },
              quickLogItem.cacheKey,
            );
            setQuickLogItem(null);
          }}
        />
      )}

      {/* Create Entry Dialog */}
      {creatingEntryDraft && (
        <EntryEditDialog
          title={t('dialog_add_entry_title')}
          initialDraft={creatingEntryDraft}
          foodRepository={foodRepository}
          usdaApiKey={usdaApiKey}
          t={t}
          onDismiss={() => setCreatingEntryDraft(null)}
          onSave={(saved) => {
            onInsertEntry(
              {
                dateKey: selectedDateKey,
                foodName: saved.name,
                grams: saved.grams,
                kcalPer100g: saved.kcal,
                proteinPer100g: saved.protein,
                fatPer100g: saved.fat,
                carbsPer100g: saved.carbs,
                sourceType: saved.sourceType,
                isApprox: saved.isApprox,
                createdAt: Date.now(),
                mealType: saved.mealType,
                dbProductName: saved.dbProductName,
                barcode: saved.barcode,
                portionName: saved.portionName,
                portionGrams: saved.portionGrams,
                portionCount: saved.portionCount,
              },
              saved.cacheKey,
            );
            setCreatingEntryDraft(null);
          }}
        />
      )}

      {/* Edit Entry Dialog */}
      {editingEntry && (
        <EntryEditDialog
          title={t('dialog_edit_entry_title')}
          initialDraft={{
            foodName: editingEntry.foodName,
            grams: formatNumber(editingEntry.grams),
            kcalPer100g: formatNumber(editingEntry.kcalPer100g),
            proteinPer100g: formatNumber(editingEntry.proteinPer100g),
            fatPer100g: formatNumber(editingEntry.fatPer100g),
            carbsPer100g: formatNumber(editingEntry.carbsPer100g),
            sourceType: editingEntry.sourceType,
            isApprox: editingEntry.isApprox,
            mealType: normalizeMealType(editingEntry.mealType),
            dbProductName: editingEntry.dbProductName,
            cacheKey: '',
            barcode: editingEntry.barcode,
            portionName: editingEntry.portionName ?? '',
            portionGrams: editingEntry.portionGrams ?? null,
            portionCount: editingEntry.portionCount ?? null,
          }}
          foodRepository={foodRepository}
          usdaApiKey={usdaApiKey}
          t={t}
          onDismiss={() => setEditingEntry(null)}
          onRepeat={() => {
            onRepeatEntry(editingEntry);
            setEditingEntry(null);
          }}
          onDelete={() => {
            onDeleteEntry(editingEntry);
            setEditingEntry(null);
          }}
          onSave={(saved) => {
            onUpdateEntry({
              ...editingEntry,
              foodName: saved.name,
              grams: saved.grams,
              kcalPer100g: saved.kcal,
              proteinPer100g: saved.protein,
              fatPer100g: saved.fat,
              carbsPer100g: saved.carbs,
              sourceType: saved.sourceType,
              isApprox: saved.isApprox,
              mealType: saved.mealType,
              dbProductName: saved.dbProductName,
              barcode: saved.barcode,
              portionName: saved.portionName,
              portionGrams: saved.portionGrams,
              portionCount: saved.portionCount,
            });
            setEditingEntry(null);
          }}
        />
      )}

      {/* Add Activity Dialog */}
      {showAddActivityDialog && (
        <ActivityDialog
          initialEntry={null}
          latestWeightKg={latestWeightKg}
          t={t}
          onDismiss={() => setShowAddActivityDialog(false)}
          onSave={(payload: ActivitySavedPayload) => {
            onInsertActivity({
              dateKey: selectedDateKey,
              activityType: payload.activityType,
              durationMinutes: payload.durationMinutes,
              kcalBurned: payload.kcalBurned,
              isApprox: payload.isApprox,
              createdAt: Date.now(),
            });
            setShowAddActivityDialog(false);
          }}
        />
      )}

      {/* Edit Activity Dialog */}
      {editingActivity && (
        <ActivityDialog
          initialEntry={editingActivity}
          latestWeightKg={latestWeightKg}
          t={t}
          onDismiss={() => setEditingActivity(null)}
          onSave={(payload: ActivitySavedPayload) => {
            onUpdateActivity({
              ...editingActivity,
              activityType: payload.activityType,
              durationMinutes: payload.durationMinutes,
              kcalBurned: payload.kcalBurned,
              isApprox: payload.isApprox,
            });
            setEditingActivity(null);
          }}
          onDelete={() => {
            onDeleteActivity(editingActivity);
            setEditingActivity(null);
          }}
        />
      )}

      {/* Copy Meals / Same as Yesterday Modal */}
      {copyModalMode && (
        <CopyMealsModal
          mode={copyModalMode}
          language={language}
          t={t}
          loadEntriesForDate={onLoadEntriesForDate}
          onDismiss={() => setCopyModalMode(null)}
          onConfirmCopy={(targetDate, toInsert) => {
            onCopyEntriesToDate(targetDate, toInsert);
            setCopyModalMode(null);
          }}
        />
      )}
    </div>
  );
};

const HistoryFoodRow: React.FC<{
  item: FoodHistory;
  t: Translator;
  onToggleFavorite: () => void;
  onSelect: () => void;
}> = ({ item, t, onToggleFavorite, onSelect }) => (
  <div
    className="surface-tonal row"
    style={{ padding: '8px 6px 8px 10px', cursor: 'pointer' }}
    role="button"
    tabIndex={0}
    onClick={onSelect}
    onKeyDown={(e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelect();
      }
    }}
  >
    <div style={{ flex: 1, minWidth: 0 }}>
      <div className="truncate" style={{ fontWeight: 600, fontSize: '0.9rem' }}>
        {item.foodName}
      </div>
      <div className="muted text-xs truncate">
        {formatNumber(item.lastGrams)} {t('unit_grams')} · {formatNumber(item.kcalPer100g, 0)}{' '}
        {t('unit_kcal')} / 100 {t('unit_grams')}
      </div>
    </div>
    <button
      type="button"
      className={`icon-btn icon-btn-sm ${item.isFavorite ? 'text-primary' : ''}`}
      aria-label={t('cd_favorite')}
      onClick={(e) => {
        e.stopPropagation();
        onToggleFavorite();
      }}
    >
      {item.isFavorite ? <IconStar size={18} /> : <IconStarOutline size={18} />}
    </button>
  </div>
);

const QuickGramsLogDialog: React.FC<{
  draft: QuickLogDraft;
  t: Translator;
  onDismiss: () => void;
  onConfirm: (resolved: ResolvedPortionAmount, mealType: MealTypeValue) => void;
}> = ({ draft, t, onDismiss, onConfirm }) => {
  const hasInitialPortion = Boolean(draft.portionGrams && draft.portionGrams > 0);
  const [usePortionMode, setUsePortionMode] = useState(false);
  const [gramsText, setGramsText] = useState(formatNumber(draft.initialGrams));
  const [portionCountText, setPortionCountText] = useState('1');
  const [portionGramsText, setPortionGramsText] = useState(
    hasInitialPortion && draft.portionGrams ? formatNumber(draft.portionGrams) : '',
  );
  const [mealType, setMealType] = useState<MealTypeValue>(normalizeMealType(draft.initialMealType));
  const [errorText, setErrorText] = useState<string | null>(null);

  const resolved = resolvePortionAmount({
    usePortionMode,
    gramsText,
    portionCountText,
    portionGramsText,
    preservedPortionName: draft.portionName,
  });
  const parsedGrams = resolved?.grams ?? 0;
  const preview = calculateMacros(
    parsedGrams,
    draft.kcalPer100g,
    draft.proteinPer100g,
    draft.fatPer100g,
    draft.carbsPer100g,
  );

  const handleConfirm = () => {
    if (!resolved) {
      setErrorText(usePortionMode ? t('portion_error_invalid') : t('error_invalid_numbers'));
    } else {
      onConfirm(resolved, mealType);
    }
  };

  return (
    <Modal
      title={t('dialog_log_custom_food_title', draft.foodName)}
      onDismiss={onDismiss}
      actions={
        <>
          <button type="button" className="btn btn-text" onClick={onDismiss}>
            {t('btn_cancel')}
          </button>
          <button type="button" className="btn btn-text" onClick={handleConfirm}>
            {t('btn_add')}
          </button>
        </>
      }
    >
      <div className="chip-row">
        {ALL_MEAL_TYPES.map((meal) => (
          <button
            key={meal}
            type="button"
            className={`chip ${mealType === meal ? 'selected' : ''}`}
            onClick={() => setMealType(meal)}
          >
            {t(mealTypeLabelKey(meal))}
          </button>
        ))}
      </div>

      {draft.dbProductName.trim() &&
        draft.dbProductName.trim().toLowerCase() !== draft.foodName.trim().toLowerCase() && (
          <div className="text-primary text-xs">
            {t('entry_db_name_label', draft.dbProductName)}
          </div>
        )}

      <PortionAmountInput
        usePortionMode={usePortionMode}
        onUsePortionModeChange={(next) => {
          setUsePortionMode(next);
          setErrorText(null);
        }}
        gramsText={gramsText}
        onGramsTextChange={(next) => {
          setGramsText(next);
          setErrorText(null);
        }}
        portionCountText={portionCountText}
        onPortionCountTextChange={(next) => {
          setPortionCountText(next);
          setErrorText(null);
        }}
        portionGramsText={portionGramsText}
        onPortionGramsTextChange={(next) => {
          setPortionGramsText(next);
          setErrorText(null);
        }}
        hadInitialPortion={hasInitialPortion}
        hasDbPortion={Boolean(draft.hasDbPortion)}
        autoFocusGrams
        t={t}
      />

      <div className="banner-info">
        <div className="text-xs" style={{ fontWeight: 600 }}>
          {t('preview_calculated_title', formatNumber(parsedGrams))}
        </div>
        <div style={{ fontWeight: 700, marginTop: 2 }}>
          {formatNumber(preview.kcal, 0)} {t('unit_kcal')} • {t('macro_protein_short')}{' '}
          {formatNumber(preview.protein)} • {t('macro_fat_short')} {formatNumber(preview.fat)} •{' '}
          {t('macro_carbs_short')} {formatNumber(preview.carbs)}
        </div>
      </div>

      {errorText && <div className="field-error">{errorText}</div>}
    </Modal>
  );
};

interface SavedEntryPayload {
  name: string;
  grams: number;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  sourceType: string;
  isApprox: boolean;
  mealType: MealTypeValue;
  dbProductName: string;
  cacheKey: string;
  barcode: string;
  portionName: string;
  portionGrams: number | null;
  portionCount: number | null;
}

const EntryEditDialog: React.FC<{
  title: string;
  initialDraft: EntryDraft;
  foodRepository: FoodRepository;
  usdaApiKey: string;
  t: Translator;
  onDismiss: () => void;
  onRepeat?: () => void;
  onDelete?: () => void;
  onSave: (payload: SavedEntryPayload) => void;
}> = ({
  title,
  initialDraft,
  foodRepository,
  usdaApiKey,
  t,
  onDismiss,
  onRepeat,
  onDelete,
  onSave,
}) => {
  const hasInitialPortion = Boolean(initialDraft.portionGrams && initialDraft.portionGrams > 0);
  const startInPortionMode = Boolean(
    hasInitialPortion && initialDraft.portionCount && initialDraft.portionCount > 0,
  );

  const [name, setName] = useState(initialDraft.foodName);
  const [usePortionMode, setUsePortionMode] = useState(startInPortionMode);
  const [gramsText, setGramsText] = useState(initialDraft.grams);
  const [portionCountText, setPortionCountText] = useState(
    initialDraft.portionCount && initialDraft.portionCount > 0
      ? formatNumber(initialDraft.portionCount)
      : '1',
  );
  const [portionGramsText, setPortionGramsText] = useState(
    hasInitialPortion && initialDraft.portionGrams ? formatNumber(initialDraft.portionGrams) : '',
  );
  const [preservedPortionName, setPreservedPortionName] = useState(initialDraft.portionName);
  const [hasDbPortion, setHasDbPortion] = useState(false);

  const [kcalText, setKcalText] = useState(initialDraft.kcalPer100g);
  const [proteinText, setProteinText] = useState(initialDraft.proteinPer100g);
  const [fatText, setFatText] = useState(initialDraft.fatPer100g);
  const [carbsText, setCarbsText] = useState(initialDraft.carbsPer100g);
  const [sourceType, setSourceType] = useState(initialDraft.sourceType);
  const [isApprox, setIsApprox] = useState(initialDraft.isApprox);
  const [mealType, setMealType] = useState<MealTypeValue>(normalizeMealType(initialDraft.mealType));
  const [dbProductName, setDbProductName] = useState(initialDraft.dbProductName);
  const [cacheKey, setCacheKey] = useState(initialDraft.cacheKey);
  const [barcode, setBarcode] = useState(initialDraft.barcode);
  const [showReplaceDialog, setShowReplaceDialog] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const resolvedAmount = resolvePortionAmount({
    usePortionMode,
    gramsText,
    portionCountText,
    portionGramsText,
    preservedPortionName,
  });
  const parsedGrams = resolvedAmount?.grams ?? 0;
  const previewTotals = calculateMacros(
    parsedGrams,
    parseNonNegativeDouble(kcalText) ?? 0,
    parseNonNegativeDouble(proteinText) ?? 0,
    parseNonNegativeDouble(fatText) ?? 0,
    parseNonNegativeDouble(carbsText) ?? 0,
  );

  const handleSave = () => {
    const trimmedName = name.trim();
    const k = parseNonNegativeDouble(kcalText);
    const p = proteinText.trim() === '' ? 0 : parseNonNegativeDouble(proteinText);
    const f = fatText.trim() === '' ? 0 : parseNonNegativeDouble(fatText);
    const c = carbsText.trim() === '' ? 0 : parseNonNegativeDouble(carbsText);
    if (!resolvedAmount) {
      setErrorText(usePortionMode ? t('portion_error_invalid') : t('error_invalid_numbers'));
      return;
    }
    if (!trimmedName || k === null || p === null || f === null || c === null) {
      setErrorText(t('error_invalid_numbers'));
      return;
    }
    onSave({
      name: trimmedName,
      grams: resolvedAmount.grams,
      kcal: k,
      protein: p,
      fat: f,
      carbs: c,
      sourceType,
      isApprox,
      mealType,
      dbProductName,
      cacheKey,
      barcode,
      portionName: resolvedAmount.portionName,
      portionGrams: resolvedAmount.portionGrams,
      portionCount: resolvedAmount.portionCount,
    });
  };

  return (
    <>
      <Modal
        title={title}
        onDismiss={onDismiss}
        actions={
          <>
            <button type="button" className="btn btn-text" onClick={onDismiss}>
              {t('btn_cancel')}
            </button>
            <button type="button" className="btn btn-text" onClick={handleSave}>
              {t('btn_save')}
            </button>
          </>
        }
      >
        <div className="chip-row">
          {ALL_MEAL_TYPES.map((meal) => (
            <button
              key={meal}
              type="button"
              className={`chip ${mealType === meal ? 'selected' : ''}`}
              onClick={() => setMealType(meal)}
            >
              {t(mealTypeLabelKey(meal))}
            </button>
          ))}
        </div>

        {dbProductName.trim() && (
          <div className="text-primary text-xs">{t('entry_db_name_label', dbProductName)}</div>
        )}

        <label className="field">
          <span className="field-label">{t('label_food_name_required')}</span>
          <div className="field-input-wrap">
            <input
              type="text"
              className="field-input"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setErrorText(null);
              }}
            />
          </div>
        </label>

        <button
          type="button"
          className="btn btn-outlined btn-full"
          onClick={() => setShowReplaceDialog(true)}
        >
          {t('action_replace_product')}
        </button>

        <PortionAmountInput
          usePortionMode={usePortionMode}
          onUsePortionModeChange={(next) => {
            setUsePortionMode(next);
            setErrorText(null);
          }}
          gramsText={gramsText}
          onGramsTextChange={(next) => {
            setGramsText(next);
            setErrorText(null);
          }}
          portionCountText={portionCountText}
          onPortionCountTextChange={(next) => {
            setPortionCountText(next);
            setErrorText(null);
          }}
          portionGramsText={portionGramsText}
          onPortionGramsTextChange={(next) => {
            setPortionGramsText(next);
            setErrorText(null);
          }}
          hadInitialPortion={hasInitialPortion}
          hasDbPortion={hasDbPortion}
          t={t}
        />

        <label className="field">
          <span className="field-label">{t('label_kcal_100g_required')}</span>
          <div className="field-input-wrap">
            <input
              type="text"
              inputMode="decimal"
              className="field-input"
              value={kcalText}
              onChange={(e) => {
                setKcalText(e.target.value);
                setErrorText(null);
              }}
            />
          </div>
        </label>

        <div className="grid-3">
          <label className="field">
            <span className="field-label">{t('macro_protein_short')}</span>
            <div className="field-input-wrap">
              <input
                type="text"
                inputMode="decimal"
                className="field-input"
                value={proteinText}
                onChange={(e) => {
                  setProteinText(e.target.value);
                  setErrorText(null);
                }}
              />
            </div>
          </label>
          <label className="field">
            <span className="field-label">{t('macro_fat_short')}</span>
            <div className="field-input-wrap">
              <input
                type="text"
                inputMode="decimal"
                className="field-input"
                value={fatText}
                onChange={(e) => {
                  setFatText(e.target.value);
                  setErrorText(null);
                }}
              />
            </div>
          </label>
          <label className="field">
            <span className="field-label">{t('macro_carbs_short')}</span>
            <div className="field-input-wrap">
              <input
                type="text"
                inputMode="decimal"
                className="field-input"
                value={carbsText}
                onChange={(e) => {
                  setCarbsText(e.target.value);
                  setErrorText(null);
                }}
              />
            </div>
          </label>
        </div>

        <div className="banner-info">
          <div className="text-xs" style={{ fontWeight: 600 }}>
            {t('preview_calculated_title', formatNumber(parsedGrams))}
          </div>
          <div style={{ fontWeight: 700, marginTop: 2 }}>
            {formatNumber(previewTotals.kcal, 0)} {t('unit_kcal')} • {t('macro_protein_short')}{' '}
            {formatNumber(previewTotals.protein)} • {t('macro_fat_short')}{' '}
            {formatNumber(previewTotals.fat)} • {t('macro_carbs_short')}{' '}
            {formatNumber(previewTotals.carbs)}
          </div>
          <div className="muted text-xs" style={{ marginTop: 2 }}>
            {t('preview_formula_hint')}
          </div>
        </div>

        {(onRepeat || onDelete) && (
          <div className="row-between">
            {onRepeat ? (
              <button type="button" className="btn btn-text" onClick={onRepeat}>
                <IconRepeat size={16} />
                {t('action_repeat')}
              </button>
            ) : (
              <span />
            )}
            {onDelete && (
              <button type="button" className="btn btn-text btn-danger" onClick={onDelete}>
                <IconDelete size={16} />
                {t('btn_delete')}
              </button>
            )}
          </div>
        )}

        {errorText && <div className="field-error">{errorText}</div>}
      </Modal>

      {showReplaceDialog && (
        <SwapDatabaseFoodDialog
          initialQuery={name.trim()}
          usdaApiKey={usdaApiKey}
          foodRepository={foodRepository}
          t={t}
          onDismiss={() => setShowReplaceDialog(false)}
          onSelect={(chosen) => {
            setName(chosen.name);
            setKcalText(formatNumber(chosen.kcalPer100g));
            setProteinText(formatNumber(chosen.proteinPer100g));
            setFatText(formatNumber(chosen.fatPer100g));
            setCarbsText(formatNumber(chosen.carbsPer100g));
            setSourceType(chosen.sourceType);
            setIsApprox(false);
            setDbProductName(
              chosen.sourceType === FoodSource.USDA ||
                chosen.sourceType === FoodSource.OPEN_FOOD_FACTS
                ? chosen.name
                : '',
            );
            setCacheKey(chosen.cacheKey);
            setBarcode(chosen.barcode);
            if (chosen.portionGrams && chosen.portionGrams > 0) {
              setPortionGramsText(formatNumber(chosen.portionGrams));
              setPreservedPortionName(chosen.portionName ?? '');
              setHasDbPortion(
                !chosen.fromCache &&
                  (chosen.sourceType === FoodSource.USDA ||
                    chosen.sourceType === FoodSource.OPEN_FOOD_FACTS),
              );
            }
            setErrorText(null);
            setShowReplaceDialog(false);
          }}
        />
      )}
    </>
  );
};
