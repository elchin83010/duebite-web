import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IconDiary, IconFoods, IconSettings } from './components/Icons';
import { Snackbar, type SnackbarMessage } from './components/Snackbar';
import { createTranslator, getSavedLanguage, saveLanguage } from './i18n/locale';
import type { SupportedLanguage } from './i18n/strings';

type TabKey = 'diary' | 'foods' | 'settings';

export const App: React.FC = () => {
  const [selectedTab, setSelectedTab] = useState<TabKey>('diary');
  const [language, setLanguage] = useState<SupportedLanguage>(() => getSavedLanguage());
  const [snackbar, setSnackbar] = useState<SnackbarMessage | null>(null);
  const snackbarTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const t = useMemo(() => createTranslator(language), [language]);

  const showSnackbar = useCallback(
    (message: string, options?: { actionLabel?: string; onAction?: () => void; durationMs?: number }) => {
      if (snackbarTimerRef.current !== null) {
        window.clearTimeout(snackbarTimerRef.current);
      }
      const next: SnackbarMessage = {
        id: Date.now(),
        message,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      };
      setSnackbar(next);
      snackbarTimerRef.current = window.setTimeout(() => {
        setSnackbar((current) => (current?.id === next.id ? null : current));
      }, options?.durationMs ?? (options?.actionLabel ? 6000 : 3000));
    },
    [],
  );

  const dismissSnackbar = useCallback(() => {
    if (snackbarTimerRef.current !== null) {
      window.clearTimeout(snackbarTimerRef.current);
      snackbarTimerRef.current = null;
    }
    setSnackbar(null);
  }, []);

  const handleLanguageChange = useCallback(
    (next: SupportedLanguage) => {
      setLanguage(next);
      saveLanguage(next);
      showSnackbar(createTranslator(next)('snackbar_settings_saved'));
    },
    [showSnackbar],
  );

  return (
    <div className="app-shell">
      <header className="top-bar">
        <h1 className="top-bar-title">{t('app_name')}</h1>
      </header>

      <main className="app-main">
        {selectedTab === 'diary' && (
          <div className="card-subtle" style={{ padding: 24, textAlign: 'center' }}>
            <div style={{ fontWeight: 600 }}>{t('diary_empty_title')}</div>
            <div className="muted text-sm" style={{ marginTop: 6 }}>
              {t('diary_empty_desc')}
            </div>
          </div>
        )}
        {selectedTab === 'foods' && (
          <div className="card-subtle" style={{ padding: 24, textAlign: 'center' }}>
            <div style={{ fontWeight: 600 }}>{t('foods_my_title')}</div>
            <div className="muted text-sm" style={{ marginTop: 6 }}>
              {t('foods_empty')}
            </div>
          </div>
        )}
        {selectedTab === 'settings' && (
          <div className="card" style={{ padding: 16 }}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>{t('settings_language_title')}</div>
            <div className="chip-row">
              {(['en', 'ru', 'tr'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  className={`chip ${language === lang ? 'selected' : ''}`}
                  onClick={() => handleLanguageChange(lang)}
                >
                  {t(`lang_${lang}`)}
                </button>
              ))}
            </div>
          </div>
        )}
      </main>

      <Snackbar item={snackbar} onDismiss={dismissSnackbar} />

      <nav className="bottom-nav" aria-label="Main navigation">
        <div className="bottom-nav-inner">
          <button
            type="button"
            className={`nav-item ${selectedTab === 'diary' ? 'active' : ''}`}
            onClick={() => setSelectedTab('diary')}
          >
            <span className="nav-pill">
              <IconDiary size={22} />
            </span>
            <span>{t('tab_diary')}</span>
          </button>
          <button
            type="button"
            className={`nav-item ${selectedTab === 'foods' ? 'active' : ''}`}
            onClick={() => setSelectedTab('foods')}
          >
            <span className="nav-pill">
              <IconFoods size={22} />
            </span>
            <span>{t('tab_foods')}</span>
          </button>
          <button
            type="button"
            className={`nav-item ${selectedTab === 'settings' ? 'active' : ''}`}
            onClick={() => setSelectedTab('settings')}
          >
            <span className="nav-pill">
              <IconSettings size={22} />
            </span>
            <span>{t('tab_settings')}</span>
          </button>
        </div>
      </nav>
    </div>
  );
};

export default App;
