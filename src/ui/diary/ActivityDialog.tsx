import React, { useId, useState } from 'react';
import { IconDelete } from '../../components/Icons';
import { Modal } from '../../components/Modal';
import {
  estimateKcal,
  parseBurnedKcal,
  parseDurationMinutes,
} from '../../domain/activityCalculator';
import { formatNumber } from '../../domain/nutritionCalculator';
import {
  ALL_ACTIVITY_TYPES,
  ActivityType,
  activityTypeLabelKey,
  activityTypeMet,
  normalizeActivityType,
  type ActivityEntry,
  type ActivityTypeValue,
} from '../../domain/types';
import type { Translator } from '../../i18n/locale';

export interface ActivitySavedPayload {
  activityType: ActivityTypeValue;
  durationMinutes: number;
  kcalBurned: number;
  isApprox: boolean;
}

interface ActivityDialogProps {
  initialEntry: ActivityEntry | null;
  latestWeightKg: number | null;
  t: Translator;
  onDismiss: () => void;
  onSave: (payload: ActivitySavedPayload) => void;
  onDelete?: () => void;
}

export const ActivityDialog: React.FC<ActivityDialogProps> = ({
  initialEntry,
  latestWeightKg,
  t,
  onDismiss,
  onSave,
  onDelete,
}) => {
  const baseId = useId();
  const durationId = `${baseId}-duration`;
  const manualKcalId = `${baseId}-manual-kcal`;

  const [activityType, setActivityType] = useState<ActivityTypeValue>(
    initialEntry ? normalizeActivityType(initialEntry.activityType) : ActivityType.WALKING,
  );
  const [durationText, setDurationText] = useState(
    initialEntry ? String(initialEntry.durationMinutes) : '30',
  );
  const [isManual, setIsManual] = useState<boolean>(() => {
    if (initialEntry) return !initialEntry.isApprox;
    return latestWeightKg === null;
  });
  const [manualKcalText, setManualKcalText] = useState(
    initialEntry ? formatNumber(initialEntry.kcalBurned, 0) : '',
  );
  const [errorText, setErrorText] = useState<string | null>(null);

  const parsedDuration = parseDurationMinutes(durationText);
  const metValue = activityTypeMet(activityType);
  const metEstimate =
    parsedDuration !== null ? estimateKcal(activityType, parsedDuration, latestWeightKg) : null;

  const handleSave = () => {
    if (parsedDuration === null) {
      setErrorText(t('activity_error_invalid'));
      return;
    }
    let resolvedKcal: number | null;
    if (isManual) {
      resolvedKcal = parseBurnedKcal(manualKcalText);
    } else {
      resolvedKcal = metEstimate;
    }
    if (resolvedKcal === null || resolvedKcal <= 0) {
      setErrorText(t('activity_error_invalid'));
      return;
    }
    onSave({
      activityType,
      durationMinutes: parsedDuration,
      kcalBurned: resolvedKcal,
      isApprox: !isManual,
    });
  };

  return (
    <Modal
      title={initialEntry ? t('activity_dialog_edit_title') : t('activity_dialog_add_title')}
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
      <div className="stack-sm">
        <div className="field-label">{t('activity_label_type')}</div>
        <div className="chip-wrap" style={{ gap: 6 }}>
          {ALL_ACTIVITY_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              className={`chip ${activityType === type ? 'selected' : ''}`}
              onClick={() => {
                setActivityType(type);
                setErrorText(null);
              }}
            >
              {t(activityTypeLabelKey(type))}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label htmlFor={durationId} className="field-label">
          {t('activity_label_duration')}
        </label>
        <div className="field-input-wrap">
          <input
            id={durationId}
            type="text"
            inputMode="numeric"
            className="field-input"
            value={durationText}
            onChange={(e) => {
              setDurationText(e.target.value.replace(/\D+/g, ''));
              setErrorText(null);
            }}
          />
        </div>
      </div>

      <div className="segmented-control" role="group">
        <button
          type="button"
          className={`segmented-btn ${!isManual ? 'active' : ''}`}
          aria-pressed={!isManual}
          onClick={() => {
            setIsManual(false);
            setErrorText(null);
          }}
        >
          {t('activity_mode_met')}
        </button>
        <button
          type="button"
          className={`segmented-btn ${isManual ? 'active' : ''}`}
          aria-pressed={isManual}
          onClick={() => {
            setIsManual(true);
            if (!manualKcalText.trim() && metEstimate !== null) {
              setManualKcalText(formatNumber(metEstimate, 0));
            }
            setErrorText(null);
          }}
        >
          {t('activity_mode_manual')}
        </button>
      </div>

      {isManual ? (
        <div className="field">
          <label htmlFor={manualKcalId} className="field-label">
            {t('activity_label_kcal_manual')}
          </label>
          <div className="field-input-wrap">
            <input
              id={manualKcalId}
              type="text"
              inputMode="decimal"
              className="field-input"
              placeholder="250"
              value={manualKcalText}
              onChange={(e) => {
                setManualKcalText(e.target.value);
                setErrorText(null);
              }}
            />
          </div>
        </div>
      ) : latestWeightKg === null ? (
        <div className="banner-warning">{t('activity_no_weight_prompt')}</div>
      ) : parsedDuration !== null && metEstimate !== null ? (
        <div className="banner-info" data-testid="activity-met-preview">
          <div style={{ fontWeight: 600 }}>
            {t(
              'activity_met_preview',
              formatNumber(metValue),
              formatNumber(latestWeightKg),
              formatNumber(parsedDuration / 60, 2),
              formatNumber(metEstimate, 0),
            )}
          </div>
        </div>
      ) : null}

      {initialEntry && onDelete && (
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-text btn-danger" onClick={onDelete}>
            <IconDelete size={16} />
            {t('btn_delete')}
          </button>
        </div>
      )}

      {errorText && <div className="field-error">{errorText}</div>}
    </Modal>
  );
};
