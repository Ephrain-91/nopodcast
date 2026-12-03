/*
 * NoPodcast settings.
 *
 * Shared by the content script and the options page. Storage access is
 * isolated in load()/save() so normalization stays testable in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NoPodcastSettings = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var STORAGE_KEY = 'settings';
  var SCHEMA_VERSION = 1;

  var LEVELS = ['summary', 'verbose'];
  var CATEGORIES = ['fetch', 'merge', 'dom', 'css', 'components', 'scan'];

  function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function defaultSettings() {
    return {
      version: SCHEMA_VERSION,
      debug: {
        enabled: false,
        level: 'summary',
        categories: CATEGORIES.slice(),
      },
      // Reserved for the future per-category filtering controls. The
      // classifier does not read these flags yet.
      hide: {
        podcasts: true,
        episodes: true,
        nonMusicTracks: true,
        chips: true,
        guideEntries: true,
        emptyShelves: true,
      },
    };
  }

  function normalizeCategories(value) {
    if (!Array.isArray(value)) return CATEGORIES.slice();

    var result = [];
    for (var i = 0; i < value.length; i += 1) {
      if (CATEGORIES.indexOf(value[i]) >= 0 && result.indexOf(value[i]) < 0) {
        result.push(value[i]);
      }
    }
    return result;
  }

  function normalize(raw) {
    var defaults = defaultSettings();
    if (!isObject(raw)) return defaults;

    var debug = isObject(raw.debug) ? raw.debug : {};
    var hide = isObject(raw.hide) ? raw.hide : {};

    return {
      version: SCHEMA_VERSION,
      debug: {
        enabled: debug.enabled === true,
        level:
          LEVELS.indexOf(debug.level) >= 0 ? debug.level : defaults.debug.level,
        categories: normalizeCategories(debug.categories),
      },
      hide: {
        podcasts: hide.podcasts !== false,
        episodes: hide.episodes !== false,
        nonMusicTracks: hide.nonMusicTracks !== false,
        chips: hide.chips !== false,
        guideEntries: hide.guideEntries !== false,
        emptyShelves: hide.emptyShelves !== false,
      },
    };
  }

  function load(api) {
    if (!api || !api.storage || !api.storage.local) {
      return Promise.resolve(defaultSettings());
    }

    try {
      return Promise.resolve(api.storage.local.get(STORAGE_KEY))
        .then(function (result) {
          return normalize(result && result[STORAGE_KEY]);
        })
        .catch(function () {
          return defaultSettings();
        });
    } catch (error) {
      return Promise.resolve(defaultSettings());
    }
  }

  function save(api, settings) {
    var next = normalize(settings);
    if (!api || !api.storage || !api.storage.local) {
      return Promise.resolve(next);
    }

    var payload = {};
    payload[STORAGE_KEY] = next;

    try {
      return Promise.resolve(api.storage.local.set(payload)).then(function () {
        return next;
      });
    } catch (error) {
      return Promise.reject(error);
    }
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    SCHEMA_VERSION: SCHEMA_VERSION,
    LEVELS: LEVELS,
    CATEGORIES: CATEGORIES,
    defaultSettings: defaultSettings,
    normalize: normalize,
    load: load,
    save: save,
  };
});
