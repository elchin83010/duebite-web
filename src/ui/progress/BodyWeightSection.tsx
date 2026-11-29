import React, { useMemo, useState } from 'react';
import { IconAdd, IconDelete, IconEdit } from '../../components/Icons';
import { Modal } from '../../components/Modal';
import {
  formatDateDisplay,
  formatNumber,
  parsePositiveDouble,
} from '../../domain/nutritionCalculator';
import type { BodyWeightEntry } from '../../domain/types';
import type { Translator } from '../../i18n/locale';
import type { SupportedLanguage } from '../../i18n/strings';

interface BodyWeightSectionProps {
  entries: BodyWeightEntry[];
  defaultDateKey: string;
  language: SupportedLanguage;
  t: Translator;
  onSaveWeight: (entry: BodyWeightEntry, previousDateKey?: string) => void;
  onDeleteWeight: (dateKey: string) => void;
}

export const BodyWeightSection: React.FC<BodyWeightSectionProps> = ({
  entries,
  defaultDateKey,
  language,
  t,
  onSaveWeight,
  onDeleteWeight,
}) => {
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingEntry, setEditingEntry] = useState<BodyWeightEntry | null>(null);

  const sortedAsc = useMemo(
    () => [...entries].sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
    [entries],
  );
  const sortedDesc = useMemo(() => [...sortedAsc].reverse(), [sortedAsc]);
  const chartPoints = useMemo(() => sortedAsc.slice(-30), [sortedAsc]);

  return (
    <section className="card stack" style={{ padding: 14 }}>
      <div className="row-between">
        <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>
          {t('weight_section_title')}
        </h2>
        <button
          type="button"
          className="btn btn-tonal"
          data-testid="btn-add-weight"
          onClick={() => setShowAddModal(true)}
        >
          <IconAdd size={18} />
          {t('btn_add')}
        </button>
      </div>

      {entries.length === 0 ? (
        <div className="card-subtle muted text-sm" style={{ padding: 14 }}>
          {t('weight_empty')}
        </div>
      ) : (
        <>
          <BodyWeightChart points={chartPoints} language={language} t={t} />

          <div className="stack-sm">
            {sortedDesc.map((item) => (
              <div
                key={item.dateKey}
                className="surface-tonal row"
                style={{ padding: '8px 10px' }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: '0.94rem' }}>
                    {formatNumber(item.weightKg, 1)} {t('weight_unit_kg')}
                  </div>
                  <div className="muted text-xs">{formatDateDisplay(item.dateKey, language)}</div>
                </div>
                <button
                  type="button"
                  className="icon-btn icon-btn-sm"
                  aria-label={t('cd_edit')}
                  onClick={() => setEditingEntry(item)}
                >
                  <IconEdit size={17} />
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn-sm"
                  aria-label={t('cd_delete')}
                  onClick={() => onDeleteWeight(item.dateKey)}
                >
                  <IconDelete size={17} />
                </button>
              </div>
            ))}
          </div>
        </>
      )}

      {showAddModal && (
        <WeightEntryModal
          title={t('weight_dialog_add_title')}
          initialDateKey={defaultDateKey}
          initialWeightKg={null}
          t={t}
          onDismiss={() => setShowAddModal(false)}
          onSave={(dateKey, weightKg) => {
            onSaveWeight({ dateKey, weightKg, updatedAt: Date.now() });
            setShowAddModal(false);
          }}
        />
      )}

      {editingEntry && (
        <WeightEntryModal
          title={t('weight_dialog_edit_title')}
          initialDateKey={editingEntry.dateKey}
          initialWeightKg={editingEntry.weightKg}
          t={t}
          onDismiss={() => setEditingEntry(null)}
          onSave={(dateKey, weightKg) => {
            onSaveWeight(
              { dateKey, weightKg, updatedAt: Date.now() },
              editingEntry.dateKey !== dateKey ? editingEntry.dateKey : undefined,
            );
            setEditingEntry(null);
          }}
        />
      )}
    </section>
  );
};

