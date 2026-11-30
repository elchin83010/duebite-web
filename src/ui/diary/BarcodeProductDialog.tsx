import React, { useEffect, useState } from 'react';
import { Modal } from '../../components/Modal';
import type { FoodRepository } from '../../data/foodRepository';
import {
  calculateMacros,
  formatNumber,
  parseNonNegativeDouble,
} from '../../domain/nutritionCalculator';
import {
  ALL_MEAL_TYPES,
  FoodSource,
  foodSourceLabelKey,
  isBarcodeNutritionComplete,
  mealTypeLabelKey,
  normalizeMealType,
  type BarcodeLookupResult,
  type MealTypeValue,
} from '../../domain/types';
import type { Translator } from '../../i18n/locale';
import { PortionAmountInput, resolvePortionAmount } from './PortionAmountInput';

export interface BarcodeSavedPayload {
  barcode: string;
  name: string;
  brand: string;
  grams: number;
  kcalPer100g: number;
  proteinPer100g: number;
  fatPer100g: number;
  carbsPer100g: number;
  sourceType: string;
  mealType: MealTypeValue;
  portionName: string;
  portionGrams: number | null;
  portionCount: number | null;
}

interface BarcodeProductDialogProps {
  barcode: string;
  initialMealType: MealTypeValue;
  foodRepository: FoodRepository;
  t: Translator;
  onDismiss: () => void;
  onSave: (payload: BarcodeSavedPayload) => void;
}

