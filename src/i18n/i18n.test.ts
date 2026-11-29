import { describe, expect, it } from 'vitest';
import { STRINGS, SUPPORTED_LANGUAGES } from './strings';
import { detectSystemLanguage, normalizeLanguage, translate } from './locale';

describe('i18n', () => {
  it('has complete key parity across en, ru, and tr', () => {
    const enKeys = Object.keys(STRINGS.en).sort();
    for (const lang of SUPPORTED_LANGUAGES) {
      const langKeys = Object.keys(STRINGS[lang]).sort();
      expect(langKeys).toEqual(enKeys);
      for (const key of enKeys) {
        expect(STRINGS[lang][key as keyof typeof STRINGS.en].trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('normalizes language tags and detects system language with en fallback', () => {
    expect(normalizeLanguage('ru-RU')).toBe('ru');
    expect(normalizeLanguage('tr_TR')).toBe('tr');
    expect(normalizeLanguage('en-US')).toBe('en');
    expect(normalizeLanguage('de-DE')).toBeNull();

    expect(detectSystemLanguage({ languages: ['de-DE', 'ru-RU'], language: 'de-DE' })).toBe('ru');
    expect(detectSystemLanguage({ languages: ['tr-TR'], language: 'tr-TR' })).toBe('tr');
    expect(detectSystemLanguage({ languages: ['fr-FR'], language: 'fr-FR' })).toBe('en');
  });

  it('interpolates positional placeholders', () => {
    expect(translate('en', 'diary_added_snackbar', 'Apple', '150')).toBe('Added: Apple (150 g)');
    expect(translate('ru', 'diary_goal_progress', '1200', '2000')).toBe('1200 / 2000 ккал');
    expect(translate('tr', 'ai_btn_save_all', 3)).toBe('Günlüğe kaydet (3)');
  });
});
