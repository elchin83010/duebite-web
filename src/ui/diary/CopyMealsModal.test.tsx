import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { classifyCopyItems } from '../../domain/copyUtils';
import { FoodSource, MealType, type DiaryEntry } from '../../domain/types';
import { createTranslator } from '../../i18n/locale';
import { CopyMealsModal } from './CopyMealsModal';

function makeEntry(overrides: Partial<DiaryEntry>): DiaryEntry {
  return {
    id: 1,
    dateKey: '2026-11-29',
    foodName: 'Oatmeal',
    grams: 100,
    kcalPer100g: 350,
    proteinPer100g: 12,
    fatPer100g: 6,
    carbsPer100g: 60,
    sourceType: FoodSource.MANUAL,
    isApprox: false,
    createdAt: 1000,
    mealType: MealType.BREAKFAST,
    dbProductName: '',
    barcode: '',
    ...overrides,
  };
}

describe('CopyMealsModal & classifyCopyItems', () => {
  it('flags already-present entries as duplicates without flagging new entries', () => {
    const src = [
      makeEntry({ id: 1, foodName: 'Oatmeal', grams: 100 }),
      makeEntry({ id: 2, foodName: 'Eggs', grams: 120, kcalPer100g: 155 }),
    ];
    const existingTarget = [makeEntry({ id: 99, dateKey: '2026-11-30', foodName: 'Oatmeal', grams: 100 })];
    const classified = classifyCopyItems(src, existingTarget);
    expect(classified[0].isDuplicate).toBe(true);
    expect(classified[1].isDuplicate).toBe(false);
  });

  it('previews yesterday entries, unchecks duplicates by default, and copies only selected items', async () => {
    const yesterdayEntries = [
      makeEntry({ id: 1, foodName: 'Oatmeal', grams: 100 }),
      makeEntry({ id: 2, foodName: 'Banana', grams: 120, kcalPer100g: 89 }),
    ];
    const todayEntries = [makeEntry({ id: 10, dateKey: '2026-11-30', foodName: 'Oatmeal', grams: 100 })];

    const copied: Array<{ date: string; items: DiaryEntry[] }> = [];

    render(
      <CopyMealsModal
        mode={{ kind: 'yesterday', sourceDateKey: '2026-11-29', targetDateKey: '2026-11-30' }}
        language="en"
        t={createTranslator('en')}
        loadEntriesForDate={async (dateKey) =>
          dateKey === '2026-11-29' ? yesterdayEntries : todayEntries
        }
        onDismiss={() => {}}
        onConfirmCopy={(date, items) => copied.push({ date, items })}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('copy-duplicates-notice')).toBeInTheDocument();
    });

    // Oatmeal is duplicate (unchecked), Banana is new (checked) -> Copy (1)
    expect(screen.getByText('Already added')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Copy (1)'));

    expect(copied).toHaveLength(1);
    expect(copied[0].date).toBe('2026-11-30');
    expect(copied[0].items.map((i) => i.foodName)).toEqual(['Banana']);
  });
});
