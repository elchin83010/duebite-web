import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createTranslator } from '../../i18n/locale';
import { SettingsScreen } from './SettingsScreen';

describe('SettingsScreen', () => {
  it('masks API keys by default, toggles visibility, shows honest storage note, and tests connection', async () => {
    const savedCalls: unknown[] = [];

    render(
      <SettingsScreen
        currentLanguage="en"
        initialDailyGoal={2000}
        initialGeminiKey="secret-test-key"
        initialGeminiModel="gemini-3.5-flash-lite"
        initialUsdaKey="usda-test-key"
        t={createTranslator('en')}
        onLanguageSelected={() => {}}
        onTestGeminiConnection={async () => ({
          success: true,
          httpCode: 200,
          reason: null,
          elapsedMs: 120,
          detail: 'HTTP 200',
        })}
        onSaveSettings={(payload) => savedCalls.push(payload)}
        onExportBackup={async () => {}}
        onImportBackup={async () => {}}
      />,
    );

    // Honest browser storage note is displayed
    expect(screen.getByText(/Stored only in this browser/i)).toBeInTheDocument();

    // API key fields are masked (type="password") by default
    const geminiInput = screen.getByLabelText('Gemini API key') as HTMLInputElement;
    const usdaInput = screen.getByLabelText(
      'USDA FoodData Central API key (optional)',
    ) as HTMLInputElement;
    expect(geminiInput.type).toBe('password');
    expect(usdaInput.type).toBe('password');

    // Toggle first Show button -> Gemini becomes visible
    const showButtons = screen.getAllByText('Show');
    fireEvent.click(showButtons[0]);
    expect(geminiInput.type).toBe('text');

    // Switch model preset and test connection
    fireEvent.click(screen.getByText('gemini-3.8-flash'));
    fireEvent.click(screen.getByText('Test connection'));
    await waitFor(() => {
      expect(screen.getByText('Connected • HTTP 200 • 120 ms')).toBeInTheDocument();
    });

    // Save settings
    fireEvent.click(screen.getByText('Save settings'));
    expect(savedCalls).toHaveLength(1);
    expect(savedCalls[0]).toMatchObject({
      dailyGoal: 2000,
      geminiKey: 'secret-test-key',
      geminiModel: 'gemini-3.8-flash',
      usdaKey: 'usda-test-key',
    });
  });
});
