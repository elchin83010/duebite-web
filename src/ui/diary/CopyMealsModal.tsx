import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '../../components/Modal';
import { classifyCopyItems } from '../../domain/copyUtils';
import {
  calculateGramsFromPortions,
  calculateMacros,
  formatDateDisplay,
  formatNumber,
  parsePortionCount,
  parsePortionGrams,
  parsePositiveGrams,
  shiftDateKey,
  todayDateKey,
} from '../../domain/nutritionCalculator';
import {
  ALL_MEAL_TYPES,
  mealTypeLabelKey,
  normalizeMealType,
  type DiaryEntry,
  type MealTypeValue,
} from '../../domain/types';
import type { Translator } from '../../i18n/locale';
import type { SupportedLanguage } from '../../i18n/strings';

export type CopyModalMode =
  | { kind: 'yesterday'; sourceDateKey: string; targetDateKey: string }
  | {
      kind: 'meal';
      sourceDateKey: string;
      mealType: MealTypeValue;
      sourceEntries: DiaryEntry[];
      targetDateKey?: string;
    }
  | {
      kind: 'to_today';
      sourceDateKey: string;
      targetDateKey: string;
      sourceEntries: DiaryEntry[];
      defaultMealType?: MealTypeValue;
    };

interface EditableCopyAmount {
  usePortionMode: boolean;
  gramsText: string;
  portionCountText: string;
  portionGramsText: string;
  mealType: MealTypeValue;
}

interface CopyMealsModalProps {
  mode: CopyModalMode;
  language: SupportedLanguage;
  t: Translator;
  loadEntriesForDate: (dateKey: string) => Promise<DiaryEntry[]>;
  onDismiss: () => void;
  onConfirmCopy: (targetDateKey: string, entriesToInsert: DiaryEntry[]) => Promise<void> | void;
}

