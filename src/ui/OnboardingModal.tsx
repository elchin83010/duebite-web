import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '../components/Modal';
import {
  ONBOARDING_TOTAL_STEPS,
  clampOnboardingStep,
} from '../data/onboardingStorage';
import { normalizeGeminiModelName } from '../data/settingsStorage';
import { formatNumber, parsePositiveDouble } from '../domain/nutritionCalculator';
import type { Translator } from '../i18n/locale';
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from '../i18n/strings';
import type {
  GeminiConnectionTestResult,
  GeminiErrorReason,
} from '../network/geminiFoodClient';

export const AI_STUDIO_API_KEY_URL = 'https://aistudio.google.com/apikey';

export interface OnboardingModalProps {
  initialStep: number;
  currentLanguage: SupportedLanguage;
  initialDailyGoal: number;
  initialDailyProteinGoal: number | null;
  initialGeminiKey: string;
  currentGeminiModel: string;
  initialUsdaKey: string;
  t: Translator;
  onStepChange: (step: number) => void;
  onLanguageSelected: (lang: SupportedLanguage) => void;
  onSaveGoals: (dailyGoal: number, dailyProteinGoalG: number | null) => Promise<void> | void;
  onSaveGeminiKey: (apiKey: string) => void;
  onSaveUsdaKey: (apiKey: string) => void;
  onTestGeminiConnection: (
    apiKey: string,
    model: string,
    signal: AbortSignal,
  ) => Promise<GeminiConnectionTestResult>;
  onFinish: () => void;
  onSkip: () => void;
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

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  initialStep,
  currentLanguage,
  initialDailyGoal,
  initialDailyProteinGoal,
  initialGeminiKey,
  currentGeminiModel,
  initialUsdaKey,
  t,
  onStepChange,
  onLanguageSelected,
  onSaveGoals,
  onSaveGeminiKey,
  onSaveUsdaKey,
  onTestGeminiConnection,
  onFinish,
  onSkip,
}) => {
  const [step, setStep] = useState<number>(() => clampOnboardingStep(initialStep));

  // Goals state
  const [goalText, setGoalText] = useState<string>(String(initialDailyGoal));
  const [proteinGoalText, setProteinGoalText] = useState<string>(
    initialDailyProteinGoal !== null ? formatNumber(initialDailyProteinGoal) : '',
  );
  const [proteinGoalError, setProteinGoalError] = useState<string | null>(null);

  // Gemini key state (no prefix check — accept any trimmed key)
  const [geminiKey, setGeminiKey] = useState<string>(initialGeminiKey);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<GeminiConnectionTestResult | null>(null);
  const [testLocalError, setTestLocalError] = useState<string | null>(null);
  const testAbortRef = useRef<AbortController | null>(null);

  // USDA key state (no prefix check — accept any trimmed key)
  const [usdaKey, setUsdaKey] = useState<string>(initialUsdaKey);
  const [showUsdaKey, setShowUsdaKey] = useState(false);

  useEffect(() => {
    return () => {
      testAbortRef.current?.abort();
    };
  }, []);

  const persistCurrentStepInputs = async (): Promise<boolean> => {
    if (step === 2) {
      const trimmedProtein = proteinGoalText.trim();
      let parsedProtein: number | null = null;
      if (trimmedProtein !== '') {
        const p = parsePositiveDouble(trimmedProtein);
        if (p === null) {
          setProteinGoalError(t('error_invalid_protein_goal'));
          return false;
        }
        parsedProtein = p;
      }
      setProteinGoalError(null);
      const parsedGoal = Number.parseInt(goalText, 10);
      const safeGoal = Number.isFinite(parsedGoal) && parsedGoal >= 0 ? parsedGoal : 0;
      await onSaveGoals(safeGoal, parsedProtein);
    } else if (step === 3) {
      const trimmed = geminiKey.trim();
      if (trimmed !== initialGeminiKey.trim() || trimmed.length > 0) {
        onSaveGeminiKey(trimmed);
      }
    } else if (step === 4) {
      const trimmed = usdaKey.trim();
      if (trimmed !== initialUsdaKey.trim() || trimmed.length > 0) {
        onSaveUsdaKey(trimmed);
      }
    }
    return true;
  };

  const goToStep = (next: number) => {
    testAbortRef.current?.abort();
    testAbortRef.current = null;
    setIsTesting(false);
    const clamped = clampOnboardingStep(next);
    setStep(clamped);
    onStepChange(clamped);
  };

  const handleNext = async () => {
    const ok = await persistCurrentStepInputs();
    if (!ok) return;
    if (step >= ONBOARDING_TOTAL_STEPS - 1) {
      onFinish();
    } else {
      goToStep(step + 1);
    }
  };

  const handleBack = () => {
    if (step > 0) {
      setProteinGoalError(null);
      goToStep(step - 1);
    }
  };

  const handleTestGemini = async () => {
    if (isTesting) return;
    const cleanKey = geminiKey.trim();
    if (!cleanKey) {
      setTestResult(null);
      setTestLocalError(t('ai_missing_key'));
      return;
    }
    setTestLocalError(null);
    setTestResult(null);
    testAbortRef.current?.abort();
    const controller = new AbortController();
    testAbortRef.current = controller;
    setIsTesting(true);
    try {
      const res = await onTestGeminiConnection(
        cleanKey,
        normalizeGeminiModelName(currentGeminiModel),
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setTestResult(res);
      }
    } catch {
      if (!controller.signal.aborted) {
        setTestLocalError(t('ai_error_unknown'));
      }
    } finally {
      setIsTesting(false);
      if (testAbortRef.current === controller) {
        testAbortRef.current = null;
      }
    }
  };

  const stepTitles = [
    t('onboarding_lang_title'),
    t('onboarding_features_title'),
    t('onboarding_goals_title'),
    t('onboarding_gemini_title'),
    t('onboarding_usda_title'),
    t('onboarding_privacy_title'),
    t('onboarding_pwa_title'),
  ];

  const progressPct = ((step + 1) / ONBOARDING_TOTAL_STEPS) * 100;
  const isLastStep = step === ONBOARDING_TOTAL_STEPS - 1;

  return (
    <Modal
      title={stepTitles[step]}
      onDismiss={onSkip}
      actions={
        <div className="onboarding-actions">
          <button type="button" className="btn btn-text" onClick={onSkip}>
            {t('onboarding_btn_skip')}
          </button>
          <div className="row" style={{ gap: 6 }}>
            {step > 0 && (
              <button type="button" className="btn btn-outlined" onClick={handleBack}>
                {t('onboarding_btn_back')}
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleNext()}
            >
              {isLastStep ? t('onboarding_btn_done') : t('onboarding_btn_next')}
            </button>
          </div>
        </div>
      }
    >
      <div className="onboarding-progress" data-testid="onboarding-step-indicator">
        <div className="row-between text-xs muted">
          <span>{t('onboarding_step_indicator', step + 1, ONBOARDING_TOTAL_STEPS)}</span>
        </div>
        <div className="progress-track" style={{ height: 6 }}>
          <div className="progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      {/* Step 0: Language */}
      {step === 0 && (
        <div className="stack" data-testid="onboarding-step-lang">
          <div className="text-sm muted">{t('onboarding_lang_desc')}</div>
          <div className="onboarding-lang-grid" role="group" aria-label={t('settings_language_title')}>
            {SUPPORTED_LANGUAGES.map((tag) => (
              <button
                key={tag}
                type="button"
                className={`btn ${currentLanguage === tag ? 'btn-primary' : 'btn-outlined'} onboarding-lang-btn`}
                aria-pressed={currentLanguage === tag}
                onClick={() => onLanguageSelected(tag)}
              >
                {t(`lang_${tag}`)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Step 1: Features */}
      {step === 1 && (
        <div className="stack-sm" data-testid="onboarding-step-features">
          <div className="text-sm muted">{t('onboarding_features_intro')}</div>
          <ul className="onboarding-feature-list">
            <li>{t('onboarding_feature_diary')}</li>
            <li>{t('onboarding_feature_foods')}</li>
            <li>{t('onboarding_feature_barcode')}</li>
            <li>{t('onboarding_feature_ai')}</li>
            <li>{t('onboarding_feature_progress')}</li>
          </ul>
        </div>
      )}

      {/* Step 2: Daily Goals */}
      {step === 2 && (
        <div className="stack-sm" data-testid="onboarding-step-goals">
          <div className="text-sm muted">{t('onboarding_goals_desc')}</div>
          <div className="field">
            <label htmlFor="onboarding-kcal-goal" className="field-label">
              {t('label_daily_kcal_goal')}
            </label>
            <div className="field-input-wrap">
              <input
                id="onboarding-kcal-goal"
                type="text"
                inputMode="numeric"
                className="field-input"
                value={goalText}
                onChange={(e) => setGoalText(e.target.value.replace(/\D+/g, ''))}
              />
            </div>
            <span className="field-support">{t('settings_goal_desc')}</span>
          </div>

          <div className="field" style={{ marginTop: 4 }}>
            <label htmlFor="onboarding-protein-goal" className="field-label">
              {t('label_daily_protein_goal')}
            </label>
            <div className="field-input-wrap">
              <input
                id="onboarding-protein-goal"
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
        </div>
      )}

      {/* Step 3: Gemini API Key */}
      {step === 3 && (
        <div className="stack-sm" data-testid="onboarding-step-gemini">
          <div className="text-sm muted">{t('onboarding_gemini_intro')}</div>

          <div className="stack-sm" style={{ gap: 6 }}>
            <div className="text-xs" style={{ fontWeight: 600 }}>
              {t('onboarding_gemini_step_1')}
            </div>
            <a
              href={AI_STUDIO_API_KEY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-tonal btn-full"
              style={{ textDecoration: 'none' }}
            >
              {t('gemini_guide_btn_open_aistudio')}
            </a>
            <div className="text-xs">{t('onboarding_gemini_step_2')}</div>
            <div className="text-xs">{t('onboarding_gemini_step_3')}</div>
          </div>

          <div className="field" style={{ marginTop: 4 }}>
            <label htmlFor="onboarding-gemini-key" className="field-label">
              {t('label_gemini_key')}
            </label>
            <div className="field-input-wrap">
              <input
                id="onboarding-gemini-key"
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
          </div>

          <div className="row">
            <button
              type="button"
              className="btn btn-outlined"
              disabled={isTesting}
              onClick={() => void handleTestGemini()}
            >
              {isTesting ? (
                <>
                  <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} />
                  {t('btn_testing_connection')}
                </>
              ) : (
                t('gemini_guide_btn_verify')
              )}
            </button>
            {isTesting && (
              <button
                type="button"
                className="btn btn-text"
                onClick={() => {
                  testAbortRef.current?.abort();
                  testAbortRef.current = null;
                  setIsTesting(false);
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

          <div className="banner-info">{t('onboarding_gemini_optional_note')}</div>
        </div>
      )}

      {/* Step 4: USDA API Key */}
      {step === 4 && (
        <div className="stack-sm" data-testid="onboarding-step-usda">
          <div className="text-sm muted">{t('onboarding_usda_desc')}</div>
          <div className="field" style={{ marginTop: 4 }}>
            <label htmlFor="onboarding-usda-key" className="field-label">
              {t('label_usda_key')}
            </label>
            <div className="field-input-wrap">
              <input
                id="onboarding-usda-key"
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
          <div className="banner-info">{t('onboarding_usda_optional_note')}</div>
        </div>
      )}

      {/* Step 5: Privacy & Local Storage */}
      {step === 5 && (
        <div className="stack-sm" data-testid="onboarding-step-privacy">
          <div className="surface-tonal stack-sm" style={{ padding: 12 }}>
            <div className="text-sm">{t('onboarding_privacy_local')}</div>
            <hr className="divider" />
            <div className="text-sm">{t('onboarding_privacy_keys')}</div>
            <hr className="divider" />
            <div className="text-sm">{t('onboarding_privacy_ai')}</div>
          </div>
        </div>
      )}

      {/* Step 6: Add to Home Screen (PWA) */}
      {step === 6 && (
        <div className="stack-sm" data-testid="onboarding-step-pwa">
          <div className="text-sm muted">{t('onboarding_pwa_intro')}</div>
          <div className="surface-tonal stack-sm" style={{ padding: 12 }}>
            <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>
              {t('onboarding_pwa_ios_title')}
            </div>
            <div className="text-xs muted">{t('onboarding_pwa_ios_steps')}</div>
          </div>
          <div className="surface-tonal stack-sm" style={{ padding: 12 }}>
            <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>
              {t('onboarding_pwa_android_title')}
            </div>
            <div className="text-xs muted">{t('onboarding_pwa_android_steps')}</div>
          </div>
          <div className="text-xs muted">{t('onboarding_pwa_desktop_note')}</div>
        </div>
      )}
    </Modal>
  );
};
