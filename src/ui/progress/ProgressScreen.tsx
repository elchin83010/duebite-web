import React, { useEffect, useMemo, useState } from 'react';
import {
  formatDateDisplay,
  formatNumber,
  parseDateKey,
  shiftDateKey,
  todayDateKey,
} from '../../domain/nutritionCalculator';
import {
  computeWeeklyStats,
  getLastNDates,
  type DailyChartPoint,
} from '../../domain/weeklyStats';
import type { DiaryEntry } from '../../domain/types';
import type { Translator } from '../../i18n/locale';
import type { SupportedLanguage } from '../../i18n/strings';

export interface ProgressScreenProps {
  selectedDateKey: string;
  dailyKcalGoal: number;
  dailyProteinGoalG: number | null;
  language: SupportedLanguage;
  t: Translator;
  loadEntriesForDates: (dateKeys: readonly string[]) => Promise<Record<string, DiaryEntry[]>>;
  extraSections?: React.ReactNode;
}

function formatShortDayLabel(dateKey: string, language: SupportedLanguage): string {
  const d = parseDateKey(dateKey);
  if (!d) return dateKey.slice(5);
  try {
    return new Intl.DateTimeFormat(language, { weekday: 'short', day: 'numeric' }).format(d);
  } catch {
    return dateKey.slice(5);
  }
}

