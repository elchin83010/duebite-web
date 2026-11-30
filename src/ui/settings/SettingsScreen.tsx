import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '../../components/Modal';
import { parseBackupJson, type DueBiteBackup, type ImportMode } from '../../data/backupService';
import { ONBOARDING_STEP_GEMINI } from '../../data/onboardingStorage';
import {
  ALTERNATIVE_GEMINI_MODELS,
  DEFAULT_GEMINI_MODEL,
  normalizeGeminiModelName,
} from '../../data/settingsStorage';
import { parsePositiveDouble, formatNumber } from '../../domain/nutritionCalculator';
import type { Translator } from '../../i18n/locale';
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from '../../i18n/strings';
import type { GeminiConnectionTestResult, GeminiErrorReason } from '../../network/geminiFoodClient';

export interface SettingsScreenProps {
  currentLanguage: SupportedLanguage;
  initialDailyGoal: number;
  initialDailyProteinGoal: number | null;
  initialAddActivityToGoal: boolean;
  initialGeminiKey: string;
  initialGeminiModel: string;
  initialUsdaKey: string;
  t: Translator;
  onLanguageSelected: (lang: SupportedLanguage) => void;
  onTestGeminiConnection: (
    apiKey: string,
    model: string,
    signal: AbortSignal,
  ) => Promise<GeminiConnectionTestResult>;
  onSaveSettings: (params: {
    dailyGoal: number;
    dailyProteinGoalG: number | null;
    addActivityToGoal: boolean;
    geminiKey: string;
    geminiModel: string;
    usdaKey: string;
  }) => void;
  onExportBackup: () => Promise<void>;
  onImportBackup: (backup: DueBiteBackup, mode: ImportMode) => Promise<void>;
  onOpenOnboarding?: (initialStep?: number) => void;
}

