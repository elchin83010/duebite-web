import type { DiaryEntry, MacroTotals } from './types';

/**
 * Exact specification formula from android-reference NutritionCalculator.kt:
 * grams * valuePer100g / 100.0
 */
export function calculatePortionValue(grams: number, valuePer100g: number): number {
  if (!Number.isFinite(grams) || !Number.isFinite(valuePer100g)) return 0;
  if (grams <= 0 || valuePer100g <= 0) return 0;
  return (grams * valuePer100g) / 100.0;
}

export function calculateMacros(
  grams: number,
  kcalPer100g: number,
  proteinPer100g: number,
  fatPer100g: number,
  carbsPer100g: number,
): MacroTotals {
  return {
    kcal: calculatePortionValue(grams, kcalPer100g),
    protein: calculatePortionValue(grams, proteinPer100g),
    fat: calculatePortionValue(grams, fatPer100g),
    carbs: calculatePortionValue(grams, carbsPer100g),
  };
}

export function calculateEntryMacros(entry: DiaryEntry): MacroTotals {
  return calculateMacros(
    entry.grams,
    entry.kcalPer100g,
    entry.proteinPer100g,
    entry.fatPer100g,
    entry.carbsPer100g,
  );
}

export function calculateDayTotals(entries: readonly DiaryEntry[]): MacroTotals {
  let kcal = 0;
  let protein = 0;
  let fat = 0;
  let carbs = 0;
  for (const entry of entries) {
    const macros = calculateEntryMacros(entry);
    kcal += macros.kcal;
    protein += macros.protein;
    fat += macros.fat;
    carbs += macros.carbs;
  }
  return { kcal, protein, fat, carbs };
}

export const MAX_GRAMS = 100_000;
export const MAX_PORTION_COUNT = 10_000;
export const MAX_PORTION_GRAMS = 50_000;

export function parseNonNegativeDouble(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (normalized.length === 0) return null;
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(normalized)) {
    return null;
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

export function parsePositiveDouble(raw: string): number | null {
  const parsed = parseNonNegativeDouble(raw);
  if (parsed === null || parsed <= 0) return null;
  return parsed;
}

export function parsePositiveGrams(raw: string): number | null {
  const parsed = parsePositiveDouble(raw);
  return parsed !== null && parsed <= MAX_GRAMS ? parsed : null;
}

export function parsePortionCount(raw: string): number | null {
  const parsed = parsePositiveDouble(raw);
  return parsed !== null && parsed <= MAX_PORTION_COUNT ? parsed : null;
}

export function parsePortionGrams(raw: string): number | null {
  const parsed = parsePositiveDouble(raw);
  return parsed !== null && parsed <= MAX_PORTION_GRAMS ? parsed : null;
}

export function calculateGramsFromPortions(
  count: number | null | undefined,
  portionGrams: number | null | undefined,
): number | null {
  if (count === null || count === undefined || portionGrams === null || portionGrams === undefined) {
    return null;
  }
  if (!Number.isFinite(count) || !Number.isFinite(portionGrams)) return null;
  if (count <= 0 || portionGrams <= 0) return null;
  if (count > MAX_PORTION_COUNT || portionGrams > MAX_PORTION_GRAMS) return null;
  const total = count * portionGrams;
  if (!Number.isFinite(total) || total <= 0 || total > MAX_GRAMS) return null;
  return total;
}

export function formatNumber(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return '0';
  const rounded =
    decimals <= 0
      ? Math.round(value)
      : Math.round(value * Math.pow(10, decimals)) / Math.pow(10, decimals);
  if (Math.abs(rounded - Math.round(rounded)) < 0.05) {
    return String(Math.round(rounded));
  }
  return rounded.toFixed(decimals);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function todayDateKey(reference: Date = new Date()): string {
  return `${reference.getFullYear()}-${pad2(reference.getMonth() + 1)}-${pad2(reference.getDate())}`;
}

export function parseDateKey(dateKey: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const base = parseDateKey(dateKey) ?? new Date();
  base.setDate(base.getDate() + deltaDays);
  return todayDateKey(base);
}

export function formatDateDisplay(dateKey: string, languageTag: string): string {
  const date = parseDateKey(dateKey);
  if (!date) return dateKey;
  try {
    return new Intl.DateTimeFormat(languageTag, { dateStyle: 'medium' }).format(date);
  } catch {
    return dateKey;
  }
}
