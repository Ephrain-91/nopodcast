/*
 * NoPodcast options page.
 *
 * Reads and writes the shared settings object. The page is dependency-free
 * and only localizes its own labels.
 */
(function () {
  'use strict';

  var api =
    (typeof browser !== 'undefined' && browser) ||
    (typeof chrome !== 'undefined' && chrome) ||
    null;

  var Settings =
    (typeof globalThis !== 'undefined' && globalThis.NoPodcastSettings) ||
    (typeof window !== 'undefined' && window.NoPodcastSettings);

  if (!api || !Settings) return;

  var elements = {
    enabled: document.getElementById('debug-enabled'),
    level: document.getElementById('debug-level'),
    categories: document.getElementById('debug-categories'),
    reset: document.getElementById('reset'),
    status: document.getElementById('status'),
    version: document.getElementById('version'),
  };

  var categoryInputs = elements.categories
    ? Array.prototype.slice.call(
        elements.categories.querySelectorAll('input[type="checkbox"]')
      )
    : [];

  var settings = Settings.defaultSettings();
  var saveTimer = null;
  var statusTimer = null;
  var ready = false;

  function t(key) {
    var message = '';
    try {
      message =
        api.i18n && api.i18n.getMessage ? api.i18n.getMessage(key) : '';
    } catch (error) {
      message = '';
    }
    return message || key;
  }

  function localize() {
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i += 1) {
      nodes[i].textContent = t(nodes[i].getAttribute('data-i18n'));
    }

    var language = '';
    try {
      language =
        api.i18n && api.i18n.getUILanguage ? api.i18n.getUILanguage() : '';
    } catch (error) {
      language = '';
    }
    document.documentElement.lang = /^es\b/i.test(language) ? 'es' : 'en';
  }

  function setStatus(message) {
    if (!elements.status) return;
    elements.status.textContent = message;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(function () {
      elements.status.textContent = '';
    }, 2000);
  }

  function syncDisabled() {
    var enabled = elements.enabled.checked;
    elements.level.disabled = !enabled;
    for (var i = 0; i < categoryInputs.length; i += 1) {
      categoryInputs[i].disabled = !enabled;
    }
  }

  function populate(next) {
    elements.enabled.checked = next.debug.enabled === true;
    elements.level.value = next.debug.level;

    for (var i = 0; i < categoryInputs.length; i += 1) {
      categoryInputs[i].checked =
        next.debug.categories.indexOf(categoryInputs[i].value) >= 0;
    }

    syncDisabled();
  }

  function readForm() {
    var next = Settings.normalize(settings);
    next.debug.enabled = elements.enabled.checked;
    next.debug.level = elements.level.value;
    next.debug.categories = [];

    for (var i = 0; i < categoryInputs.length; i += 1) {
      if (categoryInputs[i].checked) {
        next.debug.categories.push(categoryInputs[i].value);
      }
    }

    return next;
  }

  function save() {
    saveTimer = null;
    settings = readForm();

    Settings.save(api, settings)
      .then(function (saved) {
        settings = saved;
        setStatus(t('statusSaved'));
      })
      .catch(function () {
        setStatus(t('statusError'));
      });
  }

  function scheduleSave() {
    if (!ready) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 150);
  }

  function onReset() {
    settings = Settings.defaultSettings();
    populate(settings);
    scheduleSave();
  }

  function attachListeners() {
    elements.enabled.addEventListener('change', function () {
      syncDisabled();
      scheduleSave();
    });
    elements.level.addEventListener('change', scheduleSave);

    for (var i = 0; i < categoryInputs.length; i += 1) {
      categoryInputs[i].addEventListener('change', scheduleSave);
    }

    elements.reset.addEventListener('click', onReset);
  }

  localize();

  if (elements.version) {
    try {
      elements.version.textContent = api.runtime.getManifest().version;
    } catch (error) {
      elements.version.textContent = '';
    }
  }

  Settings.load(api)
    .then(function (next) {
      settings = next;
      populate(next);
      ready = true;
      attachListeners();
    })
    .catch(function () {
      populate(settings);
      ready = true;
      attachListeners();
    });
})();
