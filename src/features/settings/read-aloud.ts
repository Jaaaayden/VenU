export const READ_ALOUD_STORAGE_KEY = 'venu.readAloud';

export const SPEECH_RATES = [0.7, 0.9, 1.1] as const;
export type SpeechRate = (typeof SPEECH_RATES)[number];

export interface ReadAloudSettings {
  enabled: boolean;
  hoverEnabled: boolean;
  rate: SpeechRate;
}

export const DEFAULT_READ_ALOUD_SETTINGS: ReadAloudSettings = {
  enabled: false,
  hoverEnabled: false,
  rate: 0.9,
};

/** Accepts the AsyncStorage value, tolerating old, partial, or malformed settings. */
export function parseReadAloudSettings(raw: unknown): ReadAloudSettings {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      value = null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...DEFAULT_READ_ALOUD_SETTINGS };

  const saved = value as Partial<ReadAloudSettings>;
  const rate = SPEECH_RATES.find(candidate => candidate === saved.rate) ?? DEFAULT_READ_ALOUD_SETTINGS.rate;
  return {
    enabled: saved.enabled === true,
    hoverEnabled: saved.hoverEnabled === true,
    rate,
  };
}

/** Browser speech expects a BCP-47 locale; the app stores short, translated UI-language codes. */
export function speechLocale(language: string): string {
  const base = language.toLowerCase().split(/[-_]/)[0];
  const locales: Record<string, string> = {
    en: 'en-US',
    es: 'es-ES',
    zh: 'zh-CN',
    ko: 'ko-KR',
    tl: 'tl-PH',
    vi: 'vi-VN',
    hy: 'hy-AM',
    fa: 'fa-IR',
    ja: 'ja-JP',
    ru: 'ru-RU',
    ar: 'ar-SA',
    fr: 'fr-FR',
    pt: 'pt-BR',
  };
  return locales[base] ?? 'en-US';
}