export const BarcodeProductDialog: React.FC<BarcodeProductDialogProps> = ({
  barcode,
  initialMealType,
  foodRepository,
  t,
  onDismiss,
  onSave,
}) => {
  const [retryNonce, setRetryNonce] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [lookupResult, setLookupResult] = useState<BarcodeLookupResult | null>(null);

  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [usePortionMode, setUsePortionMode] = useState(false);
  const [gramsText, setGramsText] = useState('100');
  const [portionCountText, setPortionCountText] = useState('1');
  const [portionGramsText, setPortionGramsText] = useState('');
  const [preservedPortionName, setPreservedPortionName] = useState('');
  const [hadInitialPortion, setHadInitialPortion] = useState(false);
  const [hasDbPortion, setHasDbPortion] = useState(false);
  const [kcalText, setKcalText] = useState('');
  const [proteinText, setProteinText] = useState('');
  const [fatText, setFatText] = useState('');
  const [carbsText, setCarbsText] = useState('');
  const [sourceType, setSourceType] = useState<string>(FoodSource.OPEN_FOOD_FACTS);
  const [mealType, setMealType] = useState<MealTypeValue>(normalizeMealType(initialMealType));
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const runLookup = async () => {
      setIsLoading(true);
      setErrorText(null);
      try {
        const result = await foodRepository.lookupByBarcode(barcode, controller.signal);
        if (!active) return;
        setLookupResult(result);
        if (result.kind === 'found') {
          const p = result.product;
          setName(p.name);
          setBrand(p.brand);
          setGramsText(formatNumber(p.lastGrams > 0 ? p.lastGrams : 100));
          setPreservedPortionName(p.portionName ?? '');
          if (p.portionGrams && p.portionGrams > 0) {
            setPortionGramsText(formatNumber(p.portionGrams));
            setHadInitialPortion(true);
            setHasDbPortion(!p.fromCache);
          } else {
            setPortionGramsText('');
            setHadInitialPortion(false);
            setHasDbPortion(false);
          }
          // Keep unknown nutrition fields empty instead of substituting 0.
          setKcalText(p.kcalPer100g !== null ? formatNumber(p.kcalPer100g) : '');
          setProteinText(p.proteinPer100g !== null ? formatNumber(p.proteinPer100g) : '');
          setFatText(p.fatPer100g !== null ? formatNumber(p.fatPer100g) : '');
          setCarbsText(p.carbsPer100g !== null ? formatNumber(p.carbsPer100g) : '');
          setSourceType(p.sourceType);
        } else {
          setSourceType(FoodSource.MANUAL);
        }
      } catch {
        if (!active) return;
        setLookupResult({ kind: 'network_error', barcode, message: 'Network error' });
        setSourceType(FoodSource.MANUAL);
      } finally {
        if (active) setIsLoading(false);
      }
    };

    void runLookup();
    return () => {
      active = false;
      controller.abort();
    };
  }, [barcode, retryNonce, foodRepository]);

  const resolvedAmount = resolvePortionAmount({
    usePortionMode,
    gramsText,
    portionCountText,
    portionGramsText,
    preservedPortionName,
  });
  const parsedGrams = resolvedAmount?.grams ?? null;
  const parsedKcal = parseNonNegativeDouble(kcalText);
  const parsedProtein = parseNonNegativeDouble(proteinText);
  const parsedFat = parseNonNegativeDouble(fatText);
  const parsedCarbs = parseNonNegativeDouble(carbsText);

  const handleSave = () => {
    const trimmedName = name.trim();
    if (!resolvedAmount) {
      setErrorText(usePortionMode ? t('portion_error_invalid') : t('barcode_error_missing_fields'));
      return;
    }
    if (
      !trimmedName ||
      parsedKcal === null ||
      parsedProtein === null ||
      parsedFat === null ||
      parsedCarbs === null
    ) {
      setErrorText(t('barcode_error_missing_fields'));
      return;
    }
    onSave({
      barcode,
      name: trimmedName,
      brand,
      grams: resolvedAmount.grams,
      kcalPer100g: parsedKcal,
      proteinPer100g: parsedProtein,
      fatPer100g: parsedFat,
      carbsPer100g: parsedCarbs,
      sourceType,
      mealType,
      portionName: resolvedAmount.portionName,
      portionGrams: resolvedAmount.portionGrams,
      portionCount: resolvedAmount.portionCount,
    });
  };

  return (
    <Modal
      title={t('barcode_dialog_title', barcode)}
      onDismiss={onDismiss}
      actions={
        <>
          <button type="button" className="btn btn-text" onClick={onDismiss}>
            {t('btn_cancel')}
          </button>
          {!isLoading && (
            <button type="button" className="btn btn-text" onClick={handleSave}>
              {t('btn_save')}
            </button>
          )}
        </>
      }
    >
      {isLoading ? (
        <div className="row" style={{ justifyContent: 'center', padding: '20px 0' }}>
          <span className="spinner" />
          <span>{t('barcode_searching', barcode)}</span>
        </div>
      ) : (
        <div className="stack-sm">
          {lookupResult?.kind === 'found' && (
            <>
              <div className="chip-wrap" style={{ gap: 6 }}>
                <span className="tag tag-secondary">
                  {t(foodSourceLabelKey(lookupResult.product.sourceType))}
                </span>
                {lookupResult.product.fromCache && (
                  <span className="tag tag-secondary">{t('source_cache')}</span>
                )}
              </div>
              {!isBarcodeNutritionComplete(lookupResult.product) && (
                <div className="banner-warning">{t('barcode_incomplete_notice')}</div>
              )}
            </>
          )}

          {lookupResult?.kind === 'not_found' && (
            <div className="banner-warning">{t('barcode_not_found', barcode)}</div>
          )}

          {lookupResult?.kind === 'network_error' && (
            <>
              <div className="banner-warning">{t('barcode_offline_notice')}</div>
              <button
                type="button"
                className="btn btn-outlined btn-full"
                onClick={() => setRetryNonce((n) => n + 1)}
              >
                {t('btn_retry')}
              </button>
            </>
          )}

          {lookupResult?.kind === 'timeout' && (
            <>
              <div className="banner-warning">{t('barcode_timeout_notice')}</div>
              <button
                type="button"
                className="btn btn-outlined btn-full"
                onClick={() => setRetryNonce((n) => n + 1)}
              >
                {t('btn_retry')}
              </button>
            </>
          )}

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

          {brand.trim() && <div className="muted text-xs">{brand}</div>}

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
            hadInitialPortion={hadInitialPortion}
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

          {parsedGrams !== null &&
            parsedKcal !== null &&
            parsedProtein !== null &&
            parsedFat !== null &&
            parsedCarbs !== null &&
            (() => {
              const preview = calculateMacros(
                parsedGrams,
                parsedKcal,
                parsedProtein,
                parsedFat,
                parsedCarbs,
              );
              return (
                <div className="banner-info">
                  <div className="text-xs" style={{ fontWeight: 600 }}>
                    {t('preview_calculated_title', formatNumber(parsedGrams))}
                  </div>
                  <div style={{ fontWeight: 700, marginTop: 2 }}>
                    {formatNumber(preview.kcal, 0)} {t('unit_kcal')} • {t('macro_protein_short')}{' '}
                    {formatNumber(preview.protein)} • {t('macro_fat_short')}{' '}
                    {formatNumber(preview.fat)} • {t('macro_carbs_short')}{' '}
                    {formatNumber(preview.carbs)}
                  </div>
                </div>
              );
            })()}

          {errorText && <div className="field-error">{errorText}</div>}
          <div className="attribution-footer">{t('foods_attribution_note')}</div>
        </div>
      )}
    </Modal>
  );
};
