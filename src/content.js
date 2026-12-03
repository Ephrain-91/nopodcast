/*
 * NoPodcast content script.
 *
 * Runs in the isolated world on music.youtube.com. It hides non-music cards
 * that are already present in the DOM and observes new content added by
 * YouTube Music (navigation, continuations, search results, etc.).
 */
(function () {
  'use strict';

  // Firefox content scripts expose the page window as `window`, while the
  // content script's own sandbox is `globalThis`. classifier.js assigns to
  // globalThis, so read that first and keep `window` as a fallback for
  // Chrome/Chromium, where both objects are the same.
  var Classifier =
    (typeof globalThis !== 'undefined' && globalThis.NoPodcastClassifier) ||
    (typeof window !== 'undefined' && window.NoPodcastClassifier);

  if (!Classifier) {
    console.warn('[NoPodcast] Classifier not found');
    return;
  }

  var Settings =
    (typeof globalThis !== 'undefined' && globalThis.NoPodcastSettings) ||
    (typeof window !== 'undefined' && window.NoPodcastSettings);
  var DebugFactory =
    (typeof globalThis !== 'undefined' && globalThis.NoPodcastDebug) ||
    (typeof window !== 'undefined' && window.NoPodcastDebug);
  var Tree =
    (typeof globalThis !== 'undefined' && globalThis.NoPodcastTree) ||
    (typeof window !== 'undefined' && window.NoPodcastTree);

  var debug = DebugFactory ? DebugFactory.create({ world: 'content' }) : null;
  var settings = Settings ? Settings.defaultSettings() : null;
  var settingsChanged = false;

  var HIDDEN_CLASS = 'nopodcast-hidden';
  var HIDDEN_ATTR = 'data-nopodcast-hidden';

  // Item-level components used by YouTube Music. [role="listitem"] is a
  // generic fallback for components that YouTube may introduce later; nested
  // containers are skipped so only the innermost item is hidden.
  var CARD_SELECTOR = [
    'ytmusic-two-row-item-renderer',
    'ytmusic-responsive-list-item-renderer',
    'ytmusic-multi-row-list-item-renderer',
    'ytmusic-playlist-panel-video-renderer',
    'ytmusic-player-queue-item',
    'ytmusic-card-shelf-renderer',
    '[role="listitem"]',
  ].join(',');

  // A smaller set for early CSS. Applying :has() to [role="listitem"] could
  // hide a large container, so only the known leaf components are used there.
  var EARLY_CARD_SELECTOR = [
    'ytmusic-two-row-item-renderer',
    'ytmusic-responsive-list-item-renderer',
    'ytmusic-multi-row-list-item-renderer',
    'ytmusic-playlist-panel-video-renderer',
    'ytmusic-player-queue-item',
  ].join(',');

  var CHIP_SELECTOR = 'ytmusic-chip-cloud-chip-renderer';
  var GUIDE_SELECTOR = 'ytmusic-guide-entry-renderer';
  var COMPONENT_SELECTOR = CHIP_SELECTOR + ',' + GUIDE_SELECTOR;
  var SHELF_SELECTOR =
    'ytmusic-carousel-shelf-renderer,ytmusic-shelf-renderer';

  var COMPONENT_ATTR = Classifier.constants.COMPONENT_ATTR;
  var COMPONENT_PODCAST_CHIP = Classifier.constants.COMPONENT_PODCAST_CHIP;
  var COMPONENT_EPISODES_FOR_LATER =
    Classifier.constants.COMPONENT_EPISODES_FOR_LATER;

  var index = Classifier.createIndex();
  var earlyStyle = null;
  var lastCssKey = '';
  var lastCssIdCount = null;
  var pendingNodes = new Set();
  var flushScheduled = false;
  var fullScanScheduled = false;
  var parsedScripts = new WeakSet();
  var componentsPending = false;

  function raf(callback) {
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(callback);
    } else {
      window.setTimeout(callback, 16);
    }
  }

  function extensionApi() {
    if (typeof browser !== 'undefined' && browser && browser.storage) {
      return browser;
    }
    if (typeof chrome !== 'undefined' && chrome && chrome.storage) {
      return chrome;
    }
    return null;
  }

  function debugStart(category, label) {
    return debug ? debug.start(category, label) : null;
  }

  function debugCount(category, name, amount) {
    if (debug) debug.count(category, name, amount);
  }

  function broadcastSettings(next) {
    if (!next) return;
    try {
      window.dispatchEvent(
        new CustomEvent('nopodcast:settings', {
          detail: JSON.stringify(next),
        })
      );
    } catch (error) {
      // The MAIN-world bridge is optional.
    }
  }

  function applySettings(next) {
    settings = next;
    if (debug) debug.configure(next.debug);
    broadcastSettings(next);
  }

  function loadSettings() {
    if (!Settings) return;

    var api = extensionApi();
    if (!api) return;

    Settings.load(api)
      .then(function (next) {
        if (!settingsChanged) applySettings(next);
      })
      .catch(function () {
        // Keep the defaults.
      });
  }

  function watchSettings() {
    if (!Settings) return;

    var api = extensionApi();
    if (!api || !api.storage || !api.storage.onChanged) return;

    api.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'local' || !changes || !changes[Settings.STORAGE_KEY]) {
        return;
      }
      settingsChanged = true;
      applySettings(Settings.normalize(changes[Settings.STORAGE_KEY].newValue));
    });
  }

  function isHidden(element) {
    return element.classList.contains(HIDDEN_CLASS);
  }

  function hide(element, reason) {
    if (!element || isHidden(element)) return;
    element.classList.add(HIDDEN_CLASS);
    element.setAttribute(HIDDEN_ATTR, reason || '1');
    element.setAttribute('aria-hidden', 'true');
  }

  function unhide(element) {
    if (!element) return;
    element.classList.remove(HIDDEN_CLASS);
    if (element.getAttribute(HIDDEN_ATTR) !== null) {
      element.removeAttribute(HIDDEN_ATTR);
      element.removeAttribute('aria-hidden');
    }
  }

  function isLeafCard(element) {
    return !element.querySelector(CARD_SELECTOR);
  }

  function isComponentReason(reason) {
    return (
      reason === COMPONENT_PODCAST_CHIP ||
      reason === COMPONENT_EPISODES_FOR_LATER
    );
  }

  // page.js marks components in the MAIN world because their renderer data
  // (including the podcast chip params and the VLSE/SE guide endpoint) is not
  // reachable from this isolated world. This script only reads the marker.
  function syncComponent(element) {
    if (!element || !element.getAttribute) return;

    var marker = element.getAttribute(COMPONENT_ATTR);
    if (isComponentReason(marker)) {
      hide(element, marker);
      return;
    }

    var reason = element.getAttribute(HIDDEN_ATTR);
    if (isComponentReason(reason)) unhide(element);
  }

  function syncPageComponents(root) {
    var scope = root || document;
    if (!scope) return;

    var end = debugStart('components', 'sync');
    var count = 0;

    if (scope.nodeType === 1 && scope.matches(COMPONENT_SELECTOR)) {
      syncComponent(scope);
      count += 1;
    }

    if (!scope.querySelectorAll) {
      if (end) end({ components: count });
      return;
    }

    var components = scope.querySelectorAll(COMPONENT_SELECTOR);
    for (var i = 0; i < components.length; i += 1) {
      syncComponent(components[i]);
    }
    count += components.length;

    if (end) end({ components: count });
  }

  function requestComponentInspection() {
    try {
      window.dispatchEvent(new CustomEvent('nopodcast:inspect'));
    } catch (error) {
      // The MAIN-world bridge is optional; without it nothing is marked.
    }
  }

  function classifyCard(card) {
    if (!card || !isLeafCard(card)) return;

    var anchors = card.querySelectorAll('a[href]');
    var decision = 'unknown';

    for (var i = 0; i < anchors.length; i += 1) {
      var href = anchors[i].getAttribute('href') || anchors[i].href || '';
      var result = Classifier.classifyHref(index, href);

      if (result.action === 'hide') {
        decision = 'hide';
        break;
      }
      if (result.action === 'keep') {
        decision = 'keep';
      }
    }

    if (decision === 'hide') {
      hide(card, 'metadata');
      return;
    }

    // Visible text is never inspected. A card without recognizable metadata
    // stays visible, even if its title or subtitle mentions "podcast".
    if (card.getAttribute(HIDDEN_ATTR) === 'metadata') unhide(card);
  }

  function pruneShelf(shelf) {
    var items = Array.prototype.filter.call(
      shelf.querySelectorAll(CARD_SELECTOR),
      function (item) {
        return item.closest(SHELF_SELECTOR) === shelf && isLeafCard(item);
      }
    );

    if (items.length === 0) return;

    var hasVisibleItem = items.some(function (item) {
      return !isHidden(item);
    });

    if (hasVisibleItem) {
      if (isHidden(shelf)) unhide(shelf);
      return;
    }

    hide(shelf, 'empty-shelf');
  }

  function pruneShelves(root) {
    if (!root) return;

    var end = debugStart('dom', 'prune');
    var count = 0;

    if (root.nodeType === 1 && root.matches(SHELF_SELECTOR)) {
      pruneShelf(root);
      count += 1;
    }

    if (root.querySelectorAll) {
      var shelves = root.querySelectorAll(SHELF_SELECTOR);
      for (var i = 0; i < shelves.length; i += 1) pruneShelf(shelves[i]);
      count += shelves.length;
    }

    if (end) end({ shelves: count });
  }

  function processNode(node) {
    if (!node) return;

    if (node.nodeType !== 1) {
      var parent = node.parentElement;
      if (
        parent &&
        (parent.closest(CARD_SELECTOR) ||
          parent.closest(COMPONENT_SELECTOR) ||
          parent.closest(SHELF_SELECTOR))
      ) {
        processNode(parent);
      }
      return;
    }

    var element = node;

    // Components are classified by page.js from their MAIN-world data. Mark
    // the batch dirty so the markers are refreshed after it is processed.
    if (
      element.matches(COMPONENT_SELECTOR) ||
      element.querySelector(COMPONENT_SELECTOR)
    ) {
      componentsPending = true;
    }

    if (element.matches(CARD_SELECTOR)) classifyCard(element);

    var cards = element.querySelectorAll(CARD_SELECTOR);
    for (var i = 0; i < cards.length; i += 1) classifyCard(cards[i]);

    // A mutation can add an anchor or text inside an existing card. Re-evaluate
    // the closest matching ancestor as well.
    var closestCard = element.closest(CARD_SELECTOR);
    if (closestCard) classifyCard(closestCard);

    if (element.closest(COMPONENT_SELECTOR)) componentsPending = true;

    var closestShelf = element.closest(SHELF_SELECTOR);
    if (closestShelf) pruneShelf(closestShelf);
  }

  function flushPending() {
    flushScheduled = false;
    if (pendingNodes.size === 0) return;

    var endFlush = debugStart('dom', 'flush');
    var allNodes = Array.from(pendingNodes);
    pendingNodes.clear();

    var endFilter = debugStart('dom', 'filter');

    // If a container and one of its children were both added in the same
    // batch, processing the container already covers the child. Tree.pickRoots
    // does this in O(n * depth) instead of comparing every pair with contains().
    var nodes = Tree ? Tree.pickRoots(allNodes) : allNodes;

    if (endFilter) endFilter({ nodes: allNodes.length });

    var endProcess = debugStart('dom', 'process');
    for (var i = 0; i < nodes.length; i += 1) processNode(nodes[i]);
    if (endProcess) endProcess({ roots: nodes.length });

    if (componentsPending) {
      componentsPending = false;
      requestComponentInspection();
      syncPageComponents(document);
    }

    pruneShelves(document);

    debugCount('dom', 'flushes');
    if (endFlush) endFlush({ pending: allNodes.length, roots: nodes.length });
  }

  function scheduleFlush() {
    if (flushScheduled) return;
    flushScheduled = true;
    raf(flushPending);
  }

  function scanAll() {
    var end = debugStart('scan', 'all');
    var cards = document.querySelectorAll(CARD_SELECTOR);
    for (var i = 0; i < cards.length; i += 1) classifyCard(cards[i]);

    requestComponentInspection();
    syncPageComponents(document);

    pruneShelves(document);

    if (end) end({ cards: cards.length });
  }

  function scheduleFullScan() {
    if (fullScanScheduled) return;
    fullScanScheduled = true;
    raf(function () {
      fullScanScheduled = false;
      scanAll();
    });
  }

  function ensureEarlyStyle() {
    if (earlyStyle && earlyStyle.isConnected) return earlyStyle;

    earlyStyle = document.createElement('style');
    earlyStyle.id = 'nopodcast-early-rules';
    earlyStyle.setAttribute('data-nopodcast', 'style');
    (document.head || document.documentElement).appendChild(earlyStyle);
    return earlyStyle;
  }

  function countPrefixes(ids) {
    var counts = { MPSP: 0, MPED: 0, VL: 0, SE: 0, other: 0 };

    ids.forEach(function (id) {
      if (id.indexOf('MPSP') === 0) counts.MPSP += 1;
      else if (id.indexOf('MPED') === 0) counts.MPED += 1;
      else if (id.indexOf('VL') === 0) counts.VL += 1;
      else if (id === 'SE') counts.SE += 1;
      else counts.other += 1;
    });

    return counts;
  }

  function updateEarlyCss() {
    var ids = Classifier.getEarlyCssIds(index);
    var key = Array.from(ids).sort().join('|');
    if (key === lastCssKey && earlyStyle && earlyStyle.isConnected) return;

    var end = debugStart('css', 'update');
    lastCssKey = key;

    var style = ensureEarlyStyle();
    var selectors = [];

    ids.forEach(function (id) {
      if (!/^[A-Za-z0-9_-]{6,}$/.test(id)) return;
      selectors.push(
        ':is(' +
          EARLY_CARD_SELECTOR +
          '):has(a[href$="' +
          id +
          '"],a[href*="v=' +
          id +
          '&"],a[href*="list=' +
          id +
          '&"],a[href*="browse/' +
          id +
          '"])'
      );
    });

    style.textContent = selectors.length
      ? selectors.join(',\n') + '{display:none!important}'
      : '';

    if (end) {
      end({
        ids: ids.size,
        rules: selectors.length,
        chars: style.textContent.length,
      });
    }

    if (debug && debug.on('css')) {
      debug.sample('css', 'ids', ids.size);
      debug.sample(
        'css',
        'idsDelta',
        lastCssIdCount === null ? 0 : ids.size - lastCssIdCount
      );
      debug.sample('css', 'rules', selectors.length);

      var prefixes = countPrefixes(ids);
      for (var name in prefixes) {
        if (Object.prototype.hasOwnProperty.call(prefixes, name)) {
          debug.sample('css', 'prefix:' + name, prefixes[name]);
        }
      }

      lastCssIdCount = ids.size;
    }
  }

  function onIndexUpdated() {
    updateEarlyCss();
    scheduleFullScan();
  }

  function mergePageData(data, bytes) {
    if (!data) return;

    var end = debugStart('merge', 'payload');
    var stats = end ? { objects: 0, strings: 0, jsonParsed: 0 } : null;

    Classifier.mergeData(index, data, stats);

    if (end) {
      end({
        bytes: bytes || 0,
        objects: stats.objects,
        strings: stats.strings,
        jsonParsed: stats.jsonParsed,
      });
    }

    onIndexUpdated();
  }

  function parseScript(script) {
    if (!script || parsedScripts.has(script)) return;
    var text = script.textContent || '';
    if (text.indexOf('initialData.push') === -1) return;

    parsedScripts.add(script);

    var end = debugStart('merge', 'script');
    var data = Classifier.extractInitialDataFromScriptText(text);
    if (end) end({ blocks: data.length, chars: text.length });

    if (data.length) mergePageData(data);
  }

  function scanScripts(root) {
    if (!root || !root.querySelectorAll) return;
    var scripts = root.querySelectorAll('script');
    for (var i = 0; i < scripts.length; i += 1) parseScript(scripts[i]);
  }

  // ---------------------------------------------------------------------------
  // Page bridge (page.js runs in the MAIN world and forwards ytcfg/fetch data)
  // ---------------------------------------------------------------------------

  window.addEventListener(
    'nopodcast:data',
    function (event) {
      if (typeof event.detail !== 'string') return;
      try {
        mergePageData(JSON.parse(event.detail), event.detail.length);
      } catch (error) {
        // Ignore malformed payloads.
      }
    },
    true
  );

  window.addEventListener(
    'nopodcast:settings-request',
    function () {
      if (settings) broadcastSettings(settings);
    },
    true
  );

  function requestPageData() {
    try {
      window.dispatchEvent(new CustomEvent('nopodcast:request'));
    } catch (error) {
      // The page bridge is optional; the script-tag fallback still works.
    }

    requestComponentInspection();
    syncPageComponents(document);
  }

  // ---------------------------------------------------------------------------
  // Observers
  // ---------------------------------------------------------------------------

  var domObserver = new MutationObserver(function (records) {
    var debugOn = debug ? debug.on('dom') : false;
    var added = 0;

    for (var i = 0; i < records.length; i += 1) {
      var record = records[i];

      if (record.type === 'childList') {
        for (var j = 0; j < record.addedNodes.length; j += 1) {
          pendingNodes.add(record.addedNodes[j]);
          if (debugOn) added += 1;
        }
      } else if (record.type === 'characterData') {
        if (record.target.parentElement) {
          pendingNodes.add(record.target.parentElement);
        }
      }
    }

    if (debugOn) {
      debug.count('dom', 'records', records.length);
      debug.count('dom', 'nodes', added);
    }

    scheduleFlush();
  });

  var scriptObserver = new MutationObserver(function (records) {
    for (var i = 0; i < records.length; i += 1) {
      var record = records[i];
      if (record.type !== 'childList') continue;

      for (var j = 0; j < record.addedNodes.length; j += 1) {
        var node = record.addedNodes[j];
        if (node.nodeType === 1 && node.tagName === 'SCRIPT') {
          parseScript(node);
        }
      }
    }
  });

  function startObservers() {
    var target = document.documentElement || document;
    domObserver.observe(target, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    scriptObserver.observe(target, {
      childList: true,
      subtree: true,
    });
  }

  function onNavigation() {
    requestPageData();
    scheduleFullScan();
    window.setTimeout(scanAll, 100);
    window.setTimeout(scanAll, 500);
    window.setTimeout(scanAll, 1500);
  }

  // ---------------------------------------------------------------------------
  // Bootstrap
  // ---------------------------------------------------------------------------

  updateEarlyCss();
  startObservers();
  loadSettings();
  watchSettings();

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      function () {
        scanScripts(document);
        scanAll();
        requestPageData();
      },
      { once: true }
    );
  } else {
    scanScripts(document);
    scanAll();
    requestPageData();
  }

  window.addEventListener(
    'load',
    function () {
      scanScripts(document);
      scanAll();
      requestPageData();
    },
    { once: true }
  );

  window.addEventListener('yt-navigate-finish', onNavigation, true);
  window.addEventListener('yt-page-data-updated', onNavigation, true);
  window.addEventListener('popstate', onNavigation, true);
})();
