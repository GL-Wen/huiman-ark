import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

type Messages = { [key: string]: string | Messages };
const LOCALES = ['zh', 'en', 'ja'] as const;
const messages = Object.fromEntries(
  LOCALES.map((locale) => [locale, JSON.parse(readFileSync(new URL(`../../messages/${locale}.json`, import.meta.url), 'utf8')) as Messages]),
) as Record<(typeof LOCALES)[number], Messages>;

const flatten = (value: Messages, prefix = ''): Map<string, string> => new Map(Object.entries(value).flatMap(([key, child]) =>
  typeof child === 'string' ? [[`${prefix}${key}`, child] as const] : [...flatten(child, `${prefix}${key}.`)]));
const flat = Object.fromEntries(LOCALES.map((locale) => [locale, flatten(messages[locale])])) as Record<(typeof LOCALES)[number], Map<string, string>>;

// ICU arguments ({count}, {value}) and rich-text tags (<volcengine>…</volcengine>) must match in every locale.
const placeholders = (text: string) => [...new Set([
  ...[...text.matchAll(/\{\s*(\w+)/g)].map((m) => `{${m[1]}}`),
  ...[...text.matchAll(/<(\w+)>/g)].map((m) => `<${m[1]}>`),
])].sort();

test('every locale defines the same message keys', () => {
  const reference = [...flat.zh.keys()].sort();
  for (const locale of LOCALES) {
    assert.deepEqual([...flat[locale].keys()].sort(), reference, `${locale} keys differ from zh`);
  }
});

test('every message is non-empty and uses the same placeholders and rich-text tags in all locales', () => {
  for (const [key, zhText] of flat.zh) {
    for (const locale of LOCALES) {
      const text = flat[locale].get(key) ?? '';
      assert.ok(text.trim(), `${locale}.${key} is empty`);
      assert.deepEqual(placeholders(text), placeholders(zhText), `${locale}.${key} placeholders differ from zh`);
    }
  }
});

test('every translation key used in components exists in all locales', () => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src'], { encoding: 'utf8' })
    .split('\n').filter((file) => file.endsWith('.tsx'));
  const missing: string[] = [];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const namespaces = new Map([...source.matchAll(/const (\w+) = useTranslations\('(\w+)'\)/g)].map((m) => [m[1], m[2]]));
    for (const [variable, namespace] of namespaces) {
      for (const match of source.matchAll(new RegExp(`\\b${variable}(?:\\.rich)?\\('([\\w.]+)'`, 'g'))) {
        for (const locale of LOCALES) {
          if (!flat[locale].has(`${namespace}.${match[1]}`)) missing.push(`${file}: ${locale}.${namespace}.${match[1]}`);
        }
      }
      for (const match of source.matchAll(new RegExp(`\\b${variable}\\(\`(\\w+)\\.\\$\\{`, 'g'))) {
        for (const locale of LOCALES) {
          if (![...flat[locale].keys()].some((key) => key.startsWith(`${namespace}.${match[1]}.`))) missing.push(`${file}: ${locale}.${namespace}.${match[1]}.*`);
        }
      }
    }
  }
  assert.deepEqual(missing, []);
});

test('provider option labels exist for every text and image preset in all locales', async () => {
  const { TEXT_PROVIDER_PRESETS, IMAGE_PROVIDER_PRESETS } = await import('./textProviders.ts');
  for (const locale of LOCALES) {
    for (const provider of ['default', ...Object.keys(TEXT_PROVIDER_PRESETS)]) {
      assert.ok(flat[locale].get(`Header.providers.${provider}`), `${locale}: Header.providers.${provider}`);
    }
    for (const provider of ['default', ...Object.keys(IMAGE_PROVIDER_PRESETS)]) {
      assert.ok(flat[locale].get(`Header.imageProviders.${provider}`), `${locale}: Header.imageProviders.${provider}`);
    }
  }
});
