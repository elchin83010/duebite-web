import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../App';
import { AppDatabase } from '../../data/database';
import { todayDateKey } from '../../domain/nutritionCalculator';
import { FoodSource, MealType } from '../../domain/types';
import { FoodSearchService } from '../../network/foodSearchService';

let dbSeq = 0;

describe('Diary and Foods screens', () => {
  let db: AppDatabase;

  beforeEach(() => {
    dbSeq += 1;
    localStorage.clear();
    localStorage.setItem('duebite_app_language', 'en');
    localStorage.setItem('duebite_onboarding_completed', 'true');
    db = new AppDatabase(`duebite_ui_test_${Date.now()}_${dbSeq}`);
  });

  afterEach(async () => {
    await db.close();
  });

  it('adds a manual diary entry, computes totals, deletes with Undo, and restores it', async () => {
    render(<App database={db} foodSearchService={new FoodSearchService()} />);

    expect(await screen.findByText('Nothing logged for this day')).toBeInTheDocument();

    // Open FAB -> Enter manually
    fireEvent.click(screen.getByLabelText('Add to diary'));
    fireEvent.click(screen.getByText('Enter manually'));

    fireEvent.change(screen.getByLabelText('Product name *'), { target: { value: 'Oatmeal' } });
    fireEvent.change(screen.getByLabelText('Weight (g) *'), { target: { value: '150' } });
    fireEvent.change(screen.getByLabelText('Calories (kcal / 100 g) *'), {
      target: { value: '350' },
    });
    fireEvent.change(screen.getByLabelText('P'), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('F'), { target: { value: '6' } });
    fireEvent.change(screen.getByLabelText('C'), { target: { value: '60' } });

    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => {
      expect(screen.getByText('Oatmeal')).toBeInTheDocument();
    });
    // 150g * 350 / 100 = 525 kcal
    expect(screen.getByText('525 kcal')).toBeInTheDocument();

    // Delete and click Undo
    fireEvent.click(screen.getByLabelText('Delete'));
    await waitFor(() => {
      expect(screen.getByText('Nothing logged for this day')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Undo'));
    await waitFor(() => {
      expect(screen.getByText('Oatmeal')).toBeInTheDocument();
    });
  });

  it('creates a custom food on Foods tab and logs it to diary', async () => {
    render(<App database={db} foodSearchService={new FoodSearchService()} />);

    fireEvent.click(screen.getByText('Foods'));
    expect(await screen.findByText('My products')).toBeInTheDocument();

    fireEvent.click(screen.getAllByText('Add')[0]);
    fireEvent.change(screen.getByLabelText('Product name *'), { target: { value: 'Protein Shake' } });
    fireEvent.change(screen.getByLabelText('Calories (kcal / 100 g) *'), {
      target: { value: '120' },
    });
    fireEvent.change(screen.getByLabelText('Protein (g / 100 g)'), { target: { value: '24' } });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => {
      expect(screen.getByText('Protein Shake')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('+ Diary'));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Weight (g) *'), { target: { value: '250' } });
    fireEvent.click(within(dialog).getByText('Add'));

    await waitFor(() => {
      expect(screen.getByText('Added: Protein Shake (250 g)')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Diary'));
    await waitFor(() => {
      expect(screen.getByText('Protein Shake')).toBeInTheDocument();
      expect(screen.getByText('300 kcal')).toBeInTheDocument();
    });
  });

  it('shows daily protein goal progress, remaining, and handles exceeding goal without error', async () => {
    await db.setDailyProteinGoal(50);
    render(<App database={db} foodSearchService={new FoodSearchService()} />);

    const proteinGoalBox = await screen.findByTestId('diary-protein-goal');
    expect(proteinGoalBox).toHaveTextContent('Protein: 0 / 50 g');
    expect(proteinGoalBox).toHaveTextContent('Remaining: 50 g');

    // Add 200g food with 30g protein/100g -> 60g protein (+10g over goal)
    fireEvent.click(screen.getByLabelText('Add to diary'));
    fireEvent.click(screen.getByText('Enter manually'));
    fireEvent.change(screen.getByLabelText('Product name *'), { target: { value: 'Chicken' } });
    fireEvent.change(screen.getByLabelText('Weight (g) *'), { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText('Calories (kcal / 100 g) *'), {
      target: { value: '165' },
    });
    fireEvent.change(screen.getByLabelText('P'), { target: { value: '30' } });
    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => {
      expect(screen.getByTestId('diary-protein-goal')).toHaveTextContent('Protein: 60 / 50 g');
      expect(screen.getByTestId('diary-protein-goal')).toHaveTextContent('Goal met (+10 g)');
    });
  });

  it('displays fixed pcs unit for portions while preserving legacy portionName in IndexedDB', async () => {
    const today = todayDateKey();
    await db.insertDiaryEntry({
      dateKey: today,
      foodName: 'Boiled Egg',
      grams: 120,
      kcalPer100g: 155,
      proteinPer100g: 13,
      fatPer100g: 11,
      carbsPer100g: 1.1,
      sourceType: FoodSource.AI_ESTIMATE,
      isApprox: true,
      createdAt: 1000,
      mealType: MealType.BREAKFAST,
      dbProductName: '',
      barcode: '',
      portionName: 'egg_legacy_unit',
      portionGrams: 60,
      portionCount: 2,
    });

    render(<App database={db} foodSearchService={new FoodSearchService()} />);

    // Displays "2 pcs (120 g)", NEVER "egg_legacy_unit"
    expect(await screen.findByText('2 pcs (120 g)')).toBeInTheDocument();
    expect(screen.queryByText(/egg_legacy_unit/)).not.toBeInTheDocument();

    // Check diary row layout: Repeat + Delete grouped right with 48px targets, ≈ in non-wrapping group
    const repeatBtn = screen.getByLabelText('Repeat');
    const deleteBtn = screen.getByLabelText('Delete');
    expect(repeatBtn).toHaveAttribute('title', 'Repeat');
    expect(repeatBtn.className).toContain('icon-btn-48');
    expect(deleteBtn.className).toContain('icon-btn-48');
    expect(screen.queryByText('Replace product')).not.toBeInTheDocument();

    const approxBadge = screen.getByText('≈');
    const badgeGroup = approxBadge.closest('.diary-source-badge-group');
    expect(badgeGroup).not.toBeNull();
    expect(badgeGroup).toHaveTextContent('AI estimate');
    expect(badgeGroup).toHaveTextContent('≈');

    // Open edit modal: Pieces mode active, no unit-name field, increment count to 3 and save
    fireEvent.click(screen.getByText('Boiled Egg'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Count *')).toHaveValue('2');
    expect(within(dialog).getByLabelText('1 pcs weight (g) *')).toHaveValue('60');
    // "Replace product" is inside the edit dialog
    expect(within(dialog).getByText('Replace product')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByLabelText('Increase'));
    fireEvent.click(within(dialog).getByText('Save'));

    await waitFor(() => {
      expect(screen.getByText('3 pcs (180 g)')).toBeInTheDocument();
    });

    // Legacy portionName is still preserved in IndexedDB
    const stored = await db.getDiaryEntriesForDate(today);
    expect(stored[0].portionName).toBe('egg_legacy_unit');
    expect(stored[0].portionCount).toBe(3);
    expect(stored[0].grams).toBe(180);
  });

  it('supports adding, editing, and deleting activity with Undo from card and + menu', async () => {
    const today = todayDateKey();
    await db.upsertBodyWeight({ dateKey: today, weightKg: 70, updatedAt: Date.now() });

    render(<App database={db} foodSearchService={new FoodSearchService()} />);

    const activityCard = await screen.findByTestId('diary-activity-card');
    expect(within(activityCard).getByText('No activity logged yet')).toBeInTheDocument();

    // Check Activity item also exists inside + menu
    fireEvent.click(screen.getByLabelText('Add to diary'));
    const addMenu = screen.getByRole('dialog');
    expect(within(addMenu).getByText('Activity')).toBeInTheDocument();
    fireEvent.click(within(addMenu).getByText('Cancel'));

    // Add activity via prominent "+ Activity" button using MET formula
    fireEvent.click(within(activityCard).getByText('+ Activity'));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByText('Running'));
    fireEvent.change(within(dialog).getByLabelText('Duration (min) *'), { target: { value: '30' } });
    // MET 9.8 * 70 kg * 0.5 h = 343 kcal
    expect(within(dialog).getByTestId('activity-met-preview')).toHaveTextContent('343 kcal');
    fireEvent.click(within(dialog).getByText('Save'));

    await waitFor(() => {
      expect(within(activityCard).getByText('Running')).toBeInTheDocument();
      expect(within(activityCard).getByText('-343 kcal')).toBeInTheDocument();
    });

    // Delete with Undo
    fireEvent.click(within(activityCard).getByLabelText('Delete'));
    await waitFor(() => {
      expect(within(activityCard).getByText('No activity logged yet')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Undo'));
    await waitFor(() => {
      expect(within(activityCard).getByText('Running')).toBeInTheDocument();
    });
  });

  it('opens About Developer modal from left top-bar circular icon with mailto and safe GitHub link', async () => {
    render(<App database={db} foodSearchService={new FoodSearchService()} />);

    const devBtn = screen.getByLabelText('About developer');
    fireEvent.click(devBtn);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Made by elchin83010')).toBeInTheDocument();
    expect(within(dialog).getByText(/Version 1\.0\.0/)).toBeInTheDocument();

    const emailLink = within(dialog).getByRole('link', { name: 'elchinbrave83010@gmail.com' });
    expect(emailLink).toHaveAttribute('href', 'mailto:elchinbrave83010@gmail.com');

    const githubLink = within(dialog).getByRole('link', { name: 'https://github.com/elchin83010' });
    expect(githubLink).toHaveAttribute('href', 'https://github.com/elchin83010');
    expect(githubLink).toHaveAttribute('target', '_blank');
    expect(githubLink.getAttribute('rel')).toContain('noopener');
  });
});
