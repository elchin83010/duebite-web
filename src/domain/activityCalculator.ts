import { parsePositiveDouble } from './nutritionCalculator';
import { activityTypeMet, type ActivityEntry } from './types';

export const MIN_DURATION_MINUTES = 1;
export const MAX_DURATION_MINUTES = 1440;
export const MAX_BURNED_KCAL = 50_000;

export function estimateKcal(
  activityType: string,
  durationMinutes: number,
  weightKg: number | null,
): number | null {
  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < MIN_DURATION_MINUTES ||
    durationMinutes > MAX_DURATION_MINUTES
  ) {
    return null;
  }
  if (weightKg === null || !Number.isFinite(weightKg) || weightKg < 1 || weightKg > 500) {
    return null;
  }
  const met = activityTypeMet(activityType);
  const hours = durationMinutes / 60;
  const kcal = met * weightKg * hours;
  return Number.isFinite(kcal) && kcal > 0 ? kcal : null;
}

export function parseDurationMinutes(raw: string): number | null {
  const cleaned = raw.trim();
  if (!cleaned || !/^\d+$/.test(cleaned)) return null;
  const value = Number.parseInt(cleaned, 10);
  return value >= MIN_DURATION_MINUTES && value <= MAX_DURATION_MINUTES ? value : null;
}

export function parseBurnedKcal(raw: string): number | null {
  const value = parsePositiveDouble(raw);
  if (value === null) return null;
  return value <= MAX_BURNED_KCAL ? value : null;
}

export function totalBurnedKcal(activities: readonly ActivityEntry[]): number {
  return activities.reduce((acc, a) => acc + Math.max(0, a.kcalBurned), 0);
}

export function effectiveKcalGoal(
  baseGoal: number,
  burnedKcal: number,
  addActivityToGoal: boolean,
): number {
  if (baseGoal <= 0) return 0;
  if (!addActivityToGoal) return baseGoal;
  const bonus = Math.round(Math.max(0, burnedKcal));
  return baseGoal + bonus;
}
