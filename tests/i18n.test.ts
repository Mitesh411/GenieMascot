import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { LOCALES, SUPPORTED_LANGUAGES, interpolate, makeTranslator, placeholdersOf, translate } from '@shared/i18n';
import { en } from '@shared/locales/en';

/**
 * N-12 / BUG-05: every language has every key, the same {placeholders} as English, and no empty
 * strings. `npm run i18n:check` runs this file on its own (and CI runs it with the full suite).
 */
const enKeys = Object.keys(en).sort();

describe('N-12: locale completeness', () => {
  it('ships the six supported languages', () => {
    expect([...SUPPORTED_LANGUAGES].sort()).toEqual(['de', 'en', 'es', 'fr', 'hi', 'ja']);
  });

  it.each(SUPPORTED_LANGUAGES.filter((l) => l !== 'en'))('%s has exactly the English keys', (lang) => {
    const keys = Object.keys(LOCALES[lang]).sort();
    const missing = enKeys.filter((k) => !keys.includes(k));
    const extra = keys.filter((k) => !enKeys.includes(k));
    expect({ missing, extra }).toEqual({ missing: [], extra: [] });
  });

  it.each(SUPPORTED_LANGUAGES)('%s keeps the same {placeholders} and has no empty strings', (lang) => {
    const problems: string[] = [];
    for (const key of enKeys) {
      const value = LOCALES[lang][key as keyof typeof en];
      if (typeof value !== 'string' || value.trim() === '') problems.push(`${key}: empty`);
      else if (placeholdersOf(value).join() !== placeholdersOf(en[key as keyof typeof en]).join()) {
        problems.push(`${key}: ${placeholdersOf(value).join()} vs ${placeholdersOf(en[key as keyof typeof en]).join()}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it.each(SUPPORTED_LANGUAGES.filter((l) => l !== 'en'))('%s is actually translated (not an English copy)', (lang) => {
    const same = enKeys.filter((k) => LOCALES[lang][k as keyof typeof en] === en[k as keyof typeof en]);
    // Brand names, provider names, units and key formats legitimately stay the same.
    expect(same.length / enKeys.length).toBeLessThan(0.1);
  });

  it('every t() key used in renderer and main code exists in en.ts', () => {
    const root = path.resolve(__dirname, '../src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'locales') walk(p);
        } else if (/\.(ts|tsx)$/.test(entry.name)) files.push(p);
      }
    };
    walk(root);
    const unknown: string[] = [];
    // Static keys only: t('a.b') / tr('a.b'); template keys are covered by the typed MessageKey.
    const re = /\b(?:t|tr|translate\([^,]+,)\s*\(\s*'([a-z][\w]*(?:\.[\w]+)+)'/g;
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      for (const m of src.matchAll(re)) {
        if (!(m[1] in en)) unknown.push(`${path.relative(root, file)}: ${m[1]}`);
      }
    }
    expect(unknown).toEqual([]);
  });
});

describe('N-12: translate helpers', () => {
  it('interpolates placeholders and leaves unknown ones visible', () => {
    expect(interpolate('Hi {name}, {n}%', { name: 'Ana', n: 5 })).toBe('Hi Ana, 5%');
    expect(interpolate('Hi {name}', {})).toBe('Hi {name}');
  });

  it('translates per language and falls back to English for an unknown language', () => {
    expect(translate('es', 'common.save')).toBe('Guardar');
    expect(translate('ja', 'notify.daily.title', { name: 'Claude' })).toBe('Claude の日次使用量アラート');
    expect(makeTranslator('xx' as never)('common.save')).toBe('Save');
  });
});