const BodyWeightChart: React.FC<{
  points: readonly BodyWeightEntry[];
  language: SupportedLanguage;
  t: Translator;
}> = ({ points, language, t }) => {
  const width = 350;
  const height = 155;
  const padTop = 18;
  const padBottom = 26;
  const padLeft = 38;
  const padRight = 14;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const weights = points.map((p) => p.weightKg);
  const rawMin = Math.min(...weights);
  const rawMax = Math.max(...weights);
  const span = Math.max(1, rawMax - rawMin);
  const yMin = Math.max(0, rawMin - span * 0.2);
  const yMax = rawMax + span * 0.2;
  const ySpan = Math.max(0.5, yMax - yMin);

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? padLeft + chartW / 2
        : padLeft + (idx / (points.length - 1)) * chartW;
    const y = padTop + chartH - ((p.weightKg - yMin) / ySpan) * chartH;
    return { x, y, entry: p };
  });

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: '100%', height: 'auto', display: 'block' }}
      role="img"
      aria-label={t('weight_section_title')}
      data-testid="body-weight-chart"
    >
      {/* Top & bottom grid lines */}
      <line
        x1={padLeft}
        x2={width - padRight}
        y1={padTop}
        y2={padTop}
        stroke="var(--md-outline-variant)"
        strokeWidth="0.8"
        strokeDasharray="3 3"
      />
      <line
        x1={padLeft}
        x2={width - padRight}
        y1={padTop + chartH}
        y2={padTop + chartH}
        stroke="var(--md-outline-variant)"
        strokeWidth="1"
      />

      <text x={padLeft - 6} y={padTop + 4} textAnchor="end" fontSize="9.5" fill="var(--md-on-surface-variant)">
        {formatNumber(yMax, 1)}
      </text>
      <text
        x={padLeft - 6}
        y={padTop + chartH}
        textAnchor="end"
        fontSize="9.5"
        fill="var(--md-on-surface-variant)"
      >
        {formatNumber(yMin, 1)}
      </text>

      {coords.length >= 2 && (
        <polyline
          fill="none"
          stroke="var(--md-primary)"
          strokeWidth="2.2"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={polylinePoints}
        />
      )}

      {coords.map((c) => (
        <g key={c.entry.dateKey}>
          <circle
            cx={c.x}
            cy={c.y}
            r={3.8}
            fill="var(--md-primary)"
            stroke="var(--md-surface-card)"
            strokeWidth="1.5"
          />
          <title>
            {formatDateDisplay(c.entry.dateKey, language)}: {formatNumber(c.entry.weightKg, 1)}{' '}
            {t('weight_unit_kg')}
          </title>
        </g>
      ))}

      {/* X axis first and last dates */}
      {points.length >= 1 && (
        <text
          x={padLeft}
          y={height - 8}
          textAnchor="start"
          fontSize="9.5"
          fill="var(--md-on-surface-variant)"
        >
          {formatDateDisplay(points[0].dateKey, language)}
        </text>
      )}
      {points.length >= 2 && (
        <text
          x={width - padRight}
          y={height - 8}
          textAnchor="end"
          fontSize="9.5"
          fill="var(--md-on-surface-variant)"
        >
          {formatDateDisplay(points[points.length - 1].dateKey, language)}
        </text>
      )}
    </svg>
  );
};

const WeightEntryModal: React.FC<{
  title: string;
  initialDateKey: string;
  initialWeightKg: number | null;
  t: Translator;
  onDismiss: () => void;
  onSave: (dateKey: string, weightKg: number) => void;
}> = ({ title, initialDateKey, initialWeightKg, t, onDismiss, onSave }) => {
  const [dateKey, setDateKey] = useState(initialDateKey);
  const [weightText, setWeightText] = useState(
    initialWeightKg !== null ? formatNumber(initialWeightKg, 1) : '',
  );
  const [errorText, setErrorText] = useState<string | null>(null);

  const handleSave = () => {
    const parsed = parsePositiveDouble(weightText);
    if (!dateKey || parsed === null || parsed > 500) {
      setErrorText(t('weight_error_invalid'));
      return;
    }
    onSave(dateKey, Math.round(parsed * 10) / 10);
  };

  return (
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
      <label className="field">
        <span className="field-label">{t('weight_label_date')}</span>
        <div className="field-input-wrap">
          <input
            type="date"
            className="field-input"
            value={dateKey}
            onChange={(e) => {
              if (e.target.value) setDateKey(e.target.value);
              setErrorText(null);
            }}
          />
        </div>
      </label>

      <div className="field">
        <label htmlFor="weight-kg-input" className="field-label">
          {t('weight_label_kg')}
        </label>
        <div className="field-input-wrap">
          <input
            id="weight-kg-input"
            type="text"
            inputMode="decimal"
            className="field-input"
            value={weightText}
            onChange={(e) => {
              setWeightText(e.target.value);
              setErrorText(null);
            }}
            autoFocus
          />
          <span className="muted text-xs">{t('weight_unit_kg')}</span>
        </div>
      </div>

      {errorText && <div className="field-error">{errorText}</div>}
    </Modal>
  );
};
