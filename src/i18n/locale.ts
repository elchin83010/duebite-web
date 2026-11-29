import { STRINGS, SUPPORTED_LANGUAGES, type StringKey, type SupportedLanguage } from './strings';

const STORAGE_KEY = 'duebite_app_language';

export function normalizeLanguage(raw: string | null | undefined): SupportedLanguage | null {
  if (!raw) return null;
  const base = raw.trim().toLowerCase().split(/[-_]/)[0];
  if ((SUPPORTED_LANGUAGES as readonly string[]).includes(base)) {
    return base as SupportedLanguage;
  }
  return null;
}

export function detectSystemLanguage(nav?: Pick<Navigator, 'languages' | 'language'>): SupportedLanguage {
  const target = nav ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  if (!target) return 'en';

  const candidates: string[] = [];
  if (Array.isArray(target.languages)) {
    candidates.push(...target.languages);
  }
  if (target.language) {
    candidates.push(target.language);
  }

  for (const cand of candidates) {
    const normalized = normalizeLanguage(cand);
    if (normalized) return normalized;
  }
  return 'en';
}

export function getSavedLanguage(): SupportedLanguage {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    const normalized = normalizeLanguage(saved);
    if (normalized) return normalized;
  } catch {
    // Ignore storage access failures in private browsing modes
  }
  return detectSystemLanguage();
}

export function saveLanguage(lang: SupportedLanguage): void {
  const normalized = normalizeLanguage(lang) ?? 'en';
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, normalized);
    }
  } catch {
    // Ignore storage access failures
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = normalized;
  }
}

export function translate(
  lang: SupportedLanguage,
  key: StringKey,
  ...args: Array<string | number>
): string {
  const table = STRINGS[lang] ?? STRINGS.en;
  let text = table[key] ?? STRINGS.en[key] ?? key;
  args.forEach((arg, index) => {
    text = text.replaceAll(`{${index}}`, String(arg));
  });
  return text;
}

export type Translator = (key: StringKey, ...args: Array<string | number>) => string;

export function createTranslator(lang: SupportedLanguage): Translator {
  return (key, ...args) => translate(lang, key, ...args);
}
