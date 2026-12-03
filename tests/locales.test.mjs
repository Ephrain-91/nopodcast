import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const localesDir = join(root, 'src', '_locales');
const baseManifest = JSON.parse(
  readFileSync(join(root, 'src', 'manifest.base.json'), 'utf8')
);

function readMessages(locale) {
  return JSON.parse(
    readFileSync(join(localesDir, locale, 'messages.json'), 'utf8')
  );
}

const en = readMessages('en');
const es = readMessages('es');

test('default locale is English and its folder exists', () => {
  assert.equal(baseManifest.default_locale, 'en');
  assert.ok(en);
});

test('all locales define the same keys', () => {
  assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort());
});

test('messages are not empty', () => {
  for (const [locale, messages] of [
    ['en', en],
    ['es', es],
  ]) {
    for (const [key, entry] of Object.entries(messages)) {
      assert.equal(typeof entry.message, 'string', `${locale}.${key}`);
      assert.ok(entry.message.trim().length > 0, `${locale}.${key}`);
    }
  }
});

test('manifest placeholders exist in every locale', () => {
  const keys = new Set();
  const pattern = /__MSG_([A-Za-z0-9_]+)__/g;
  const text = JSON.stringify(baseManifest);
  let match;

  while ((match = pattern.exec(text)) !== null) {
    keys.add(match[1]);
  }

  assert.ok(keys.size > 0);
  for (const key of keys) {
    assert.ok(en[key], `en.${key}`);
    assert.ok(es[key], `es.${key}`);
  }
});

test('options page only uses defined message keys', () => {
  const html = readFileSync(join(root, 'src', 'options.html'), 'utf8');
  const keys = new Set();
  const pattern = /data-i18n="([A-Za-z0-9_]+)"/g;
  let match;

  while ((match = pattern.exec(html)) !== null) {
    keys.add(match[1]);
  }

  assert.ok(keys.size > 0);
  for (const key of keys) {
    assert.ok(en[key], `en.${key}`);
    assert.ok(es[key], `es.${key}`);
  }
});
