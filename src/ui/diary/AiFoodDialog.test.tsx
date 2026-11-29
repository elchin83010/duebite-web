import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppDatabase } from '../../data/database';
import { FoodRepository } from '../../data/foodRepository';
import { AiFoodResolver } from '../../domain/aiFoodResolver';
import { MealType, type DiaryEntry } from '../../domain/types';
import { createTranslator } from '../../i18n/locale';
import { FoodSearchService } from '../../network/foodSearchService';
import { GeminiFoodClient } from '../../network/geminiFoodClient';
import { isSupportedImageFile } from '../../util/imageUtils';
import { AiFoodAnalyzeDialog } from './AiFoodDialog';

let seq = 0;

describe('AiFoodDialog paste, drag-drop, and review editing', () => {
  let db: AppDatabase;

  beforeEach(() => {
    seq += 1;
    db = new AppDatabase(`duebite_ai_dialog_test_${Date.now()}_${seq}`);
  });

  afterEach(async () => {
    await db.close();
  });

  it('validates supported image formats (JPG, PNG, WebP, HEIC) and rejects non-images', () => {
    expect(isSupportedImageFile(new File(['x'], 'meal.jpg', { type: 'image/jpeg' }))).toBe(true);
    expect(isSupportedImageFile(new File(['x'], 'meal.png', { type: 'image/png' }))).toBe(true);
    expect(isSupportedImageFile(new File(['x'], 'meal.webp', { type: 'image/webp' }))).toBe(true);
    expect(isSupportedImageFile(new File(['x'], 'meal.heic', { type: 'image/heic' }))).toBe(true);
    expect(isSupportedImageFile(new File(['x'], 'meal.heic', { type: '' }), 'meal.heic')).toBe(true);
    expect(isSupportedImageFile(new File(['x'], 'notes.pdf', { type: 'application/pdf' }))).toBe(false);
    expect(isSupportedImageFile(new File(['x'], 'doc.txt', { type: 'text/plain' }))).toBe(false);
  });

  it('attaches image via drag-and-drop with highlight, rejects non-image, and allows removing preview', () => {
    const repo = new FoodRepository(db, new FoodSearchService());
    render(
      <AiFoodAnalyzeDialog
        selectedDateKey="2026-11-30"
        initialMealType={MealType.LUNCH}
        geminiApiKey="test-key"
        geminiModel="gemini-3.5-flash-lite"
        usdaApiKey=""
        languageTag="en"
        geminiClient={new GeminiFoodClient()}
        aiFoodResolver={new AiFoodResolver(repo)}
        foodRepository={repo}
        t={createTranslator('en')}
        onDismiss={() => {}}
        onSaveEntries={() => {}}
      />,
    );

    const dropzone = screen.getByTestId('ai-photo-dropzone');
    fireEvent.dragEnter(dropzone, { dataTransfer: { files: [] } });
    expect(dropzone.className).toContain('dragging');

    // Dropping a PDF shows unsupported error
    const pdf = new File(['%PDF'], 'menu.pdf', { type: 'application/pdf' });
    fireEvent.drop(dropzone, { dataTransfer: { files: [pdf], items: [] } });
    expect(screen.getByText('Only JPG, PNG, WebP, or HEIC images are supported.')).toBeInTheDocument();

    // Dropping a PNG attaches preview
    const png = new File(['pngdata'], 'lunch.png', { type: 'image/png' });
    fireEvent.drop(dropzone, { dataTransfer: { files: [png], items: [] } });
    expect(screen.getByText(/Photo attached/)).toBeInTheDocument();

    // Clicking Clear removes photo
    fireEvent.click(screen.getByText('Clear'));
    expect(screen.queryByText(/Photo attached/)).not.toBeInTheDocument();
  });

  it('lets user edit grams, add manual product, recalculate total live, and does not save until confirmed', async () => {
    const geminiMock = new GeminiFoodClient(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      items: [
                        {
                          name: 'Boiled Egg',
                          search_query: 'boiled egg',
                          approx_grams: 100,
                          fallback_kcal_per_100g: 155,
                          fallback_protein_per_100g: 13,
                          fallback_fat_per_100g: 11,
                          fallback_carbs_per_100g: 1.1,
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const searchMock = new FoodSearchService(async () =>
      new Response(JSON.stringify({ foods: [], products: [] }), { status: 200 }),
    );
    const repo = new FoodRepository(db, searchMock);

    const saved: DiaryEntry[][] = [];
    render(
      <AiFoodAnalyzeDialog
        selectedDateKey="2026-11-30"
        initialMealType={MealType.BREAKFAST}
        geminiApiKey="test-key"
        geminiModel="gemini-3.5-flash-lite"
        usdaApiKey=""
        languageTag="en"
        geminiClient={geminiMock}
        aiFoodResolver={new AiFoodResolver(repo)}
        foodRepository={repo}
        t={createTranslator('en')}
        onDismiss={() => {}}
        onSaveEntries={(entries) => saved.push(entries)}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText(/Describe your meal/i), {
      target: { value: '2 boiled eggs' },
    });
    fireEvent.click(screen.getByText('Analyze'));

    await waitFor(() => {
      expect(screen.getByText('Review & edit before saving')).toBeInTheDocument();
    });

    // Nothing saved yet before confirmation
    expect(saved).toHaveLength(0);
    expect(screen.getByText('AI estimate')).toBeInTheDocument();
    expect(screen.getByTestId('ai-review-total')).toHaveTextContent('155 kcal');

    // Change grams to 200 -> recalculates immediately to 310 kcal
    const gramsInputs = screen.getAllByLabelText('Weight (g) *');
    fireEvent.change(gramsInputs[0], { target: { value: '200' } });
    expect(screen.getByTestId('ai-review-total')).toHaveTextContent('310 kcal');

    // Add a manual product before saving
    fireEvent.click(screen.getByText('+ Add manually'));
    const nameInputs = screen.getAllByLabelText('Product name *');
    const kcalInputs = screen.getAllByLabelText('kcal / 100');
    fireEvent.change(nameInputs[1], { target: { value: 'Toast' } });
    fireEvent.change(kcalInputs[1], { target: { value: '250' } });
    expect(screen.getByTestId('ai-review-total')).toHaveTextContent('560 kcal');

    // Confirm save
    fireEvent.click(screen.getByText('Save to diary (2)'));
    expect(saved).toHaveLength(1);
    expect(saved[0]).toHaveLength(2);
    expect(saved[0][0].grams).toBe(200);
    expect(saved[0][1].foodName).toBe('Toast');
  });
});
