import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { AppDatabase } from '../data/database';
import { OnboardingStorage } from '../data/onboardingStorage';
import { SettingsStorage } from '../data/settingsStorage';
import { todayDateKey } from '../domain/nutritionCalculator';
import { FoodSource, MealType } from '../domain/types';
import { FoodSearchService } from '../network/foodSearchService';
import { GeminiFoodClient } from '../network/geminiFoodClient';

let seq = 0;

describe('First-launch Onboarding Tutorial', () => {
  let db: AppDatabase;

  beforeEach(() => {
    seq += 1;
    localStorage.clear();
    localStorage.setItem('duebite_app_language', 'en');
    db = new AppDatabase(`duebite_onboarding_test_${Date.now()}_${seq}`);
  });

  afterEach(async () => {
    await db.close();
  });

  it('auto-shows on fresh launch, persists progress across reload, and completes full 7-step flow', async () => {
    const testedKeys: string[] = [];
    const mockGeminiFetch: typeof fetch = async (_input, init) => {
      const headers = init?.headers as Record<string, string> | undefined;
      if (headers?.['x-goog-api-key']) {
        testedKeys.push(headers['x-goog-api-key']);
      }
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }),
        { status: 200 },
      );
    };
    const geminiClient = new GeminiFoodClient(mockGeminiFetch);

    const { unmount } = render(
      <App
        database={db}
        foodSearchService={new FoodSearchService()}
        geminiClient={geminiClient}
      />,
    );

    // Step 1: Language selection appears automatically
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Welcome to DueBite')).toBeInTheDocument();
    expect(within(dialog).getByTestId('onboarding-step-indicator')).toHaveTextContent('Step 1 of 7');

    // Step 1 -> Step 2 (Features) -> Step 3 (Goals)
    fireEvent.click(within(dialog).getByText('Next'));
    expect(await within(dialog).findByTestId('onboarding-step-features')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByText('Next'));
    expect(await within(dialog).findByTestId('onboarding-step-goals')).toBeInTheDocument();
    expect(OnboardingStorage.getSavedStep()).toBe(2);

    // Simulate page refresh: unmount and remount -> should resume on Step 3 (index 2)
    unmount();
    render(
      <App
        database={db}
        foodSearchService={new FoodSearchService()}
        geminiClient={geminiClient}
      />,
    );

    const reloadedDialog = await screen.findByRole('dialog');
    expect(within(reloadedDialog).getByTestId('onboarding-step-goals')).toBeInTheDocument();
    expect(within(reloadedDialog).getByTestId('onboarding-step-indicator')).toHaveTextContent(
      'Step 3 of 7',
    );

    // Set calorie & protein goals
    fireEvent.change(within(reloadedDialog).getByLabelText('Daily target (kcal)'), {
      target: { value: '2300' },
    });
    fireEvent.change(within(reloadedDialog).getByLabelText('Daily protein goal (g)'), {
      target: { value: '145' },
    });

    // Go to Step 4: Gemini API key
    fireEvent.click(within(reloadedDialog).getByText('Next'));
    expect(await within(reloadedDialog).findByTestId('onboarding-step-gemini')).toBeInTheDocument();

    // Check Google AI Studio link
    const studioLink = within(reloadedDialog).getByRole('link', {
      name: 'Open aistudio.google.com/apikey',
    });
    expect(studioLink).toHaveAttribute('href', 'https://aistudio.google.com/apikey');
    expect(studioLink).toHaveAttribute('target', '_blank');
    expect(studioLink.getAttribute('rel')).toContain('noopener');

    // Key input is hidden by default, accepts any non-AIza key without prefix restriction
    const geminiInput = within(reloadedDialog).getByLabelText('Gemini API key') as HTMLInputElement;
    expect(geminiInput.type).toBe('password');
    fireEvent.click(within(reloadedDialog).getByText('Show'));
    expect(geminiInput.type).toBe('text');
    fireEvent.change(geminiInput, { target: { value: '  custom-no-prefix-key-123  ' } });

    fireEvent.click(within(reloadedDialog).getByText('Verify'));
    await waitFor(() => {
      expect(within(reloadedDialog).getByText(/Connected • HTTP 200/)).toBeInTheDocument();
    });
    expect(testedKeys).toEqual(['custom-no-prefix-key-123']);

    // Go to Step 5: USDA API key (optional, hidden by default)
    fireEvent.click(within(reloadedDialog).getByText('Next'));
    expect(await within(reloadedDialog).findByTestId('onboarding-step-usda')).toBeInTheDocument();
    const usdaInput = within(reloadedDialog).getByLabelText(
      'USDA FoodData Central API key (optional)',
    ) as HTMLInputElement;
    expect(usdaInput.type).toBe('password');

    // Back works cleanly
    fireEvent.click(within(reloadedDialog).getByText('Back'));
    expect(await within(reloadedDialog).findByTestId('onboarding-step-gemini')).toBeInTheDocument();
    fireEvent.click(within(reloadedDialog).getByText('Next'));
    expect(await within(reloadedDialog).findByTestId('onboarding-step-usda')).toBeInTheDocument();

    // Step 6: Privacy
    fireEvent.click(within(reloadedDialog).getByText('Next'));
    expect(await within(reloadedDialog).findByTestId('onboarding-step-privacy')).toBeInTheDocument();
    expect(within(reloadedDialog).getByText(/IndexedDB and localStorage/i)).toBeInTheDocument();

    // Step 7: PWA Add to Home Screen
    fireEvent.click(within(reloadedDialog).getByText('Next'));
    expect(await within(reloadedDialog).findByTestId('onboarding-step-pwa')).toBeInTheDocument();
    expect(within(reloadedDialog).getByText('iPhone / iPad (Safari)')).toBeInTheDocument();
    expect(within(reloadedDialog).getByText('Android (Chrome)')).toBeInTheDocument();

    // Finish
    fireEvent.click(within(reloadedDialog).getByText('Done'));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    expect(OnboardingStorage.isCompleted()).toBe(true);
    expect(SettingsStorage.getDailyKcalGoal()).toBe(2300);
    expect(SettingsStorage.getGeminiApiKey()).toBe('custom-no-prefix-key-123');
    expect(await db.getDailyProteinGoal()).toBe(145);
  });

  it('does not auto-show for existing users with data, and allows reopening from Settings', async () => {
    await db.insertDiaryEntry({
      dateKey: todayDateKey(),
      foodName: 'Existing Entry',
      grams: 100,
      kcalPer100g: 200,
      proteinPer100g: 10,
      fatPer100g: 5,
      carbsPer100g: 25,
      sourceType: FoodSource.MANUAL,
      isApprox: false,
      createdAt: 1000,
      mealType: MealType.BREAKFAST,
      dbProductName: '',
      barcode: '',
    });

    render(<App database={db} foodSearchService={new FoodSearchService()} />);

    expect(await screen.findByText('Existing Entry')).toBeInTheDocument();
    // Onboarding must NOT pop up over existing data
    await waitFor(() => {
      expect(OnboardingStorage.isCompleted()).toBe(true);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Reopen from Settings
    fireEvent.click(screen.getByText('Settings'));
    const openBtn = await screen.findByText('Open tutorial');
    fireEvent.click(openBtn);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('onboarding-step-lang')).toBeInTheDocument();

    // Switch language live to RU inside tutorial
    fireEvent.click(within(dialog).getByText('RU'));
    expect(within(dialog).getByText('Добро пожаловать в DueBite')).toBeInTheDocument();

    // Skip closes modal without breaking data
    fireEvent.click(within(dialog).getByText('Пропустить'));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Can also jump directly to Gemini step from Settings
    fireEvent.click(screen.getByText('Как получить ключ Gemini'));
    const geminiDialog = await screen.findByRole('dialog');
    expect(within(geminiDialog).getByTestId('onboarding-step-gemini')).toBeInTheDocument();
  });
});
