import { normalizeMealType, type DiaryEntry, type MealTypeValue } from './types';

export interface ClassifiedCopyItem {
  source: DiaryEntry;
  targetMealType: MealTypeValue;
  isDuplicate: boolean;
}

export function entryDuplicateSignature(
  entry: Pick<DiaryEntry, 'foodName' | 'grams' | 'kcalPer100g'>,
  mealType: MealTypeValue,
): string {
  return `${mealType}|${entry.foodName.trim().toLowerCase()}|${Math.round(entry.grams * 10)}|${Math.round(entry.kcalPer100g * 10)}`;
}

/**
 * Classifies source entries against existing entries on the target day so accidental
 * duplicates are detected and unchecked by default in the preview modal.
 */
export function classifyCopyItems(
  sourceEntries: readonly DiaryEntry[],
  existingTargetEntries: readonly DiaryEntry[],
  overrideMealType?: MealTypeValue,
): ClassifiedCopyItem[] {
  const existingCounts = new Map<string, number>();
  for (const existing of existingTargetEntries) {
    const sig = entryDuplicateSignature(existing, normalizeMealType(existing.mealType));
    existingCounts.set(sig, (existingCounts.get(sig) ?? 0) + 1);
  }

  return sourceEntries.map((source) => {
    const targetMealType = overrideMealType ?? normalizeMealType(source.mealType);
    const sig = entryDuplicateSignature(source, targetMealType);
    const remaining = existingCounts.get(sig) ?? 0;
    if (remaining > 0) {
      existingCounts.set(sig, remaining - 1);
      return { source, targetMealType, isDuplicate: true };
    }
    return { source, targetMealType, isDuplicate: false };
  });
}
