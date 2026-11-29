import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { computeWeeklyStats, getLastNDates } from '../../domain/weeklyStats';
import { FoodSource, MealType, type DiaryEntry } from '../../domain/types';
import { createTranslator } from '../../i18n/locale';
import { ProgressScreen } from './ProgressScreen';

function makeEntry(dateKey: string, kcalPer100g: number, proteinPer100g: number): DiaryEntry {
  return {
    id: 1,
    dateKey,
    foodName: 'Meal',
    grams: 100,
    kcalPer100g,
    proteinPer100g,
    fatPer100g: 10,
    carbsPer100g: 20,
    sourceType: FoodSource.MANUAL,
    isApprox: false,
    createdAt: 1000,
    mealType: MealType.LUNCH,
    dbProductName: '',
    barcode: '',
  };
}

describe('7-day weekly stats & ProgressScreen', () => {
  it('excludes days without entries from averages instead of counting them as 0', () => {
    const keys = getLastNDates('2026-11-30', 7);
    expect(keys).toHaveLength(7);
    expect(keys[0]).toBe('2026-11-24');
    expect(keys[6]).toBe('2026-11-30');

    const stats = computeWeeklyStats(keys, {
      '2026-11-28': [makeEntry('2026-11-28', 2000, 100)],
      '2026-11-30': [makeEntry('2026-11-30', 1600, 140)],
    });

    // Only 2 of 7 days have entries -> avg kcal = (2000 + 1600) / 2 = 1800, NOT 3600 / 7
    expect(stats.loggedDaysCount).toBe(2);
    expect(stats.avgKcal).toBeCloseTo(1800, 5);
    expect(stats.avgProtein).toBeCloseTo(120, 5);
  });

  it('renders averages with logged day count and goal badges on ProgressScreen', async () => {
    render(
      <ProgressScreen
        selectedDateKey="2026-11-30"
        dailyKcalGoal={2000}
        dailyProteinGoalG={120}
        language="en"
        t={createTranslator('en')}
        loadEntriesForDates={async () => ({
          '2026-11-28': [makeEntry('2026-11-28', 2100, 130)],
          '2026-11-29': [makeEntry('2026-11-29', 1900, 110)],
        })}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('weekly-avg-card')).toHaveTextContent(
        'Average across 2 of 7 logged days',
      );
    });
    expect(screen.getByTestId('weekly-avg-card')).toHaveTextContent('2000 kcal');
    expect(screen.getByTestId('weekly-avg-card')).toHaveTextContent('120 g');
    expect(screen.getByText('Goal: 2000 kcal')).toBeInTheDocument();
    expect(screen.getByText('Goal: 120 g')).toBeInTheDocument();
  });
});
