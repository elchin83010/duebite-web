import React, { useEffect, useMemo, useState } from 'react';
import { Modal } from '../../components/Modal';
import { classifyCopyItems } from '../../domain/copyUtils';
import {
  calculateEntryMacros,
  formatDateDisplay,
  formatNumber,
  shiftDateKey,
  todayDateKey,
} from '../../domain/nutritionCalculator';
import {
  ALL_MEAL_TYPES,
  mealTypeLabelKey,
  type DiaryEntry,
  type MealTypeValue,
} from '../../domain/types';
import type { Translator } from '../../i18n/locale';
import type { SupportedLanguage } from '../../i18n/strings';

export type CopyModalMode =
  | { kind: 'yesterday'; sourceDateKey: string; targetDateKey: string }
  | { kind: 'meal'; sourceDateKey: string; mealType: MealTypeValue; sourceEntries: DiaryEntry[] };

interface CopyMealsModalProps {
  mode: CopyModalMode;
  language: SupportedLanguage;
  t: Translator;
  loadEntriesForDate: (dateKey: string) => Promise<DiaryEntry[]>;
  onDismiss: () => void;
  onConfirmCopy: (targetDateKey: string, entriesToInsert: DiaryEntry[]) => void;
}

export const CopyMealsModal: React.FC<CopyMealsModalProps> = ({
  mode,
  language,
  t,
  loadEntriesForDate,
  onDismiss,
  onConfirmCopy,
}) => {
  const defaultTargetDate =
    mode.kind === 'yesterday'
      ? mode.targetDateKey
      : mode.sourceDateKey === todayDateKey()
        ? shiftDateKey(mode.sourceDateKey, 1)
        : todayDateKey();

  const [targetDateKey, setTargetDateKey] = useState(defaultTargetDate);
  const [targetMealType, setTargetMealType] = useState<MealTypeValue>(
    mode.kind === 'meal' ? mode.mealType : 'BREAKFAST',
  );
  const [sourceEntries, setSourceEntries] = useState<DiaryEntry[]>(
    mode.kind === 'meal' ? mode.sourceEntries : [],
  );
  const [existingTargetEntries, setExistingTargetEntries] = useState<DiaryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());

  // Load source entries for "yesterday" mode
  useEffect(() => {
    let active = true;
    const load = async () => {
      setIsLoading(true);
      try {
        const [src, target] = await Promise.all([
          mode.kind === 'yesterday'
            ? loadEntriesForDate(mode.sourceDateKey)
            : Promise.resolve(mode.sourceEntries),
          loadEntriesForDate(targetDateKey),
        ]);
        if (!active) return;
        setSourceEntries(src);
        setExistingTargetEntries(target);
      } finally {
        if (active) setIsLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [mode, targetDateKey, loadEntriesForDate]);

  const classified = useMemo(
    () =>
      classifyCopyItems(
        sourceEntries,
        existingTargetEntries,
        mode.kind === 'meal' ? targetMealType : undefined,
      ),
    [sourceEntries, existingTargetEntries, mode.kind, targetMealType],
  );

  // Auto-select only non-duplicate items whenever source/target/meal changes
  useEffect(() => {
    const initial = new Set<number>();
    classified.forEach((item, idx) => {
      if (!item.isDuplicate) {
        initial.add(idx);
      }
    });
    setSelectedIndices(initial);
  }, [classified]);

  const hasDuplicates = classified.some((item) => item.isDuplicate);

  const selectedTotals = useMemo(() => {
    let kcal = 0;
    let protein = 0;
    classified.forEach((item, idx) => {
      if (!selectedIndices.has(idx)) return;
      const m = calculateEntryMacros(item.source);
      kcal += m.kcal;
      protein += m.protein;
    });
    return { kcal, protein };
  }, [classified, selectedIndices]);

  const toggleIndex = (idx: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  };

  const handleConfirm = () => {
    const now = Date.now();
    const toInsert: DiaryEntry[] = [];
    classified.forEach((item, idx) => {
      if (!selectedIndices.has(idx)) return;
      toInsert.push({
        ...item.source,
        id: undefined,
        dateKey: targetDateKey,
        mealType: item.targetMealType,
        createdAt: now + idx,
      });
    });
    if (toInsert.length === 0) return;
    onConfirmCopy(targetDateKey, toInsert);
  };

  const title =
    mode.kind === 'yesterday'
      ? t('copy_yesterday_title')
      : t('copy_meal_title', t(mealTypeLabelKey(mode.mealType)));

  return (
    <Modal
      title={title}
      onDismiss={onDismiss}
      actions={
        <>
          <button type="button" className="btn btn-text" onClick={onDismiss}>
            {t('btn_cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isLoading || selectedIndices.size === 0}
            onClick={handleConfirm}
          >
            {t('copy_btn_confirm', selectedIndices.size)}
          </button>
        </>
      }
    >
      {mode.kind === 'meal' && (
        <>
          <label className="field">
            <span className="field-label">{t('copy_target_date')}</span>
            <div className="field-input-wrap">
              <input
                type="date"
                className="field-input"
                value={targetDateKey}
                onChange={(e) => {
                  if (e.target.value) setTargetDateKey(e.target.value);
                }}
              />
            </div>
          </label>
          <div className="chip-row">
            {ALL_MEAL_TYPES.map((meal) => (
              <button
                key={meal}
                type="button"
                className={`chip ${targetMealType === meal ? 'selected' : ''}`}
                onClick={() => setTargetMealType(meal)}
              >
                {t(mealTypeLabelKey(meal))}
              </button>
            ))}
          </div>
        </>
      )}

      {isLoading ? (
        <div className="row" style={{ justifyContent: 'center', padding: '16px 0' }}>
          <span className="spinner" />
        </div>
      ) : classified.length === 0 ? (
        <div className="card-subtle muted text-sm" style={{ padding: 14 }}>
          {t('copy_yesterday_empty', formatDateDisplay(mode.sourceDateKey, language))}
        </div>
      ) : (
        <div className="stack-sm">
          {hasDuplicates && (
            <div className="banner-warning" data-testid="copy-duplicates-notice">
              {t('copy_duplicates_notice')}
            </div>
          )}

          {classified.map((item, idx) => {
            const m = calculateEntryMacros(item.source);
            const checked = selectedIndices.has(idx);
            return (
              <label
                key={item.source.id ?? `${item.source.foodName}_${idx}`}
                className="surface-tonal row"
                style={{ padding: '8px 10px', cursor: 'pointer', alignItems: 'flex-start' }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleIndex(idx)}
                  style={{ marginTop: 4, width: 18, height: 18, accentColor: 'var(--md-primary)' }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{item.source.foodName}</div>
                  <div className="chip-wrap" style={{ gap: 4, marginTop: 2 }}>
                    <span className="tag tag-secondary">{t(mealTypeLabelKey(item.targetMealType))}</span>
                    <span className="muted text-xs">
                      {formatNumber(item.source.grams)} {t('unit_grams')} •{' '}
                      {formatNumber(m.kcal, 0)} {t('unit_kcal')} • {t('macro_protein_short')}{' '}
                      {formatNumber(m.protein)}
                    </span>
                    {item.isDuplicate && (
                      <span className="tag tag-highlight">{t('copy_duplicate_badge')}</span>
                    )}
                  </div>
                </div>
              </label>
            );
          })}

          <div className="banner-info">
            <strong>
              {t('diary_table_total')}: {formatNumber(selectedTotals.kcal, 0)} {t('unit_kcal')} •{' '}
              {t('macro_protein_full')} {formatNumber(selectedTotals.protein)} {t('unit_grams')}
            </strong>
          </div>
        </div>
      )}
    </Modal>
  );
};