function mapReason(reason: GeminiErrorReason | null, t: Translator): string {
  switch (reason) {
    case 'INVALID_API_KEY':
      return t('ai_error_invalid_key');
    case 'MODEL_UNAVAILABLE':
      return t('ai_error_model_unavailable');
    case 'RATE_LIMITED':
      return t('ai_rate_limit_error');
    case 'BAD_REQUEST':
      return t('ai_error_bad_request');
    case 'SERVER_UNAVAILABLE':
      return t('ai_error_server_unavailable');
    case 'TIMEOUT':
      return t('ai_error_timeout');
    case 'NETWORK':
      return t('ai_error_network');
    case 'EMPTY_OR_INVALID_RESPONSE':
      return t('ai_error_invalid_response');
    default:
      return t('ai_error_unknown');
  }
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  currentLanguage,
  initialDailyGoal,
  initialDailyProteinGoal,
  initialAddActivityToGoal,
  initialGeminiKey,
  initialGeminiModel,
  initialUsdaKey,
  t,
  onLanguageSelected,
  onTestGeminiConnection,
  onSaveSettings,
  onExportBackup,
  onImportBackup,
  onOpenOnboarding,
}) => {
  const [goalText, setGoalText] = useState(String(initialDailyGoal));
  const [proteinGoalText, setProteinGoalText] = useState(
    initialDailyProteinGoal !== null ? formatNumber(initialDailyProteinGoal) : '',
  );
  const [proteinGoalError, setProteinGoalError] = useState<string | null>(null);
  const [addActivityToGoal, setAddActivityToGoal] = useState(initialAddActivityToGoal);
  const [geminiKey, setGeminiKey] = useState(initialGeminiKey);
  const [geminiModel, setGeminiModel] = useState(initialGeminiModel);
  const [usdaKey, setUsdaKey] = useState(initialUsdaKey);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showUsdaKey, setShowUsdaKey] = useState(false);

  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [testResult, setTestResult] = useState<GeminiConnectionTestResult | null>(null);
  const [testLocalError, setTestLocalError] = useState<string | null>(null);

  const [pendingImport, setPendingImport] = useState<DueBiteBackup | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const testAbortRef = useRef<AbortController | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setGoalText(String(initialDailyGoal));
  }, [initialDailyGoal]);

  useEffect(() => {
    setProteinGoalText(
      initialDailyProteinGoal !== null ? formatNumber(initialDailyProteinGoal) : '',
    );
    setProteinGoalError(null);
  }, [initialDailyProteinGoal]);

  useEffect(() => {
    setAddActivityToGoal(initialAddActivityToGoal);
  }, [initialAddActivityToGoal]);

  useEffect(() => {
    setGeminiKey(initialGeminiKey);
  }, [initialGeminiKey]);

  useEffect(() => {
    setUsdaKey(initialUsdaKey);
  }, [initialUsdaKey]);

  useEffect(() => {
    return () => {
      testAbortRef.current?.abort();
    };
  }, []);

  const quickModels = [DEFAULT_GEMINI_MODEL, ...ALTERNATIVE_GEMINI_MODELS];
  const currentNormalizedModel = normalizeGeminiModelName(geminiModel);

  const handleTestConnection = async () => {
    if (isTestingConnection) return;
    const cleanKey = geminiKey.trim();
    if (!cleanKey) {
      setTestResult(null);
      setTestLocalError(t('ai_missing_key'));
      return;
    }
    const normalizedModel = normalizeGeminiModelName(geminiModel);
    setGeminiModel(normalizedModel);
    setTestLocalError(null);
    setTestResult(null);

    testAbortRef.current?.abort();
    const controller = new AbortController();
    testAbortRef.current = controller;
    setIsTestingConnection(true);

    try {
      const res = await onTestGeminiConnection(cleanKey, normalizedModel, controller.signal);
      if (!controller.signal.aborted) {
        setTestResult(res);
      }
    } catch {
      if (!controller.signal.aborted) {
        setTestLocalError(t('ai_error_unknown'));
      }
    } finally {
      setIsTestingConnection(false);
      if (testAbortRef.current === controller) {
        testAbortRef.current = null;
      }
    }
  };

  const handleSave = () => {
    const trimmedProtein = proteinGoalText.trim();
    let parsedProteinGoal: number | null = null;
    if (trimmedProtein !== '') {
      const p = parsePositiveDouble(trimmedProtein);
      if (p === null) {
        setProteinGoalError(t('error_invalid_protein_goal'));
        return;
      }
      parsedProteinGoal = p;
    }
    setProteinGoalError(null);

    const parsedGoal = Number.parseInt(goalText, 10);
    const goal = Number.isFinite(parsedGoal) && parsedGoal >= 0 ? parsedGoal : 0;
    const normalizedModel = normalizeGeminiModelName(geminiModel);
    setGeminiModel(normalizedModel);
    onSaveSettings({
      dailyGoal: goal,
      dailyProteinGoalG: parsedProteinGoal,
      addActivityToGoal,
      geminiKey: geminiKey.trim(),
      geminiModel: normalizedModel,
      usdaKey: usdaKey.trim(),
    });
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setImportError(null);
    if (!file) return;
    try {
      const text = await file.text();
      const backup = parseBackupJson(text);
      setPendingImport(backup);
    } catch {
      setImportError(t('error_import_invalid'));
    }
  };

  return (
    <div className="stack">
      {/* Language Card */}
      <section className="card stack-sm" style={{ padding: 16 }}>
        <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>
          {t('settings_language_title')}
        </h2>
        <div className="muted text-xs">{t('settings_language_desc')}</div>
        <div className="chip-row" style={{ marginTop: 2 }}>
          {SUPPORTED_LANGUAGES.map((tag) => (
            <button
              key={tag}
              type="button"
              className={`chip ${currentLanguage === tag ? 'selected' : ''}`}
              onClick={() => {
                if (currentLanguage !== tag) {
                  onLanguageSelected(tag);
                }
              }}
            >
              {t(`lang_${tag}`)}
            </button>
          ))}
        </div>
      </section>

      {/* Daily Goal Card */}
      <section className="card stack-sm" style={{ padding: 16 }}>
        <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>
          {t('settings_goal_title')}
        </h2>
        <div className="muted text-xs">{t('settings_goal_desc')}</div>
        <div className="field">
          <label htmlFor="settings-kcal-goal" className="field-label">
            {t('label_daily_kcal_goal')}
          </label>
          <div className="field-input-wrap">
            <input
              id="settings-kcal-goal"
              type="text"
              inputMode="numeric"
              className="field-input"
              value={goalText}
              onChange={(e) => setGoalText(e.target.value.replace(/\D+/g, ''))}
            />
          </div>
        </div>
        <div className="field" style={{ marginTop: 6 }}>
          <label htmlFor="settings-protein-goal" className="field-label">
            {t('label_daily_protein_goal')}
          </label>
          <div className="field-input-wrap">
            <input
              id="settings-protein-goal"
              type="text"
              inputMode="decimal"
              className="field-input"
              value={proteinGoalText}
              placeholder={t('placeholder_daily_protein_goal')}
              onChange={(e) => {
                setProteinGoalText(e.target.value);
                setProteinGoalError(null);
              }}
            />
          </div>
          <span className="field-support">{t('support_daily_protein_goal')}</span>
          {proteinGoalError && <span className="field-error">{proteinGoalError}</span>}
        </div>
        <hr className="divider" style={{ margin: '6px 0' }} />
        <label className="settings-toggle-row" htmlFor="settings-add-activity-to-goal">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 500, fontSize: '0.9rem' }}>
              {t('settings_add_activity_to_goal_title')}
            </div>
            <div className="muted text-xs">{t('settings_add_activity_to_goal_desc')}</div>
          </div>
          <input
            id="settings-add-activity-to-goal"
            type="checkbox"
            className="toggle-checkbox"
            checked={addActivityToGoal}
            onChange={(e) => setAddActivityToGoal(e.target.checked)}
          />
        </label>
      </section>

      {/* API Keys Card */}
      <section className="card stack" style={{ padding: 16 }}>
        <div className="stack-sm" style={{ gap: 4 }}>
          <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>
            {t('settings_api_title')}
          </h2>
          <div className="banner-info">{t('settings_api_desc')}</div>
        </div>

        <div className="field">
          <label htmlFor="settings-gemini-key" className="field-label">
            {t('label_gemini_key')}
          </label>
          <div className="field-input-wrap">
            <input
              id="settings-gemini-key"
              type={showGeminiKey ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              className="field-input"
              value={geminiKey}
              placeholder={t('placeholder_gemini_key')}
              onChange={(e) => {
                setGeminiKey(e.target.value);
                setTestResult(null);
                setTestLocalError(null);
              }}
            />
            <button
              type="button"
              className="btn btn-text text-xs"
              onClick={() => setShowGeminiKey((v) => !v)}
            >
              {showGeminiKey ? t('btn_hide') : t('btn_show')}
            </button>
          </div>
          <span className="field-support">{t('support_gemini_key')}</span>
          {onOpenOnboarding && (
            <div>
              <button
                type="button"
                className="btn btn-text text-xs"
                style={{ paddingLeft: 0 }}
                onClick={() => onOpenOnboarding(ONBOARDING_STEP_GEMINI)}
              >
                {t('gemini_guide_btn_open')}
              </button>
            </div>
          )}
        </div>

        <div className="field">
          <label htmlFor="settings-gemini-model" className="field-label">
            {t('label_gemini_model')}
          </label>
          <div className="field-input-wrap">
            <input
              id="settings-gemini-model"
              type="text"
              autoComplete="off"
              spellCheck={false}
              className="field-input"
              value={geminiModel}
              placeholder={DEFAULT_GEMINI_MODEL}
              onChange={(e) => {
                setGeminiModel(e.target.value);
                setTestResult(null);
                setTestLocalError(null);
              }}
            />
            {currentNormalizedModel !== DEFAULT_GEMINI_MODEL && (
              <button
                type="button"
                className="btn btn-text text-xs"
                onClick={() => {
                  setGeminiModel(DEFAULT_GEMINI_MODEL);
                  setTestResult(null);
                  setTestLocalError(null);
                }}
              >
                {t('btn_default')}
              </button>
            )}
          </div>
          <span className="field-support">{t('support_gemini_model')}</span>
        </div>

        <div className="chip-wrap" style={{ gap: 8 }}>
          {quickModels.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`chip ${currentNormalizedModel === preset ? 'selected' : ''}`}
              onClick={() => {
                setGeminiModel(preset);
                setTestResult(null);
                setTestLocalError(null);
              }}
            >
              {preset}
            </button>
          ))}
        </div>

        <div className="row">
          <button
            type="button"
            className="btn btn-outlined"
            disabled={isTestingConnection}
            onClick={() => void handleTestConnection()}
          >
            {isTestingConnection ? (
              <>
                <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} />
                {t('btn_testing_connection')}
              </>
            ) : (
              t('btn_test_connection')
            )}
          </button>

          {isTestingConnection && (
            <button
              type="button"
              className="btn btn-text"
              onClick={() => {
                testAbortRef.current?.abort();
                testAbortRef.current = null;
                setIsTestingConnection(false);
              }}
            >
              {t('btn_cancel')}
            </button>
          )}
        </div>

        {testLocalError && <div className="field-error">{testLocalError}</div>}

        {testResult &&
          (testResult.success ? (
            <div className="text-primary text-xs" style={{ fontWeight: 600 }}>
              {t('test_connection_ok', testResult.detail, testResult.elapsedMs)}
            </div>
          ) : (
            <div className="field-error">
              {t(
                'test_connection_fail',
                mapReason(testResult.reason, t),
                testResult.detail,
                testResult.elapsedMs,
              )}
            </div>
          ))}

        <div className="field">
          <label htmlFor="settings-usda-key" className="field-label">
            {t('label_usda_key')}
          </label>
          <div className="field-input-wrap">
            <input
              id="settings-usda-key"
              type={showUsdaKey ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              className="field-input"
              value={usdaKey}
              placeholder={t('placeholder_usda_key')}
              onChange={(e) => setUsdaKey(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-text text-xs"
              onClick={() => setShowUsdaKey((v) => !v)}
            >
              {showUsdaKey ? t('btn_hide') : t('btn_show')}
            </button>
          </div>
        </div>
      </section>

      <button type="button" className="btn btn-primary btn-full" onClick={handleSave}>
        {t('btn_save_settings')}
      </button>

      {/* Export / Import Card */}
      <section className="card stack-sm" style={{ padding: 16 }}>
        <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>
          {t('settings_backup_title')}
        </h2>
        <div className="muted text-xs">{t('settings_backup_desc')}</div>
        <input
          ref={importInputRef}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={(e) => void handleImportFileChange(e)}
        />
        <div className="grid-2" style={{ marginTop: 4 }}>
          <button
            type="button"
            className="btn btn-tonal"
            onClick={() => void onExportBackup()}
          >
            {t('btn_export_json')}
          </button>
          <button
            type="button"
            className="btn btn-outlined"
            onClick={() => importInputRef.current?.click()}
          >
            {t('btn_import_json')}
          </button>
        </div>
        {importError && <div className="field-error">{importError}</div>}
      </section>

      {/* Tutorial / Onboarding Card */}
      {onOpenOnboarding && (
        <section className="card stack-sm" style={{ padding: 16 }}>
          <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>
            {t('onboarding_settings_title')}
          </h2>
          <div className="muted text-xs">{t('onboarding_settings_desc')}</div>
          <div style={{ marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-tonal btn-full"
              onClick={() => onOpenOnboarding(0)}
            >
              {t('onboarding_settings_btn_open')}
            </button>
          </div>
        </section>
      )}

      {/* Attribution Card */}
      <section className="card stack-sm" style={{ padding: 16 }}>
        <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>
          {t('settings_attribution_title')}
        </h2>
        <div className="muted text-xs">{t('settings_attribution_desc')}</div>
      </section>

      {/* Import Mode Confirmation Dialog */}
      {pendingImport && (
        <Modal
          title={t('import_mode_title')}
          onDismiss={() => setPendingImport(null)}
          actions={
            <button
              type="button"
              className="btn btn-text"
              onClick={() => setPendingImport(null)}
            >
              {t('btn_cancel')}
            </button>
          }
        >
          <div className="text-sm">
            {t(
              'import_mode_desc',
              pendingImport.diaryEntries.length,
              pendingImport.customFoods.length,
              pendingImport.cachedFoods.length,
              pendingImport.foodHistory.length,
            )}
          </div>
          {(pendingImport.customDishes.length > 0 ||
            pendingImport.bodyWeights.length > 0 ||
            pendingImport.activityEntries.length > 0) && (
            <div className="muted text-xs">
              {t(
                'import_extra_counts',
                pendingImport.customDishes.length,
                pendingImport.bodyWeights.length,
                pendingImport.activityEntries.length,
              )}
            </div>
          )}
          <div className="stack-sm" style={{ marginTop: 6 }}>
            <button
              type="button"
              className="btn btn-primary btn-full"
              onClick={() => {
                const target = pendingImport;
                setPendingImport(null);
                void onImportBackup(target, 'merge');
              }}
            >
              {t('import_mode_merge')}
            </button>
            <button
              type="button"
              className="btn btn-outlined btn-danger btn-full"
              onClick={() => {
                const target = pendingImport;
                setPendingImport(null);
                void onImportBackup(target, 'replace');
              }}
            >
              {t('import_mode_replace')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
};
