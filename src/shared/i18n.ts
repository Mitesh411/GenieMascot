import type { SupportedLanguage } from './types';
import { en, type MessageKey } from './locales/en';
import { es } from './locales/es';
import { fr } from './locales/fr';
import { de } from './locales/de';
import { ja } from './locales/ja';
import { hi } from './locales/hi';

export type { MessageKey } from './locales/en';

/**
 * N-12: one dictionary per language. Non-English locales are typed Record<MessageKey, string>,
 * so `tsc` fails when a key is missing; tests/i18n.test.ts also checks placeholders.
 */
export const LOCALES: Record<SupportedLanguage, Record<MessageKey, string>> = { en, es, fr, de, ja, hi };

export const SUPPORTED_LANGUAGES: SupportedLanguage[] = ['en', 'es', 'fr', 'de', 'ja', 'hi'];

/** Each language's own name, shown in the language picker. */
export const LANGUAGE_NATIVE_NAMES: Record<SupportedLanguage, string> = {
  en: 'English',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  ja: '日本語',
  hi: 'हिन्दी',
};

/** BCP-47 tag used for <html lang> and Intl formatting. */
export const LANGUAGE_TAGS: Record<SupportedLanguage, string> = {
  en: 'en-US',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  ja: 'ja-JP',
  hi: 'hi-IN',
};

export type TranslateVars = Record<string, string | number>;

export function interpolate(template: string, vars?: TranslateVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
  );
}

export function translate(lang: SupportedLanguage, key: MessageKey, vars?: TranslateVars): string {
  const dict = LOCALES[lang] ?? LOCALES.en;
  return interpolate(dict[key] ?? LOCALES.en[key] ?? key, vars);
}

export type Translator = (key: MessageKey, vars?: TranslateVars) => string;

export function makeTranslator(lang: SupportedLanguage): Translator {
  return (key, vars) => translate(lang, key, vars);
}

/** Placeholder names used in a template, sorted (for parity checks). */
export function placeholdersOf(template: string): string[] {
  return Array.from(new Set(Array.from(template.matchAll(/\{(\w+)\}/g), (m) => m[1]))).sort();
}

export { en };
