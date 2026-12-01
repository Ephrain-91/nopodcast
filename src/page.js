/*
 * NoPodcast page bridge.
 *
 * Runs in the page's MAIN world (see manifest.json). It reads the JSON data
 * that YouTube Music already has in memory and forwards it to content.js as a
 * string event. It does not modify the page's data or its UI.
 */
(function () {
  'use strict';

  var DATA_EVENT = 'nopodcast:data';
  var REQUEST_EVENT = 'nopodcast:request';
  var MAX_CACHED_SOURCES = 24;

  var cachedSources = [];
  var lastPayload = '';
  var fetchPatched = false;

  function getInitialData() {
    try {
      if (window.ytcfg && typeof window.ytcfg.get === 'function') {
        var fromConfig = window.ytcfg.get('YTMUSIC_INITIAL_DATA');
        if (fromConfig) return fromConfig;
      }
    } catch (error) {
      // ytcfg is not ready yet or was replaced by the page.
    }

    try {
      if (window.ytInitialData) return window.ytInitialData;
    } catch (error) {
      // Ignore.
    }

    return null;
  }

  function isRelevant(payload) {
    return /MUSIC_PAGE_TYPE_PODCAST|MUSIC_PAGE_TYPE_NON_MUSIC|MUSIC_VIDEO_TYPE_PODCAST|podcast\/|MPSP|MPED/.test(
      payload
    );
  }

  function publish(sources, force) {
    if (!sources || sources.length === 0) return;

    var payload;
    try {
      payload = JSON.stringify(sources);
    } catch (error) {
      return;
    }

    if (!force && payload === lastPayload) return;
    if (!isRelevant(payload)) return;

    lastPayload = payload;

    try {
      window.dispatchEvent(
        new CustomEvent(DATA_EVENT, { detail: payload })
      );
    } catch (error) {
      // CustomEvent should always be available; ignore unusual pages.
    }
  }

  function remember(source) {
    if (!source || typeof source !== 'object') return;
    cachedSources.push(source);
    if (cachedSources.length > MAX_CACHED_SOURCES) cachedSources.shift();
  }

  function collect() {
    var sources = [];
    var initial = getInitialData();
    if (initial) sources.push(initial);
    for (var i = 0; i < cachedSources.length; i += 1) {
      sources.push(cachedSources[i]);
    }
    return sources;
  }

  function handleEvent(event) {
    var detail = event && event.detail;
    if (!detail || typeof detail !== 'object') return;

    var sources = [];
    var keys = ['response', 'pageData', 'data', 'initialData'];

    for (var i = 0; i < keys.length; i += 1) {
      var candidate = detail[keys[i]];
      if (candidate && typeof candidate === 'object') sources.push(candidate);
    }

    // Some YouTube events put the response fields directly in detail.
    if (sources.length === 0 && (detail.contents || detail.continuationContents)) {
      sources.push(detail);
    }

    for (var j = 0; j < sources.length; j += 1) {
      remember(sources[j]);
      publish([sources[j]]);
    }
  }

  function patchFetch() {
    if (fetchPatched || typeof window.fetch !== 'function') return;
    fetchPatched = true;

    var nativeFetch = window.fetch;

    window.fetch = function () {
      var args = arguments;
      var promise = nativeFetch.apply(this, args);

      try {
        var input = args[0];
        var url = typeof input === 'string' ? input : input && input.url;

        if (
          url &&
          /\/youtubei\/v1\/(browse|next|search|guide)/.test(url)
        ) {
          return promise.then(function (response) {
            try {
              if (response && response.ok) {
                response
                  .clone()
                  .json()
                  .then(function (data) {
                    remember(data);
                    publish([data]);
                  })
                  .catch(function () {
                    // Not JSON or body already consumed.
                  });
              }
            } catch (error) {
              // Ignore cloning errors.
            }

            return response;
          });
        }
      } catch (error) {
        // If URL inspection fails, return the original promise untouched.
      }

      return promise;
    };
  }

  window.addEventListener(
    REQUEST_EVENT,
    function () {
      patchFetch();
      publish(collect(), true);
    },
    true
  );

  var navigationEvents = [
    'yt-navigate-start',
    'yt-navigate-finish',
    'yt-page-data-updated',
  ];

  for (var i = 0; i < navigationEvents.length; i += 1) {
    window.addEventListener(navigationEvents[i], handleEvent, true);
  }

  patchFetch();

  // ytcfg is created by an inline script, which may run after this script.
  var attempts = 0;
  var timer = window.setInterval(function () {
    var initial = getInitialData();
    if (initial) {
      publish([initial]);
      window.clearInterval(timer);
      return;
    }

    attempts += 1;
    if (attempts > 100) window.clearInterval(timer);
  }, 100);

  window.addEventListener(
    'load',
    function () {
      patchFetch();
      var initial = getInitialData();
      if (initial) publish([initial]);
    },
    { once: true }
  );
})();
