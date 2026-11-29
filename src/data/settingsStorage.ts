export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const ALTERNATIVE_GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash'] as const;

export function normalizeGeminiModelName(raw: string): string {
  const cleaned = raw.trim().replace(/^models\//, '').trim();
  return cleaned.length > 0 ? cleaned : DEFAULT_GEMINI_MODEL;
}

const KEYS = {
  geminiApiKey: 'duebite_gemini_api_key',
  geminiModel: 'duebite_gemini_model',
  usdaApiKey: 'duebite_usda_api_key',
  dailyKcalGoal: 'duebite_daily_kcal_goal',
} as const;

export interface AppSettings {
  dailyKcalGoal: number;
  geminiApiKey: string;
  geminiModel: string;
  usdaApiKey: string;
}

function readStorage(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      if (value.length === 0) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, value);
      }
    }
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export const SettingsStorage = {
  getGeminiApiKey(): string {
    return readStorage(KEYS.geminiApiKey) ?? '';
  },

  setGeminiApiKey(value: string): void {
    writeStorage(KEYS.geminiApiKey, value.trim());
  },

  getGeminiModel(): string {
    return normalizeGeminiModelName(readStorage(KEYS.geminiModel) ?? '');
  },

  setGeminiModel(value: string): void {
    writeStorage(KEYS.geminiModel, normalizeGeminiModelName(value));
  },

  getUsdaApiKey(): string {
    return readStorage(KEYS.usdaApiKey) ?? '';
  },

  setUsdaApiKey(value: string): void {
    writeStorage(KEYS.usdaApiKey, value.trim());
  },

  getDailyKcalGoal(): number {
    const raw = readStorage(KEYS.dailyKcalGoal);
    if (raw === null) return 2000;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 0) return 2000;
    return parsed;
  },

  setDailyKcalGoal(goal: number): void {
    const safe = Number.isFinite(goal) ? Math.max(0, Math.round(goal)) : 0;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(KEYS.dailyKcalGoal, String(safe));
      }
    } catch {
      // Ignore storage errors
    }
  },

  loadAll(): AppSettings {
    return {
      dailyKcalGoal: this.getDailyKcalGoal(),
      geminiApiKey: this.getGeminiApiKey(),
      geminiModel: this.getGeminiModel(),
      usdaApiKey: this.getUsdaApiKey(),
    };
  },

  saveAll(settings: AppSettings): AppSettings {
    const normalizedModel = normalizeGeminiModelName(settings.geminiModel);
    const safeGoal = Math.max(0, Math.round(settings.dailyKcalGoal));
    this.setDailyKcalGoal(safeGoal);
    this.setGeminiApiKey(settings.geminiApiKey);
    this.setGeminiModel(normalizedModel);
    this.setUsdaApiKey(settings.usdaApiKey);
    return {
      dailyKcalGoal: safeGoal,
      geminiApiKey: settings.geminiApiKey.trim(),
      geminiModel: normalizedModel,
      usdaApiKey: settings.usdaApiKey.trim(),
    };
  },
};
