import { useId } from 'react';
import {
  calculateGramsFromPortions,
  formatNumber,
  parsePortionCount,
  parsePortionGrams,
  parsePositiveGrams,
} from '../../domain/nutritionCalculator';
import type { Translator } from '../../i18n/locale';

export interface ResolvedPortionAmount {
  grams: number;
  portionName: string;
  portionGrams: number | null;
  portionCount: number | null;
}

export function resolvePortionAmount(params: {
  usePortionMode: boolean;
  gramsText: string;
  portionCountText: string;
  portionGramsText: string;
  preservedPortionName?: string;
}): ResolvedPortionAmount | null {
  const savedName = params.preservedPortionName ?? '';
  if (!params.usePortionMode) {
    const grams = parsePositiveGrams(params.gramsText);
    if (grams === null) return null;
    const savedPortionGrams = parsePortionGrams(params.portionGramsText);
    return {
      grams,
      portionName: savedName,
      portionGrams: savedPortionGrams,
      portionCount: null,
    };
  }
  const count = parsePortionCount(params.portionCountText);
  const perPiece = parsePortionGrams(params.portionGramsText);
  if (count === null || perPiece === null) return null;
  const totalGrams = calculateGramsFromPortions(count, perPiece);
  if (totalGrams === null) return null;
  return {
    grams: totalGrams,
    portionName: savedName,
    portionGrams: perPiece,
    portionCount: count,
  };
}

export interface PortionAmountInputProps {
  usePortionMode: boolean;
  onUsePortionModeChange: (next: boolean) => void;
  gramsText: string;
  onGramsTextChange: (next: string) => void;
  portionCountText: string;
  onPortionCountTextChange: (next: string) => void;
  portionGramsText: string;
  onPortionGramsTextChange: (next: string) => void;
  hadInitialPortion?: boolean;
  hasDbPortion?: boolean;
  compact?: boolean;
  gramsLabel?: string;
  autoFocusGrams?: boolean;
  t: Translator;
}

export function PortionAmountInput({
  usePortionMode,
  onUsePortionModeChange,
  gramsText,
  onGramsTextChange,
  portionCountText,
  onPortionCountTextChange,
  portionGramsText,
  onPortionGramsTextChange,
  hadInitialPortion = false,
  hasDbPortion = false,
  compact = false,
  gramsLabel,
  autoFocusGrams = false,
  t,
}: PortionAmountInputProps) {
  const baseId = useId();
  const gramsId = `${baseId}-grams`;
  const countId = `${baseId}-count`;
  const unitGramsId = `${baseId}-unit-grams`;

  const pieceUnit = t('unit_pieces_short');

  const handleSelectMode = (nextPortionMode: boolean) => {
    if (nextPortionMode === usePortionMode) return;
    if (nextPortionMode) {
      const currentGrams = parsePositiveGrams(gramsText);
      const perPiece = parsePortionGrams(portionGramsText);
      if (currentGrams !== null && perPiece !== null && perPiece > 0 && !portionCountText.trim()) {
        const approxCount = Math.max(0.25, Math.round((currentGrams / perPiece) * 4) / 4);
        onPortionCountTextChange(formatNumber(approxCount));
      } else if (!portionCountText.trim()) {
        onPortionCountTextChange('1');
      }
    } else {
      const count = parsePortionCount(portionCountText);
      const perPiece = parsePortionGrams(portionGramsText);
      const total =
        count !== null && perPiece !== null ? calculateGramsFromPortions(count, perPiece) : null;
      if (total !== null) {
        onGramsTextChange(formatNumber(total));
      }
    }
    onUsePortionModeChange(nextPortionMode);
  };

  const adjustCount = (delta: number) => {
    const current = parsePortionCount(portionCountText) ?? 0;
    const next = Math.max(0.5, Math.round((current + delta) * 100) / 100);
    onPortionCountTextChange(formatNumber(next));
  };

  const countVal = parsePortionCount(portionCountText);
  const perPieceVal = parsePortionGrams(portionGramsText);
  const totalFromPortion =
    countVal !== null && perPieceVal !== null
      ? calculateGramsFromPortions(countVal, perPieceVal)
      : null;

  return (
    <div className={`stack-sm portion-input-block ${compact ? 'portion-input-compact' : ''}`}>
      <div className="segmented-control" role="group">
        <button
          type="button"
          className={`segmented-btn ${!usePortionMode ? 'active' : ''}`}
          aria-pressed={!usePortionMode}
          onClick={() => handleSelectMode(false)}
        >
          {t('mode_grams')}
        </button>
        <button
          type="button"
          className={`segmented-btn ${usePortionMode ? 'active' : ''}`}
          aria-pressed={usePortionMode}
          onClick={() => handleSelectMode(true)}
        >
          {t('mode_portions')}
        </button>
      </div>

      {!usePortionMode ? (
        <div className="field">
          <label className="field-label" htmlFor={gramsId}>
            {gramsLabel ?? t('label_grams_required')}
          </label>
          <div className="field-input-wrap">
            <input
              id={gramsId}
              type="text"
              className="field-input"
              inputMode="decimal"
              value={gramsText}
              onChange={(e) => onGramsTextChange(e.target.value)}
              autoFocus={autoFocusGrams}
            />
          </div>
        </div>
      ) : (
        <div className="stack-sm">
          <div className="portion-row-2col">
            <div className="field">
              <label className="field-label" htmlFor={countId}>
                {t('label_portion_count')}
              </label>
              <div className="portion-stepper">
                <button
                  type="button"
                  className="icon-btn icon-btn-48 portion-step-btn"
                  aria-label={t('cd_decrease')}
                  onClick={() => adjustCount(-1)}
                >
                  −
                </button>
                <div className="field-input-wrap portion-count-wrap">
                  <input
                    id={countId}
                    type="text"
                    className="field-input"
                    style={{ textAlign: 'center' }}
                    inputMode="decimal"
                    value={portionCountText}
                    onChange={(e) => onPortionCountTextChange(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="icon-btn icon-btn-48 portion-step-btn"
                  aria-label={t('cd_increase')}
                  onClick={() => adjustCount(1)}
                >
                  +
                </button>
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor={unitGramsId}>
                {t('label_portion_grams')}
              </label>
              <div className="field-input-wrap">
                <input
                  id={unitGramsId}
                  type="text"
                  className="field-input"
                  inputMode="decimal"
                  placeholder="50"
                  value={portionGramsText}
                  onChange={(e) => onPortionGramsTextChange(e.target.value)}
                />
              </div>
            </div>
          </div>

          {totalFromPortion !== null && countVal !== null && perPieceVal !== null && (
            <div className="text-sm text-primary" style={{ fontWeight: 600 }}>
              {t(
                'portion_formula_preview',
                formatNumber(countVal),
                pieceUnit,
                formatNumber(perPieceVal),
                formatNumber(totalFromPortion),
              )}
            </div>
          )}

          {hasDbPortion ? (
            <div className="field-support">{t('portion_from_db_hint')}</div>
          ) : !hadInitialPortion ? (
            <div className="field-support">{t('portion_set_once_hint')}</div>
          ) : null}
        </div>
      )}
    </div>
  );
}
