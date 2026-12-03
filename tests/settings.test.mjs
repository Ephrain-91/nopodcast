import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const Settings = require('../src/settings.js');

function fakeApi(initial) {
  const store = {};
  if (initial !== undefined) store[Settings.STORAGE_KEY] = initial;

  return {
    store,
    storage: {
      local: {
        get(key) {
          return Promise.resolve({ [key]: store[key] });
        },
        set(values) {
          Object.assign(store, values);
          return Promise.resolve();
        },
      },
    },
  };
}

test('defaults keep debug off with every category', () => {
  const defaults = Settings.defaultSettings();
  assert.equal(defaults.debug.enabled, false);
  assert.equal(defaults.debug.level, 'summary');
  assert.deepEqual(defaults.debug.categories, Settings.CATEGORIES);
  assert.equal(defaults.hide.podcasts, true);
});

test('normalize falls back to defaults for invalid input', () => {
  assert.deepEqual(Settings.normalize(null), Settings.defaultSettings());
  assert.deepEqual(Settings.normalize('nope'), Settings.defaultSettings());
  assert.deepEqual(Settings.normalize({}), Settings.defaultSettings());
});

test('normalize keeps valid debug values and drops unknown categories', () => {
  const next = Settings.normalize({
    debug: {
      enabled: true,
      level: 'verbose',
      categories: ['dom', 'unknown', 'dom', 'fetch'],
    },
  });

  assert.equal(next.debug.enabled, true);
  assert.equal(next.debug.level, 'verbose');
  assert.deepEqual(next.debug.categories, ['dom', 'fetch']);
});

test('normalize rejects unknown levels', () => {
  const next = Settings.normalize({ debug: { level: 'loud' } });
  assert.equal(next.debug.level, 'summary');
});

test('normalize preserves an empty category list', () => {
  const next = Settings.normalize({ debug: { categories: [] } });
  assert.deepEqual(next.debug.categories, []);
});

test('normalize only disables hide flags explicitly set to false', () => {
  const next = Settings.normalize({ hide: { podcasts: false, chips: 0 } });
  assert.equal(next.hide.podcasts, false);
  assert.equal(next.hide.chips, true);
});

test('load returns defaults when storage is empty or unavailable', async () => {
  assert.deepEqual(await Settings.load(fakeApi()), Settings.defaultSettings());
  assert.deepEqual(await Settings.load(null), Settings.defaultSettings());
});

test('load normalizes the stored object', async () => {
  const api = fakeApi({ debug: { enabled: true, categories: ['scan'] } });
  const next = await Settings.load(api);

  assert.equal(next.debug.enabled, true);
  assert.equal(next.debug.level, 'summary');
  assert.deepEqual(next.debug.categories, ['scan']);
});

test('save normalizes and writes the shared key', async () => {
  const api = fakeApi();
  const saved = await Settings.save(api, {
    debug: { enabled: true, level: 'verbose', categories: ['css'] },
  });

  assert.equal(saved.debug.level, 'verbose');
  assert.deepEqual(saved.debug.categories, ['css']);
  assert.deepEqual(api.store[Settings.STORAGE_KEY], saved);
});
