import React, { createContext, useContext, useEffect, useMemo } from 'react';
import type { SupportedLanguage } from '@shared/types';
import { LANGUAGE_TAGS, makeTranslator, type Translator } from '@shared/i18n';

export interface I18nValue {
  lang: SupportedLanguage;
  /** BCP-47 tag for Intl / toLocale*String. */
  locale: string;
  t: Translator;
}

const I18nContext = createContext<I18nValue>({
  lang: 'en',
  locale: LANGUAGE_TAGS.en,
  t: makeTranslator('en'),
});

/** N-12: provides the UI language to every renderer component and sets <html lang>. */
export const I18nProvider: React.FC<{ lang: SupportedLanguage; children: React.ReactNode }> = ({
  lang,
  children,
}) => {
  const value = useMemo<I18nValue>(
    () => ({ lang, locale: LANGUAGE_TAGS[lang] ?? LANGUAGE_TAGS.en, t: makeTranslator(lang) }),
    [lang]
  );
  useEffect(() => {
    document.documentElement.lang = value.locale;
  }, [value.locale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}
