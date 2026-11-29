import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppDatabase } from '../../data/database';
import { createBackup, importBackup, parseBackupJson } from '../../data/backupService';
import type { BodyWeightEntry } from '../../domain/types';
import { createTranslator } from '../../i18n/locale';
import { BodyWeightSection } from './BodyWeightSection';

let seq = 0;

describe('BodyWeightSection & backup', () => {
  let db: AppDatabase;

  beforeEach(() => {
    seq += 1;
    db = new AppDatabase(`duebite_weight_test_${Date.now()}_${seq}`);
  });

  afterEach(async () => {
    await db.close();
  });

  it('adds, edits, renders chart, and deletes body weight entries', () => {
    const saved: Array<{ entry: BodyWeightEntry; prev?: string }> = [];
    const deleted: string[] = [];

    const initial: BodyWeightEntry[] = [
      { dateKey: '2026-11-28', weightKg: 74.2, updatedAt: 1000 },
      { dateKey: '2026-11-30', weightKg: 73.8, updatedAt: 2000 },
    ];

    render(
      <BodyWeightSection
        entries={initial}
        defaultDateKey="2026-11-30"
        language="en"
        t={createTranslator('en')}
        onSaveWeight={(entry, prev) => saved.push({ entry, prev })}
        onDeleteWeight={(dateKey) => deleted.push(dateKey)}
      />,
    );

    expect(screen.getByTestId('body-weight-chart')).toBeInTheDocument();
    expect(screen.getByText('73.8 kg')).toBeInTheDocument();
    expect(screen.getByText('74.2 kg')).toBeInTheDocument();

    // Add new measurement
    fireEvent.click(screen.getByTestId('btn-add-weight'));
    fireEvent.change(screen.getByLabelText('Weight (kg) *'), { target: { value: '73,5' } });
    fireEvent.click(screen.getByText('Save'));
    expect(saved).toHaveLength(1);
    expect(saved[0].entry.weightKg).toBe(73.5);

    // Edit first displayed (newest = 2026-11-30)
    fireEvent.click(screen.getAllByLabelText('Edit')[0]);
    fireEvent.change(screen.getByLabelText('Weight (kg) *'), { target: { value: '73.9' } });
    fireEvent.click(screen.getByText('Save'));
    expect(saved).toHaveLength(2);
    expect(saved[1].entry.weightKg).toBe(73.9);

    // Delete first displayed
    fireEvent.click(screen.getAllByLabelText('Delete')[0]);
    expect(deleted).toEqual(['2026-11-30']);
  });

  it('exports and imports body weights in JSON backup without breaking legacy backups', async () => {
    await db.upsertBodyWeight({ dateKey: '2026-11-29', weightKg: 72.4, updatedAt: 100 });
    const backup = await createBackup(db, { dailyKcalGoal: 2000, language: 'en' });
    const parsed = parseBackupJson(JSON.stringify(backup));
    expect(parsed.bodyWeights).toHaveLength(1);
    expect(parsed.bodyWeights[0].weightKg).toBe(72.4);

    await importBackup(db, parsed, 'replace');
    const restored = await db.getAllBodyWeights();
    expect(restored).toHaveLength(1);
    expect(restored[0]).toMatchObject({ dateKey: '2026-11-29', weightKg: 72.4 });
  });
});
