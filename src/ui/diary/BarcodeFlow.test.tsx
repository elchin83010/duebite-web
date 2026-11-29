import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppDatabase } from '../../data/database';
import { FoodRepository } from '../../data/foodRepository';
import { MealType } from '../../domain/types';
import { createTranslator } from '../../i18n/locale';
import { FoodSearchService } from '../../network/foodSearchService';
import { BarcodeProductDialog } from './BarcodeProductDialog';
import { BarcodeScannerModal } from './BarcodeScannerModal';

let seq = 0;

describe('Barcode scanning and product lookup', () => {
  let db: AppDatabase;

  beforeEach(() => {
    seq += 1;
    db = new AppDatabase(`duebite_barcode_test_${Date.now()}_${seq}`);
  });

  afterEach(async () => {
    await db.close();
  });

  it('supports manual barcode entry even when camera is unavailable', () => {
    const detected: string[] = [];
    render(
      <BarcodeScannerModal
        t={createTranslator('en')}
        onDismiss={() => {}}
        onDetected={(code) => detected.push(code)}
      />,
    );

    const input = screen.getByLabelText('Enter barcode manually');
    fireEvent.change(input, { target: { value: '3017620422003' } });
    fireEvent.click(screen.getByText('Look up'));

    expect(detected).toEqual(['3017620422003']);
  });

  it('does NOT replace unknown Open Food Facts fields with zeros and blocks saving until filled', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          status: 1,
          product: {
            code: '4609999999999',
            product_name: 'Partial Milk',
            brands: 'Dairy',
            nutriments: {
              'energy-kcal_100g': 52,
              proteins_100g: 3.2,
              // fat_100g and carbohydrates_100g missing
            },
          },
        }),
        { status: 200 },
      );

    const repo = new FoodRepository(db, new FoodSearchService(mockFetch));
    const saved: unknown[] = [];

    render(
      <BarcodeProductDialog
        barcode="4609999999999"
        initialMealType={MealType.BREAKFAST}
        foodRepository={repo}
        t={createTranslator('en')}
        onDismiss={() => {}}
        onSave={(payload) => saved.push(payload)}
      />,
    );

    expect(
      await screen.findByText(
        'Some nutrition values are missing in Open Food Facts. Fill in missing fields manually.',
      ),
    ).toBeInTheDocument();

    expect((screen.getByLabelText('Calories (kcal / 100 g) *') as HTMLInputElement).value).toBe('52');
    expect((screen.getByLabelText('P') as HTMLInputElement).value).toBe('3.2');
    expect((screen.getByLabelText('F') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('C') as HTMLInputElement).value).toBe('');

    // Clicking Save with empty F/C shows missing fields error instead of saving 0s
    fireEvent.click(screen.getByText('Save'));
    expect(
      screen.getByText('Enter product name, positive weight, and all nutrition fields per 100 g'),
    ).toBeInTheDocument();
    expect(saved).toHaveLength(0);

    // Fill remaining values and save succeeds
    fireEvent.change(screen.getByLabelText('F'), { target: { value: '2.5' } });
    fireEvent.change(screen.getByLabelText('C'), { target: { value: '4.7' } });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => {
      expect(saved).toHaveLength(1);
    });
    expect(saved[0]).toMatchObject({
      barcode: '4609999999999',
      name: 'Partial Milk',
      kcalPer100g: 52,
      proteinPer100g: 3.2,
      fatPer100g: 2.5,
      carbsPer100g: 4.7,
    });
  });
});
