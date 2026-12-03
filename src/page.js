/*
 * NoPodcast page bridge.
 *
 * Runs in the page's MAIN world (see manifest.json). It reads the JSON data
 * that YouTube Music already has in memory and forwards it to content.js as a
 * string event. It also reads component renderer data (chips and guide entries)
 * and marks the non-music ones with an attribute that content.js can see. It
 * never changes the page's data or visible UI.
 */
(function () {
  'use strict';

  // classifier.js is loaded before this script in the MAIN world (see the
  // manifest). It provides the DOM-free component classifiers used here.
  var Classifier =
    (typeof globalThis !== 'undefined' && globalThis.NoPodcastClassifier) ||
    (typeof window !== 'undefined' && window.NoPodcastClassifier);

  var DebugFactory =
    (typeof globalThis !== 'undefined' && globalThis.NoPodcastDebug) ||
    (typeof window !== 'undefined' && window.NoPodcastDebug);

  var debug = DebugFactory ? DebugFactory.create({ world: 'page' }) : null;

  var DATA_EVENT = 'nopodcast:data';
  var REQUEST_EVENT = 'nopodcast:request';
  var INSPECT_EVENT = 'nopodcast:inspect';
  var MAX_CACHED_SOURCES = 24;

  var CHIP_SELECTOR = 'ytmusic-chip-cloud-chip-renderer';
  var GUIDE_SELECTOR = 'ytmusic-guide-entry-renderer';
  var COMPONENT_SELECTOR = CHIP_SELECTOR + ',' + GUIDE_SELECTOR;
  var COMPONENT_ATTR =
    (Classifier &&
      Classifier.constants &&
      Classifier.constants.COMPONENT_ATTR) ||
    'data-nopodcast-component';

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

    var endStringify = debug ? debug.start('fetch', 'stringify') : null;
    var payload;
    try {
      payload = JSON.stringify(sources);
    } catch (error) {
      if (endStringify) endStringify({ ok: 0 });
      return;
    }

    if (endStringify) {
      endStringify({ bytes: payload.length, sources: sources.length });
    }

    if (!force && payload === lastPayload) return;

    var endFilter = debug ? debug.start('fetch', 'filter') : null;
    var relevant = isRelevant(payload);
    if (endFilter) {
      endFilter({ bytes: payload.length, relevant: relevant ? 1 : 0 });
    }
    if (!relevant) return;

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
    if (debug) debug.count('fetch', 'remembered');
  }

  function collect() {
    var end = debug ? debug.start('fetch', 'collect') : null;
    var sources = [];
    var initial = getInitialData();
    if (initial) sources.push(initial);
    for (var i = 0; i < cachedSources.length; i += 1) {
      sources.push(cachedSources[i]);
    }
    if (end) end({ sources: sources.length });
    return sources;
  }

  // ---------------------------------------------------------------------------
  // Component metadata (chips and guide entries)
  //
  // These Polymer components expose their renderer data as `element.data` in
  // the MAIN world. content.js cannot read that property from its isolated
  // world, so this script classifies the components and marks them with an
  // attribute that content.js can see. No visible text is read.
  // ---------------------------------------------------------------------------

  function getComponentData(element) {
    if (!element) return null;

    try {
      if (element.data) return element.data;
    } catch (error) {
      // The component may not expose data yet.
    }

    try {
      var internal = element.__data;
      if (internal && internal.data) return internal.data;
      return internal || null;
    } catch (error) {
      return null;
    }
  }

  function getComponentReason(element) {
    if (!Classifier || !element || !element.matches) return null;

    var data = getComponentData(element);

    if (
      element.matches(CHIP_SELECTOR) &&
      Classifier.isPodcastChipData(data)
    ) {
      return Classifier.constants.COMPONENT_PODCAST_CHIP;
    }

    if (
      element.matches(GUIDE_SELECTOR) &&
      Classifier.isEpisodesForLaterGuideData(data)
    ) {
      return Classifier.constants.COMPONENT_EPISODES_FOR_LATER;
    }

    return null;
  }

  function markComponent(element) {
    var reason = getComponentReason(element);

    if (reason) {
      if (element.getAttribute(COMPONENT_ATTR) !== reason) {
        element.setAttribute(COMPONENT_ATTR, reason);
      }
      return;
    }

    if (element.hasAttribute(COMPONENT_ATTR)) {
      element.removeAttribute(COMPONENT_ATTR);
    }
  }

  function inspectComponents(root) {
    if (!Classifier) return;

    var scope = root || document;
    if (!scope) return;

    var end = debug ? debug.start('components', 'inspect') : null;
    var count = 0;

    if (scope.nodeType === 1 && scope.matches(COMPONENT_SELECTOR)) {
      markComponent(scope);
      count += 1;
    }

    if (!scope.querySelectorAll) {
      if (end) end({ components: count });
      return;
    }

    var components = scope.querySelectorAll(COMPONENT_SELECTOR);
    for (var i = 0; i < components.length; i += 1) {
      markComponent(components[i]);
    }
    count += components.length;

    if (end) end({ components: count });
  }

  function handleEvent(event) {
    if (debug) debug.count('fetch', 'events');

    var detail = event && event.detail;

    if (detail && typeof detail === 'object') {
      var sources = [];
      var keys = ['response', 'pageData', 'data', 'initialData'];

      for (var i = 0; i < keys.length; i += 1) {
        var candidate = detail[keys[i]];
        if (candidate && typeof candidate === 'object') sources.push(candidate);
      }

      // Some YouTube events put the response fields directly in detail.
      if (
        sources.length === 0 &&
        (detail.contents || detail.continuationContents)
      ) {
        sources.push(detail);
      }

      for (var j = 0; j < sources.length; j += 1) {
        remember(sources[j]);
        publish([sources[j]]);
      }
    }

    inspectComponents(document);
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
        var match =
          url && /\/youtubei\/v1\/(browse|next|search|guide)/.exec(url);

        if (match) {
          var kind = match[1];
          if (debug) debug.count('fetch', 'intercepted');

          return promise.then(function (response) {
            try {
              if (response && response.ok) {
                var end = debug ? debug.start('fetch', 'consume') : null;
                var bytes = 0;

                try {
                  bytes =
                    parseInt(response.headers.get('content-length'), 10) || 0;
                } catch (error) {
                  bytes = 0;
                }

                try {
                  response
                    .clone()
                    .json()
                    .then(function (data) {
                      if (end) end({ bytes: bytes, kind: kind });
                      remember(data);
                      publish([data]);
                      inspectComponents(document);
                    })
                    .catch(function () {
                      if (end) end({ bytes: bytes, kind: kind, ok: 0 });
                    });
                } catch (error) {
                  if (end) end({ bytes: bytes, kind: kind, ok: 0 });
                }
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
      inspectComponents(document);
    },
    true
  );

  window.addEventListener(
    INSPECT_EVENT,
    function () {
      inspectComponents(document);
    },
    true
  );

  window.addEventListener(
    'nopodcast:settings',
    function (event) {
      if (typeof event.detail !== 'string' || !debug) return;
      try {
        var next = JSON.parse(event.detail);
        if (next && next.debug) debug.configure(next.debug);
      } catch (error) {
        // Ignore malformed settings.
      }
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
  inspectComponents(document);

  try {
    window.dispatchEvent(new CustomEvent('nopodcast:settings-request'));
  } catch (error) {
    // The isolated-world bridge is optional.
  }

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
      inspectComponents(document);
    },
    { once: true }
  );
})();
