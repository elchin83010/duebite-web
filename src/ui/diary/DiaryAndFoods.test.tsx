import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../App';
import { AppDatabase } from '../../data/database';
import { shiftDateKey, todayDateKey } from '../../domain/nutritionCalculator';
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

    const activePage = await screen.findByTestId('diary-active-page');
    expect(await within(activePage).findByText('Nothing logged for this day')).toBeInTheDocument();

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
      expect(within(activePage).getByText('Oatmeal')).toBeInTheDocument();
    });
    // 150g * 350 / 100 = 525 kcal
    expect(within(activePage).getByText('525 kcal')).toBeInTheDocument();

    // Delete and click Undo
    fireEvent.click(within(activePage).getByLabelText('Delete'));
    await waitFor(() => {
      expect(within(activePage).getByText('Nothing logged for this day')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Undo'));
    await waitFor(() => {
      expect(within(activePage).getByText('Oatmeal')).toBeInTheDocument();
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

  it('shares the exact same Recent source and order between Diary + menu and Foods tab, and deleted items stay deleted', async () => {
    const today = todayDateKey();
    await db.upsertFoodHistory({
      historyKey: 'ai_estimate:boba spread',
      foodName: 'Boba spread',
      dbProductName: '',
      barcode: '',
      kcalPer100g: 420,
      proteinPer100g: 4,
      fatPer100g: 22,
      carbsPer100g: 52,
      sourceType: FoodSource.AI_ESTIMATE,
      lastGrams: 30,
      isFavorite: false,
      lastUsedAt: 2000,
    });
    await db.upsertFoodHistory({
      historyKey: 'manual:oats',
      foodName: 'Oats',
      dbProductName: '',
      barcode: '',
      kcalPer100g: 370,
      proteinPer100g: 12,
      fatPer100g: 6,
      carbsPer100g: 60,
      sourceType: FoodSource.MANUAL,
      lastGrams: 50,
      isFavorite: false,
      lastUsedAt: 1000,
    });

    // Ensure today has a diary entry so we don't confuse with empty state
    await db.insertDiaryEntry({
      dateKey: today,
      foodName: 'Boba spread',
      grams: 30,
      kcalPer100g: 420,
      proteinPer100g: 4,
      fatPer100g: 22,
      carbsPer100g: 52,
      sourceType: FoodSource.AI_ESTIMATE,
      isApprox: true,
      createdAt: 2000,
      mealType: MealType.SNACK,
      dbProductName: '',
      barcode: '',
    });

    render(<App database={db} foodSearchService={new FoodSearchService()} />);
    expect(await screen.findByText('Boba spread')).toBeInTheDocument();

    // 1. Check Diary "+" dialog Recent order: Boba spread first, Oats second
    fireEvent.click(screen.getByLabelText('Add to diary'));
    const addDialog = await screen.findByRole('dialog');
    expect(within(addDialog).getByText('Boba spread')).toBeInTheDocument();
    expect(within(addDialog).getByText('Oats')).toBeInTheDocument();
    fireEvent.click(within(addDialog).getByText('Cancel'));

    // 2. Switch to Foods tab -> Boba spread and Oats appear in Recent in the same order
    fireEvent.click(screen.getByText('Foods'));
    expect(await screen.findByText('Recent')).toBeInTheDocument();
    const bobaEl = screen.getByText('Boba spread');
    const oatsEl = screen.getByText('Oats');
    expect(bobaEl.compareDocumentPosition(oatsEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // 3. Delete Boba spread from Recent on Foods tab -> removed from both Foods and Diary "+" menu
    const bobaCard = bobaEl.closest('.card') as HTMLElement;
    fireEvent.click(within(bobaCard).getByLabelText('Delete'));
    await waitFor(() => {
      expect(screen.queryByText('Boba spread')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Diary'));
    fireEvent.click(screen.getByLabelText('Add to diary'));
    const addDialogAfter = await screen.findByRole('dialog');
    expect(within(addDialogAfter).queryByText('Boba spread')).not.toBeInTheDocument();
    expect(within(addDialogAfter).getByText('Oats')).toBeInTheDocument();
  });

  it('shows explicit Today button only off today, supports swipe day navigation, and copies past entries to today with Undo', async () => {
    const today = todayDateKey();
    const yesterday = shiftDateKey(today, -1);

    await db.insertDiaryEntry({
      dateKey: yesterday,
      foodName: 'Yesterday Toast',
      grams: 60,
      kcalPer100g: 260,
      proteinPer100g: 9,
      fatPer100g: 3,
      carbsPer100g: 49,
      sourceType: FoodSource.MANUAL,
      isApprox: false,
      createdAt: 1000,
      mealType: MealType.BREAKFAST,
      dbProductName: '',
      barcode: '',
    });

    render(<App database={db} foodSearchService={new FoodSearchService()} />);

    // On today: Today return button is NOT shown
    const activePageToday = await screen.findByTestId('diary-active-page');
    expect(await within(activePageToday).findByText('Nothing logged for this day')).toBeInTheDocument();
    expect(screen.queryByTestId('btn-back-to-today')).not.toBeInTheDocument();

    // Edge touch (clientX = 10) must NOT trigger swipe (preserves system back gesture)
    const viewport = screen.getByTestId('diary-pager-viewport');
    fireEvent.touchStart(viewport, { touches: [{ clientX: 10, clientY: 200 }] });
    fireEvent.touchMove(viewport, { touches: [{ clientX: 160, clientY: 205 }] });
    fireEvent.touchEnd(viewport);
    expect(screen.queryByTestId('btn-back-to-today')).not.toBeInTheDocument();

    // Vertical scroll must NOT trigger swipe
    fireEvent.touchStart(viewport, { touches: [{ clientX: 180, clientY: 200 }] });
    fireEvent.touchMove(viewport, { touches: [{ clientX: 190, clientY: 360 }] });
    fireEvent.touchEnd(viewport);
    expect(screen.queryByTestId('btn-back-to-today')).not.toBeInTheDocument();

    // Swipe right (from x=60 to x=220) -> goes to Yesterday
    fireEvent.touchStart(viewport, { touches: [{ clientX: 60, clientY: 200 }] });
    fireEvent.touchMove(viewport, { touches: [{ clientX: 220, clientY: 205 }] });
    fireEvent.touchEnd(viewport);

    // Explicit Today button appears and Yesterday Toast is visible
    expect(await screen.findByTestId('btn-back-to-today')).toBeInTheDocument();
    expect(await screen.findByText('Yesterday Toast')).toBeInTheDocument();

    // Copy meal to today via "Add to today" button on meal header
    fireEvent.click(screen.getByText('Add to today'));
    const copyDialog = await screen.findByRole('dialog');
    expect(within(copyDialog).getByText('Yesterday Toast')).toBeInTheDocument();
    fireEvent.click(within(copyDialog).getByText('Copy (1)'));

    await waitFor(() => {
      expect(screen.getByText('Added to today: 1')).toBeInTheDocument();
    });

    // Source day unchanged; Today now has 1 entry
    expect(await db.getDiaryEntriesForDate(yesterday)).toHaveLength(1);
    expect(await db.getDiaryEntriesForDate(today)).toHaveLength(1);

    // Clicking Undo removes the copied entry from Today
    fireEvent.click(screen.getByText('Undo'));
    await waitFor(async () => {
      expect(await db.getDiaryEntriesForDate(today)).toHaveLength(0);
    });

    // Clicking explicit Today button returns to Today and hides the Today button
    fireEvent.click(screen.getByTestId('btn-back-to-today'));
    await waitFor(() => {
      expect(screen.queryByTestId('btn-back-to-today')).not.toBeInTheDocument();
    });
  });
});