function resolveEditableGrams(item: EditableCopyAmount): number | null {
  if (item.usePortionMode) {
    const count = parsePortionCount(item.portionCountText);
    const pGrams = parsePortionGrams(item.portionGramsText);
    if (count === null || pGrams === null) return null;
    return calculateGramsFromPortions(count, pGrams);
  }
  return parsePositiveGrams(item.gramsText);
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
      : mode.kind === 'to_today'
        ? mode.targetDateKey
        : mode.targetDateKey ??
          (mode.sourceDateKey === todayDateKey()
            ? shiftDateKey(mode.sourceDateKey, 1)
            : todayDateKey());

  const [targetDateKey, setTargetDateKey] = useState(defaultTargetDate);
  const [targetMealType, setTargetMealType] = useState<MealTypeValue>(
    mode.kind === 'meal'
      ? mode.mealType
      : mode.kind === 'to_today' && mode.defaultMealType
        ? mode.defaultMealType
        : 'BREAKFAST',
  );
  const [sourceEntries, setSourceEntries] = useState<DiaryEntry[]>(
    mode.kind === 'yesterday' ? [] : mode.sourceEntries,
  );
  const [existingTargetEntries, setExistingTargetEntries] = useState<DiaryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [editsByIdx, setEditsByIdx] = useState<Record<number, EditableCopyAmount>>({});
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitGuardRef = useRef(false);

  // Load source entries (for "yesterday") and existing target entries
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

  // Initialize editable amounts whenever sourceEntries change
  useEffect(() => {
    const next: Record<number, EditableCopyAmount> = {};
    sourceEntries.forEach((entry, idx) => {
      const hasPortion = Boolean(
        entry.portionGrams && entry.portionGrams > 0 && entry.portionCount && entry.portionCount > 0,
      );
      next[idx] = {
        usePortionMode: hasPortion,
        gramsText: formatNumber(entry.grams),
        portionCountText: entry.portionCount && entry.portionCount > 0 ? formatNumber(entry.portionCount) : '1',
        portionGramsText: entry.portionGrams && entry.portionGrams > 0 ? formatNumber(entry.portionGrams) : '',
        mealType:
          mode.kind === 'meal'
            ? targetMealType
            : mode.kind === 'to_today' && mode.defaultMealType
              ? mode.defaultMealType
              : normalizeMealType(entry.mealType),
      };
    });
    setEditsByIdx(next);
  }, [sourceEntries, mode.kind]);

  // Sync targetMealType across items when changed in meal or to_today mode
  const handleTargetMealChange = (meal: MealTypeValue) => {
    setTargetMealType(meal);
    setEditsByIdx((prev) => {
      const next: Record<number, EditableCopyAmount> = {};
      for (const [k, v] of Object.entries(prev)) {
        next[Number(k)] = { ...v, mealType: meal };
      }
      return next;
    });
  };

  // Build effective source entries reflecting user's edited grams/meal for duplicate classification
  const effectiveSourceEntries = useMemo(() => {
    return sourceEntries.map((entry, idx) => {
      const edit = editsByIdx[idx];
      if (!edit) return entry;
      const g = resolveEditableGrams(edit) ?? entry.grams;
      return {
        ...entry,
        grams: g,
        mealType: edit.mealType,
      };
    });
  }, [sourceEntries, editsByIdx]);

  const classified = useMemo(
    () =>
      classifyCopyItems(
        effectiveSourceEntries,
        existingTargetEntries,
        mode.kind === 'meal' ? targetMealType : undefined,
      ),
    [effectiveSourceEntries, existingTargetEntries, mode.kind, targetMealType],
  );

  // Auto-select non-duplicate items on initial load / source/target date change
  const initialSelectionKey = `${mode.kind}|${mode.sourceDateKey}|${targetDateKey}|${sourceEntries.length}|${existingTargetEntries.length}`;
  useEffect(() => {
    const initial = new Set<number>();
    classified.forEach((item, idx) => {
      if (!item.isDuplicate) {
        initial.add(idx);
      }
    });
    setSelectedIndices(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSelectionKey]);

  const hasDuplicates = classified.some((item) => item.isDuplicate);

  const selectedTotals = useMemo(() => {
    let kcal = 0;
    let protein = 0;
    classified.forEach((item, idx) => {
      if (!selectedIndices.has(idx)) return;
      const edit = editsByIdx[idx];
      const grams = edit ? resolveEditableGrams(edit) ?? 0 : item.source.grams;
      const m = calculateMacros(
        grams,
        item.source.kcalPer100g,
        item.source.proteinPer100g,
        item.source.fatPer100g,
        item.source.carbsPer100g,
      );
      kcal += m.kcal;
      protein += m.protein;
    });
    return { kcal, protein };
  }, [classified, selectedIndices, editsByIdx]);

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

  const updateEdit = (idx: number, patch: Partial<EditableCopyAmount>) => {
    setErrorText(null);
    setEditsByIdx((prev) => ({
      ...prev,
      [idx]: {
        ...(prev[idx] ?? {
          usePortionMode: false,
          gramsText: formatNumber(sourceEntries[idx]?.grams ?? 100),
          portionCountText: '1',
          portionGramsText: '',
          mealType: targetMealType,
        }),
        ...patch,
      },
    }));
  };

  const handleConfirm = async () => {
    if (submitGuardRef.current || isSubmitting) return;
    const now = Date.now();
    const toInsert: DiaryEntry[] = [];

    for (let idx = 0; idx < classified.length; idx++) {
      if (!selectedIndices.has(idx)) continue;
      const item = classified[idx];
      const edit = editsByIdx[idx];
      let resolvedGrams = item.source.grams;
      let portionCount: number | null = item.source.portionCount ?? null;
      let portionGrams: number | null = item.source.portionGrams ?? null;

      if (edit) {
        const g = resolveEditableGrams(edit);
        if (g === null) {
          setErrorText(
            edit.usePortionMode ? t('portion_error_invalid') : t('error_invalid_numbers'),
          );
          return;
        }
        resolvedGrams = g;
        if (edit.usePortionMode) {
          portionCount = parsePortionCount(edit.portionCountText);
          portionGrams = parsePortionGrams(edit.portionGramsText);
        } else {
          portionCount = null;
          portionGrams = parsePortionGrams(edit.portionGramsText) ?? portionGrams;
        }
      }

      toInsert.push({
        ...sourceEntries[idx],
        id: undefined,
        dateKey: targetDateKey,
        grams: resolvedGrams,
        portionCount,
        portionGrams,
        mealType: edit ? edit.mealType : item.targetMealType,
        createdAt: now + idx,
      });
    }

    if (toInsert.length === 0) return;
    submitGuardRef.current = true;
    setIsSubmitting(true);
    try {
      await onConfirmCopy(targetDateKey, toInsert);
    } finally {
      submitGuardRef.current = false;
      setIsSubmitting(false);
    }
  };

  const title =
    mode.kind === 'yesterday'
      ? t('copy_yesterday_title')
      : mode.kind === 'to_today'
        ? t('copy_to_today_title')
        : t('copy_meal_title', t(mealTypeLabelKey(mode.mealType)));

  const pieceUnit = t('unit_pieces_short');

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
            disabled={isLoading || isSubmitting || selectedIndices.size === 0}
            onClick={() => void handleConfirm()}
          >
            {t('copy_btn_confirm', selectedIndices.size)}
          </button>
        </>
      }
    >
      {mode.kind === 'meal' && (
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
      )}

      {(mode.kind === 'meal' || mode.kind === 'to_today') && (
        <div className="chip-row">
          {ALL_MEAL_TYPES.map((meal) => (
            <button
              key={meal}
              type="button"
              className={`chip ${targetMealType === meal ? 'selected' : ''}`}
              onClick={() => handleTargetMealChange(meal)}
            >
              {t(mealTypeLabelKey(meal))}
            </button>
          ))}
        </div>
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
            const orig = sourceEntries[idx];
            const edit = editsByIdx[idx];
            const grams = edit ? resolveEditableGrams(edit) ?? 0 : item.source.grams;
            const m = calculateMacros(
              grams,
              orig.kcalPer100g,
              orig.proteinPer100g,
              orig.fatPer100g,
              orig.carbsPer100g,
            );
            const checked = selectedIndices.has(idx);
            const canEdit = mode.kind === 'to_today' || mode.kind === 'meal';

            return (
              <div
                key={orig.id ?? `${orig.foodName}_${idx}`}
                className="surface-tonal stack-sm"
                style={{ padding: '8px 10px' }}
              >
                <label
                  className="row"
                  style={{ cursor: 'pointer', alignItems: 'flex-start' }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleIndex(idx)}
                    style={{ marginTop: 4, width: 18, height: 18, accentColor: 'var(--md-primary)' }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{orig.foodName}</div>
                    <div className="chip-wrap" style={{ gap: 4, marginTop: 2 }}>
                      <span className="tag tag-secondary">
                        {t(mealTypeLabelKey(edit?.mealType ?? item.targetMealType))}
                      </span>
                      <span className="muted text-xs">
                        {formatNumber(grams)} {t('unit_grams')} •{' '}
                        {formatNumber(m.kcal, 0)} {t('unit_kcal')} • {t('macro_protein_short')}{' '}
                        {formatNumber(m.protein)}
                      </span>
                      {item.isDuplicate && (
                        <span className="tag tag-highlight">{t('copy_duplicate_badge')}</span>
                      )}
                    </div>
                  </div>
                </label>

                {canEdit && checked && edit && (
                  <div className="copy-edit-row">
                    <div className="segmented-control copy-mode-toggle" role="group">
                      <button
                        type="button"
                        className={`segmented-btn ${!edit.usePortionMode ? 'active' : ''}`}
                        onClick={() => updateEdit(idx, { usePortionMode: false })}
                      >
                        {t('unit_grams')}
                      </button>
                      <button
                        type="button"
                        className={`segmented-btn ${edit.usePortionMode ? 'active' : ''}`}
                        onClick={() => updateEdit(idx, { usePortionMode: true })}
                      >
                        {pieceUnit}
                      </button>
                    </div>

                    {!edit.usePortionMode ? (
                      <div className="field-input-wrap copy-num-input">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={t('label_grams_required')}
                          className="field-input"
                          value={edit.gramsText}
                          onChange={(e) => updateEdit(idx, { gramsText: e.target.value })}
                        />
                        <span className="muted text-xs">{t('unit_grams')}</span>
                      </div>
                    ) : (
                      <div className="row" style={{ flex: 1, gap: 6 }}>
                        <div className="field-input-wrap copy-num-input">
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={t('label_portion_count')}
                            className="field-input"
                            value={edit.portionCountText}
                            onChange={(e) => updateEdit(idx, { portionCountText: e.target.value })}
                          />
                          <span className="muted text-xs">{pieceUnit}</span>
                        </div>
                        <div className="field-input-wrap copy-num-input">
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={t('label_portion_grams')}
                            placeholder="50"
                            className="field-input"
                            value={edit.portionGramsText}
                            onChange={(e) => updateEdit(idx, { portionGramsText: e.target.value })}
                          />
                          <span className="muted text-xs">{t('unit_grams')}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {errorText && <div className="field-error">{errorText}</div>}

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
