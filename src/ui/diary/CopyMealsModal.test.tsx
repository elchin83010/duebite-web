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
        onConfirmCopy={(date, items) => {
          copied.push({ date, items });
        }}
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

  it('supports Add to today with grams/pieces editing, meal selection, and double-submit guard', async () => {
    const pastEntries = [
      makeEntry({
        id: 5,
        dateKey: '2026-11-28',
        foodName: 'Boiled Egg',
        grams: 120,
        kcalPer100g: 155,
        mealType: MealType.BREAKFAST,
        portionCount: 2,
        portionGrams: 60,
      }),
    ];
    const resolvers: Array<() => void> = [];
    const copied: Array<{ date: string; items: DiaryEntry[] }> = [];

    render(
      <CopyMealsModal
        mode={{
          kind: 'to_today',
          sourceDateKey: '2026-11-28',
          targetDateKey: '2026-11-30',
          sourceEntries: pastEntries,
          defaultMealType: MealType.BREAKFAST,
        }}
        language="en"
        t={createTranslator('en')}
        loadEntriesForDate={async () => []}
        onDismiss={() => {}}
        onConfirmCopy={(date, items) =>
          new Promise<void>((resolve) => {
            copied.push({ date, items });
            resolvers.push(resolve);
          })
        }
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Boiled Egg')).toBeInTheDocument();
    });

    // Change target meal to Lunch and pieces count to 3 (3 * 60g = 180g)
    fireEvent.click(screen.getByText('Lunch'));
    fireEvent.change(screen.getByLabelText('Count *'), { target: { value: '3' } });

    const confirmBtn = screen.getByText('Copy (1)');
    // Rapid double click should only trigger 1 submission
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    expect(copied).toHaveLength(1);
    expect(copied[0].date).toBe('2026-11-30');
    expect(copied[0].items[0].mealType).toBe(MealType.LUNCH);
    expect(copied[0].items[0].grams).toBe(180);
    expect(copied[0].items[0].portionCount).toBe(3);

    resolvers.forEach((r) => r());
  });
});
