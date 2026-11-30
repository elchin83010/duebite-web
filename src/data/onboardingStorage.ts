export const ONBOARDING_TOTAL_STEPS = 7;
export const ONBOARDING_STEP_GEMINI = 3;

const KEY_COMPLETED = 'duebite_onboarding_completed';
const KEY_STEP = 'duebite_onboarding_step';

function readItem(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeItem(key: string, value: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage failures in private browsing modes
  }
}

export function clampOnboardingStep(step: number): number {
  if (!Number.isFinite(step)) return 0;
  return Math.max(0, Math.min(ONBOARDING_TOTAL_STEPS - 1, Math.trunc(step)));
}

export const OnboardingStorage = {
  isCompleted(): boolean {
    return readItem(KEY_COMPLETED) === 'true';
  },

  markCompleted(): void {
    writeItem(KEY_COMPLETED, 'true');
    writeItem(KEY_STEP, null);
  },

  getSavedStep(): number {
    const raw = readItem(KEY_STEP);
    if (raw === null) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? clampOnboardingStep(parsed) : 0;
  },

  saveStep(step: number): void {
    writeItem(KEY_STEP, String(clampOnboardingStep(step)));
  },

  clearSavedStep(): void {
    writeItem(KEY_STEP, null);
  },
};

export interface OnboardingExistingDataSummary {
  diaryCount: number;
  customFoodCount: number;
  customDishCount: number;
  bodyWeightCount: number;
  activityCount: number;
  historyCount: number;
  hasGeminiKey: boolean;
  hasUsdaKey: boolean;
}

export function hasAnyExistingUserData(summary: OnboardingExistingDataSummary): boolean {
  return (
    summary.diaryCount > 0 ||
    summary.customFoodCount > 0 ||
    summary.customDishCount > 0 ||
    summary.bodyWeightCount > 0 ||
    summary.activityCount > 0 ||
    summary.historyCount > 0 ||
    summary.hasGeminiKey ||
    summary.hasUsdaKey
  );
}

export function shouldAutoShowOnboarding(params: {
  isCompleted: boolean;
  existingData: OnboardingExistingDataSummary;
}): boolean {
  if (params.isCompleted) return false;
  return !hasAnyExistingUserData(params.existingData);
}
