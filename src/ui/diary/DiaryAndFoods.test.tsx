import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../App';
import { AppDatabase } from '../../data/database';
import { FoodSearchService } from '../../network/foodSearchService';

let dbSeq = 0;

describe('Diary and Foods screens', () => {
  let db: AppDatabase;

  beforeEach(() => {
    dbSeq += 1;
    localStorage.clear();
    localStorage.setItem('duebite_app_language', 'en');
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
});
