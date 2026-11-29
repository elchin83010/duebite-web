import { calculateDayTotals, shiftDateKey } from './nutritionCalculator';
import type { DiaryEntry } from './types';

export interface DailyChartPoint {
  dateKey: string;
  hasEntries: boolean;
  kcal: number;
  protein: number;
}

export interface WeeklyStats {
  days: DailyChartPoint[];
  loggedDaysCount: number;
  totalDaysCount: number;
  avgKcal: number | null;
  avgProtein: number | null;
}

export function getLastNDates(endDateKey: string, count = 7): string[] {
  const result: string[] = [];
  for (let offset = -(count - 1); offset <= 0; offset++) {
    result.push(shiftDateKey(endDateKey, offset));
  }
  return result;
}

/**
 * Computes 7-day calories & protein series and averages.
 * Days without any entries are NEVER counted as 0 in the averages.
 */
export function computeWeeklyStats(
  dateKeys: readonly string[],
  entriesByDate: Record<string, DiaryEntry[]>,
): WeeklyStats {
  const days: DailyChartPoint[] = dateKeys.map((dateKey) => {
    const entries = entriesByDate[dateKey] ?? [];
    if (entries.length === 0) {
      return { dateKey, hasEntries: false, kcal: 0, protein: 0 };
    }
    const totals = calculateDayTotals(entries);
    return {
      dateKey,
      hasEntries: true,
      kcal: totals.kcal,
      protein: totals.protein,
    };
  });

  const logged = days.filter((d) => d.hasEntries);
  const loggedDaysCount = logged.length;
  const avgKcal =
    loggedDaysCount > 0
      ? logged.reduce((sum, d) => sum + d.kcal, 0) / loggedDaysCount
      : null;
  const avgProtein =
    loggedDaysCount > 0
      ? logged.reduce((sum, d) => sum + d.protein, 0) / loggedDaysCount
      : null;

  return {
    days,
    loggedDaysCount,
    totalDaysCount: days.length,
    avgKcal,
    avgProtein,
  };
}
