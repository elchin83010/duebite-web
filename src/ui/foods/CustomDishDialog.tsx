import React, { useMemo, useState } from 'react';
import { IconDelete } from '../../components/Icons';
import { Modal } from '../../components/Modal';
import type { FoodRepository } from '../../data/foodRepository';
import { calculateDishPer100g, calculateDishTotals } from '../../domain/dishCalculator';
import {
  calculateMacros,
  formatNumber,
  parseNonNegativeDouble,
  parsePositiveDouble,
} from '../../domain/nutritionCalculator';
import { FoodSource, type CustomDish, type DishIngredient } from '../../domain/types';
import type { Translator } from '../../i18n/locale';
import { SwapDatabaseFoodDialog } from '../SwapDatabaseFoodDialog';

interface IngredientDraft extends DishIngredient {
  localId: number;
  gramsText: string;
}

interface CustomDishDialogProps {
  title: string;
  initialDish: CustomDish | null;
  foodRepository: FoodRepository;
  usdaApiKey: string;
  t: Translator;
  onDismiss: () => void;
  onSave: (dish: Omit<CustomDish, 'id' | 'createdAt' | 'updatedAt'>) => void;
}

export const CustomDishDialog: React.FC<CustomDishDialogProps> = ({
  title,
  initialDish,
  foodRepository,
  usdaApiKey,
  t,
  onDismiss,
  onSave,
}) => {
  const [name, setName] = useState(initialDish?.name ?? '');
  const [ingredients, setIngredients] = useState<IngredientDraft[]>(() =>
    (initialDish?.ingredients ?? []).map((ing, idx) => ({
      ...ing,
      localId: idx + 1,
      gramsText: formatNumber(ing.grams),
    })),
  );
  const [nextId, setNextId] = useState(() => (initialDish?.ingredients.length ?? 0) + 10);
  const [cookedWeightText, setCookedWeightText] = useState(
    initialDish ? formatNumber(initialDish.cookedWeightGrams) : '',
  );
  const [cookedWeightTouched, setCookedWeightTouched] = useState(Boolean(initialDish));
  const [showDbSearch, setShowDbSearch] = useState(false);
  const [showManualIngredient, setShowManualIngredient] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const parsedIngredients = useMemo<DishIngredient[]>(
    () =>
      ingredients.map((ing) => ({
        name: ing.name,
        grams: parsePositiveDouble(ing.gramsText) ?? 0,
        kcalPer100g: ing.kcalPer100g,
        proteinPer100g: ing.proteinPer100g,
        fatPer100g: ing.fatPer100g,
        carbsPer100g: ing.carbsPer100g,
        sourceType: ing.sourceType,
        cacheKey: ing.cacheKey,
        barcode: ing.barcode,
      })),
    [ingredients],
  );

  const rawWeightSum = useMemo(
    () => parsedIngredients.reduce((acc, ing) => acc + ing.grams, 0),
    [parsedIngredients],
  );

  const effectiveCookedWeight = parsePositiveDouble(cookedWeightText) ?? 0;
  const totalMacros = useMemo(
    () => calculateDishTotals(parsedIngredients),
    [parsedIngredients],
  );
  const per100gMacros = useMemo(
    () => calculateDishPer100g(parsedIngredients, effectiveCookedWeight),
    [parsedIngredients, effectiveCookedWeight],
  );

  const addIngredient = (ing: DishIngredient) => {
    const id = nextId;
    setNextId((n) => n + 1);
    const nextList: IngredientDraft[] = [
      ...ingredients,
      { ...ing, localId: id, gramsText: formatNumber(ing.grams) },
    ];
    setIngredients(nextList);
    if (!cookedWeightTouched) {
      const nextSum = nextList.reduce(
        (acc, item) => acc + (parsePositiveDouble(item.gramsText) ?? 0),
        0,
      );
      if (nextSum > 0) {
        setCookedWeightText(formatNumber(nextSum));
      }
    }
    setErrorText(null);
  };

  const updateIngredientGrams = (localId: number, gramsText: string) => {
    const nextList = ingredients.map((item) =>
      item.localId === localId ? { ...item, gramsText } : item,
    );
    setIngredients(nextList);
    if (!cookedWeightTouched) {
      const nextSum = nextList.reduce(
        (acc, item) => acc + (parsePositiveDouble(item.gramsText) ?? 0),
        0,
      );
      setCookedWeightText(nextSum > 0 ? formatNumber(nextSum) : '');
    }
    setErrorText(null);
  };

  const removeIngredient = (localId: number) => {
    const nextList = ingredients.filter((item) => item.localId !== localId);
    setIngredients(nextList);
    if (!cookedWeightTouched) {
      const nextSum = nextList.reduce(
        (acc, item) => acc + (parsePositiveDouble(item.gramsText) ?? 0),
        0,
      );
      setCookedWeightText(nextSum > 0 ? formatNumber(nextSum) : '');
    }
  };

  const handleSave = () => {
    const trimmedName = name.trim();
    const cookedWeight = parsePositiveDouble(cookedWeightText);
    if (!trimmedName || cookedWeight === null || ingredients.length === 0) {
      setErrorText(t('dish_error_invalid'));
      return;
    }
    const validated: DishIngredient[] = [];
    for (const ing of ingredients) {
      const g = parsePositiveDouble(ing.gramsText);
      if (g === null) {
        setErrorText(t('dish_error_invalid'));
        return;
      }
      validated.push({
        name: ing.name,
        grams: g,
        kcalPer100g: ing.kcalPer100g,
        proteinPer100g: ing.proteinPer100g,
        fatPer100g: ing.fatPer100g,
        carbsPer100g: ing.carbsPer100g,
        sourceType: ing.sourceType,
        cacheKey: ing.cacheKey,
        barcode: ing.barcode,
      });
    }
    onSave({
      name: trimmedName,
      ingredients: validated,
      cookedWeightGrams: cookedWeight,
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
            <button type="button" className="btn btn-primary" onClick={handleSave}>
              {t('btn_save')}
            </button>
          </>
        }
      >
        {initialDish && <div className="muted text-xs">{t('dish_edit_note')}</div>}

        <label className="field">
          <span className="field-label">{t('label_dish_name_required')}</span>
          <div className="field-input-wrap">
            <input
              type="text"
              className="field-input"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setErrorText(null);
              }}
              autoFocus
            />
          </div>
        </label>

        <div className="row-between" style={{ marginTop: 4 }}>
          <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>
            {t('dish_ingredients_title', ingredients.length)}
          </span>
        </div>

        <div className="grid-2">
          <button
            type="button"
            className="btn btn-tonal"
            onClick={() => setShowDbSearch(true)}
          >
            {t('ai_btn_add_from_db')}
          </button>
          <button
            type="button"
            className="btn btn-outlined"
            onClick={() => setShowManualIngredient(true)}
          >
            {t('ai_btn_add_manual')}
          </button>
        </div>

        {ingredients.length === 0 ? (
          <div className="card-subtle muted text-xs" style={{ padding: 12 }}>
            {t('dish_ingredients_empty')}
          </div>
        ) : (
          <div className="stack-sm">
            {ingredients.map((ing) => {
              const g = parsePositiveDouble(ing.gramsText) ?? 0;
              const m = calculateMacros(
                g,
                ing.kcalPer100g,
                ing.proteinPer100g,
                ing.fatPer100g,
                ing.carbsPer100g,
              );
              return (
                <div key={ing.localId} className="surface-tonal stack-sm" style={{ padding: 10 }}>
                  <div className="row-between">
                    <div style={{ fontWeight: 600, fontSize: '0.88rem', minWidth: 0 }}>
                      {ing.name}
                    </div>
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm"
                      aria-label={t('cd_delete')}
                      onClick={() => removeIngredient(ing.localId)}
                    >
                      <IconDelete size={16} />
                    </button>
                  </div>
                  <div className="row">
                    <div className="field-input-wrap" style={{ width: 110, minHeight: 36 }}>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`${ing.name} (${t('unit_grams')})`}
                        className="field-input"
                        style={{ padding: '6px 0' }}
                        value={ing.gramsText}
                        onChange={(e) => updateIngredientGrams(ing.localId, e.target.value)}
                      />
                      <span className="muted text-xs">{t('unit_grams')}</span>
                    </div>
                    <div className="muted text-xs" style={{ flex: 1, textAlign: 'right' }}>
                      {formatNumber(m.kcal, 0)} {t('unit_kcal')} • {t('macro_protein_short')}{' '}
                      {formatNumber(m.protein)} • {t('macro_fat_short')} {formatNumber(m.fat)} •{' '}
                      {t('macro_carbs_short')} {formatNumber(m.carbs)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="field" style={{ marginTop: 4 }}>
          <div className="row-between">
            <label htmlFor="dish-cooked-weight" className="field-label">
              {t('label_cooked_weight_required')}
            </label>
            {rawWeightSum > 0 && (
              <button
                type="button"
                className="btn btn-text text-xs"
                style={{ minHeight: 24, padding: '2px 6px' }}
                onClick={() => {
                  setCookedWeightText(formatNumber(rawWeightSum));
                  setCookedWeightTouched(false);
                }}
              >
                {t('dish_use_raw_sum', formatNumber(rawWeightSum))}
              </button>
            )}
          </div>
          <div className="field-input-wrap">
            <input
              id="dish-cooked-weight"
              type="text"
              inputMode="decimal"
              className="field-input"
              value={cookedWeightText}
              onChange={(e) => {
                setCookedWeightText(e.target.value);
                setCookedWeightTouched(true);
                setErrorText(null);
              }}
            />
          </div>
        </div>

        {effectiveCookedWeight > 0 && ingredients.length > 0 && (
          <div className="banner-info stack-sm" style={{ gap: 4 }} data-testid="dish-calc-preview">
            <div className="text-xs" style={{ fontWeight: 600 }}>
              {t('dish_per_100g_preview')}
            </div>
            <div style={{ fontWeight: 700 }}>
              {formatNumber(per100gMacros.kcal, 0)} {t('unit_kcal')} • {t('macro_protein_short')}{' '}
              {formatNumber(per100gMacros.protein)} • {t('macro_fat_short')}{' '}
              {formatNumber(per100gMacros.fat)} • {t('macro_carbs_short')}{' '}
              {formatNumber(per100gMacros.carbs)}
            </div>
            <div className="muted text-xs">
              {t('dish_total_preview', formatNumber(effectiveCookedWeight))}{' '}
              {formatNumber(totalMacros.kcal, 0)} {t('unit_kcal')} • {t('macro_protein_short')}{' '}
              {formatNumber(totalMacros.protein)} • {t('macro_fat_short')}{' '}
              {formatNumber(totalMacros.fat)} • {t('macro_carbs_short')}{' '}
              {formatNumber(totalMacros.carbs)}
            </div>
          </div>
        )}

        {errorText && <div className="field-error">{errorText}</div>}
      </Modal>

      {showDbSearch && (
        <SwapDatabaseFoodDialog
          initialQuery=""
          usdaApiKey={usdaApiKey}
          foodRepository={foodRepository}
          t={t}
          onDismiss={() => setShowDbSearch(false)}
          onSelect={(chosen) => {
            addIngredient({
              name: chosen.name,
              grams: chosen.lastGrams > 0 ? chosen.lastGrams : 100,
              kcalPer100g: chosen.kcalPer100g,
              proteinPer100g: chosen.proteinPer100g,
              fatPer100g: chosen.fatPer100g,
              carbsPer100g: chosen.carbsPer100g,
              sourceType: chosen.sourceType,
              cacheKey: chosen.cacheKey,
              barcode: chosen.barcode,
            });
            setShowDbSearch(false);
          }}
        />
      )}

      {showManualIngredient && (
        <ManualIngredientModal
          t={t}
          onDismiss={() => setShowManualIngredient(false)}
          onAdd={(ing) => {
            addIngredient(ing);
            setShowManualIngredient(false);
          }}
        />
      )}
    </>
  );
};

const ManualIngredientModal: React.FC<{
  t: Translator;
  onDismiss: () => void;
  onAdd: (ingredient: DishIngredient) => void;
}> = ({ t, onDismiss, onAdd }) => {
  const [name, setName] = useState('');
  const [gramsText, setGramsText] = useState('100');
  const [kcalText, setKcalText] = useState('');
  const [proteinText, setProteinText] = useState('0');
  const [fatText, setFatText] = useState('0');
  const [carbsText, setCarbsText] = useState('0');
  const [errorText, setErrorText] = useState<string | null>(null);

  const handleAdd = () => {
    const trimmed = name.trim();
    const g = parsePositiveDouble(gramsText);
    const k = parseNonNegativeDouble(kcalText);
    const p = proteinText.trim() === '' ? 0 : parseNonNegativeDouble(proteinText);
    const f = fatText.trim() === '' ? 0 : parseNonNegativeDouble(fatText);
    const c = carbsText.trim() === '' ? 0 : parseNonNegativeDouble(carbsText);
    if (!trimmed || g === null || k === null || p === null || f === null || c === null) {
      setErrorText(t('error_invalid_numbers'));
      return;
    }
    onAdd({
      name: trimmed,
      grams: g,
      kcalPer100g: k,
      proteinPer100g: p,
      fatPer100g: f,
      carbsPer100g: c,
      sourceType: FoodSource.MANUAL,
    });
  };

  return (
    <Modal
      title={t('dish_add_ingredient_manual_title')}
      onDismiss={onDismiss}
      actions={
        <>
          <button type="button" className="btn btn-text" onClick={onDismiss}>
            {t('btn_cancel')}
          </button>
          <button type="button" className="btn btn-primary" onClick={handleAdd}>
            {t('btn_add')}
          </button>
        </>
      }
    >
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
            autoFocus
          />
        </div>
      </label>
      <div className="grid-2">
        <label className="field">
          <span className="field-label">{t('label_grams_required')}</span>
          <div className="field-input-wrap">
            <input
              type="text"
              inputMode="decimal"
              className="field-input"
              value={gramsText}
              onChange={(e) => {
                setGramsText(e.target.value);
                setErrorText(null);
              }}
            />
          </div>
        </label>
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
      </div>
      <div className="grid-3">
        <label className="field">
          <span className="field-label">{t('macro_protein_short')}</span>
          <div className="field-input-wrap">
            <input
              type="text"
              inputMode="decimal"
              className="field-input"
              value={proteinText}
              onChange={(e) => setProteinText(e.target.value)}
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
              onChange={(e) => setFatText(e.target.value)}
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
              onChange={(e) => setCarbsText(e.target.value)}
            />
          </div>
        </label>
      </div>
      {errorText && <div className="field-error">{errorText}</div>}
    </Modal>
  );
};