export const ProgressScreen: React.FC<ProgressScreenProps> = ({
  selectedDateKey,
  dailyKcalGoal,
  dailyProteinGoalG,
  language,
  t,
  loadEntriesForDates,
  extraSections,
}) => {
  const [endDateKey, setEndDateKey] = useState(selectedDateKey);
  const [entriesByDate, setEntriesByDate] = useState<Record<string, DiaryEntry[]>>({});

  useEffect(() => {
    setEndDateKey(selectedDateKey);
  }, [selectedDateKey]);

  const dateKeys = useMemo(() => getLastNDates(endDateKey, 7), [endDateKey]);

  useEffect(() => {
    let active = true;
    void loadEntriesForDates(dateKeys).then((map) => {
      if (active) setEntriesByDate(map);
    });
    return () => {
      active = false;
    };
  }, [dateKeys, loadEntriesForDates]);

  const stats = useMemo(
    () => computeWeeklyStats(dateKeys, entriesByDate),
    [dateKeys, entriesByDate],
  );

  const today = todayDateKey();
  const rangeLabel = `${formatDateDisplay(dateKeys[0], language)} – ${formatDateDisplay(
    dateKeys[dateKeys.length - 1],
    language,
  )}`;

  return (
    <div className="stack">
      {/* 7-Day Range Selector */}
      <div className="surface-tonal row" style={{ padding: '4px 6px' }}>
        <button
          type="button"
          className="icon-btn"
          aria-label={t('progress_prev_week')}
          onClick={() => setEndDateKey((prev) => shiftDateKey(prev, -7))}
          style={{ fontSize: '1.4rem' }}
        >
          ‹
        </button>
        <div
          className="truncate"
          style={{ flex: 1, textAlign: 'center', fontWeight: 600, fontSize: '0.88rem' }}
        >
          {t('progress_7d_title')} · {rangeLabel}
        </div>
        {endDateKey !== today && (
          <button
            type="button"
            className="btn btn-text text-xs"
            onClick={() => setEndDateKey(today)}
          >
            {t('today_label')}
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={t('progress_next_week')}
          onClick={() => setEndDateKey((prev) => shiftDateKey(prev, 7))}
          style={{ fontSize: '1.4rem' }}
        >
          ›
        </button>
      </div>

      {/* Averages Summary Card */}
      <section className="card-primary stack-sm" style={{ padding: 14 }} data-testid="weekly-avg-card">
        <div className="text-xs" style={{ fontWeight: 600, opacity: 0.9 }}>
          {stats.loggedDaysCount > 0
            ? t('progress_avg_based_on', stats.loggedDaysCount, stats.totalDaysCount)
            : t('progress_no_data_7d')}
        </div>
        <div className="grid-2">
          <div
            style={{
              backgroundColor: 'color-mix(in srgb, var(--md-surface-card) 84%, transparent)',
              color: 'var(--md-on-surface)',
              borderRadius: 10,
              padding: '8px 10px',
            }}
          >
            <div className="text-xs muted">{t('progress_avg_kcal')}</div>
            <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>
              {stats.avgKcal !== null
                ? `${formatNumber(stats.avgKcal, 0)} ${t('unit_kcal')}`
                : '—'}
            </div>
          </div>
          <div
            style={{
              backgroundColor: 'color-mix(in srgb, var(--md-surface-card) 84%, transparent)',
              color: 'var(--md-on-surface)',
              borderRadius: 10,
              padding: '8px 10px',
            }}
          >
            <div className="text-xs muted">{t('progress_avg_protein')}</div>
            <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>
              {stats.avgProtein !== null
                ? `${formatNumber(stats.avgProtein)} ${t('unit_grams')}`
                : '—'}
            </div>
          </div>
        </div>
      </section>

      {/* Calories 7-Day Bar Chart */}
      <WeeklyBarChartCard
        title={t('progress_chart_kcal_title')}
        days={stats.days}
        valueSelector={(d) => d.kcal}
        goal={dailyKcalGoal > 0 ? dailyKcalGoal : null}
        unit={t('unit_kcal')}
        decimals={0}
        barColor="var(--md-primary)"
        goalLabel={
          dailyKcalGoal > 0 ? t('progress_goal_line', `${dailyKcalGoal} ${t('unit_kcal')}`) : null
        }
        language={language}
      />

      {/* Protein 7-Day Bar Chart */}
      <WeeklyBarChartCard
        title={t('progress_chart_protein_title')}
        days={stats.days}
        valueSelector={(d) => d.protein}
        goal={dailyProteinGoalG !== null && dailyProteinGoalG > 0 ? dailyProteinGoalG : null}
        unit={t('unit_grams')}
        decimals={1}
        barColor="var(--md-secondary)"
        goalLabel={
          dailyProteinGoalG !== null && dailyProteinGoalG > 0
            ? t('progress_goal_line', `${formatNumber(dailyProteinGoalG)} ${t('unit_grams')}`)
            : null
        }
        language={language}
      />

      {extraSections}
    </div>
  );
};

const WeeklyBarChartCard: React.FC<{
  title: string;
  days: readonly DailyChartPoint[];
  valueSelector: (d: DailyChartPoint) => number;
  goal: number | null;
  unit: string;
  decimals: number;
  barColor: string;
  goalLabel: string | null;
  language: SupportedLanguage;
}> = ({ title, days, valueSelector, goal, unit, decimals, barColor, goalLabel, language }) => {
  const width = 350;
  const height = 160;
  const padTop = 24;
  const padBottom = 30;
  const padLeft = 10;
  const padRight = 10;
  const chartH = height - padTop - padBottom;
  const chartW = width - padLeft - padRight;

  const maxDataVal = Math.max(
    0,
    ...days.map((d) => (d.hasEntries ? valueSelector(d) : 0)),
    goal ?? 0,
  );
  const yMax = maxDataVal > 0 ? maxDataVal * 1.15 : 100;

  const slotW = chartW / Math.max(1, days.length);
  const barW = Math.min(28, slotW * 0.56);
  const goalY = goal !== null ? padTop + chartH - (goal / yMax) * chartH : null;

  return (
    <section className="card stack-sm" style={{ padding: 14 }}>
      <div className="row-between">
        <h2 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 700 }}>{title}</h2>
        {goalLabel && <span className="tag tag-secondary">{goalLabel}</span>}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        role="img"
        aria-label={title}
      >
        {/* Baseline */}
        <line
          x1={padLeft}
          x2={width - padRight}
          y1={padTop + chartH}
          y2={padTop + chartH}
          stroke="var(--md-outline-variant)"
          strokeWidth="1"
        />

        {/* Goal reference line */}
        {goalY !== null && (
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={goalY}
            y2={goalY}
            stroke="var(--md-tertiary)"
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />
        )}

        {days.map((day, idx) => {
          const val = valueSelector(day);
          const cx = padLeft + slotW * idx + slotW / 2;
          const barH = day.hasEntries ? Math.max(3, (val / yMax) * chartH) : 0;
          const barY = padTop + chartH - barH;
          const label = formatShortDayLabel(day.dateKey, language);

          return (
            <g key={day.dateKey}>
              {day.hasEntries ? (
                <>
                  <rect
                    x={cx - barW / 2}
                    y={barY}
                    width={barW}
                    height={barH}
                    rx={5}
                    fill={barColor}
                  />
                  <text
                    x={cx}
                    y={Math.max(12, barY - 5)}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="600"
                    fill="var(--md-on-surface)"
                  >
                    {formatNumber(val, decimals)}
                  </text>
                </>
              ) : (
                <text
                  x={cx}
                  y={padTop + chartH - 6}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--md-on-surface-variant)"
                  opacity="0.65"
                >
                  —
                </text>
              )}

              <text
                x={cx}
                y={height - 10}
                textAnchor="middle"
                fontSize="9.5"
                fill="var(--md-on-surface-variant)"
              >
                {label}
              </text>
              <title>
                {day.dateKey}: {day.hasEntries ? `${formatNumber(val, decimals)} ${unit}` : '—'}
              </title>
            </g>
          );
        })}
      </svg>
    </section>
  );
};
