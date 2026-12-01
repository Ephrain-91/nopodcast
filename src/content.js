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
    console.warn('[NoPodcast] No se encontró el clasificador');
    return;
  }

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
  var SHELF_SELECTOR =
    'ytmusic-carousel-shelf-renderer,ytmusic-shelf-renderer';

  var LABEL_SELECTOR = [
    '.subtitle',
    '.second-title',
    '.secondary-title',
    '.byline',
    '.inline-badges',
    'ytmusic-responsive-list-item-renderer .secondary-flex-columns yt-formatted-string',
  ].join(',');

  var index = Classifier.createIndex();
  var earlyStyle = null;
  var lastCssKey = '';
  var pendingNodes = new Set();
  var flushScheduled = false;
  var fullScanScheduled = false;
  var parsedScripts = new WeakSet();

  function raf(callback) {
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(callback);
    } else {
      window.setTimeout(callback, 16);
    }
  }

  function getText(element) {
    return element ? String(element.textContent || '') : '';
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

  function getChipText(chip) {
    var text = chip.querySelector('.text');
    return text ? getText(text) : getText(chip);
  }

  function getGuideTitle(entry) {
    var title = entry.querySelector('.title');
    return title ? getText(title) : getText(entry);
  }

  function getShelfTitle(shelf) {
    var header = shelf.querySelector(
      'ytmusic-carousel-shelf-basic-header-renderer,.header'
    );
    var title = header ? header.querySelector('.title') : null;
    return title ? getText(title) : '';
  }

  function classifyCard(card) {
    if (!card || !isLeafCard(card)) return;

    var anchors = card.querySelectorAll('a[href]');
    var decision = 'unknown';
    var hasVideoLink = false;
    var hasPlaylistLink = false;

    for (var i = 0; i < anchors.length; i += 1) {
      var href = anchors[i].getAttribute('href') || anchors[i].href || '';
      var result = Classifier.classifyHref(index, href);

      if (href.indexOf('watch?') !== -1 || href.indexOf('watch/') !== -1) {
        hasVideoLink = true;
      }
      if (href.indexOf('playlist?') !== -1 || href.indexOf('playlist/') !== -1) {
        hasPlaylistLink = true;
      }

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
    if (decision === 'keep') {
      var keepReason = card.getAttribute(HIDDEN_ATTR);
      if (
        keepReason &&
        (keepReason.indexOf('label-') === 0 || keepReason === 'metadata')
      ) {
        unhide(card);
      }
      return;
    }

    // Visible labels are only a fallback. "Pódcast" is used for playlist
    // cards; "Episodio" can also identify a video card. The title is never
    // inspected, so a song called "Podcast" or "Entrevista" is preserved.
    var labels = card.querySelectorAll(LABEL_SELECTOR);
    for (var j = 0; j < labels.length; j += 1) {
      var labelText = getText(labels[j]);
      if (Classifier.isEpisodeLabel(labelText)) {
        hide(card, 'label-episode');
        return;
      }
      if (
        Classifier.isPodcastLabel(labelText) &&
        !hasVideoLink &&
        (hasPlaylistLink || anchors.length === 0)
      ) {
        hide(card, 'label-podcast');
        return;
      }
    }

    var labelReason = card.getAttribute(HIDDEN_ATTR);
    if (labelReason && labelReason.indexOf('label-') === 0) unhide(card);
  }

  function pruneShelf(shelf) {
    if (Classifier.isNonMusicShelfTitle(getShelfTitle(shelf))) {
      hide(shelf, 'non-music-shelf');
      return;
    }

    var items = Array.prototype.filter.call(
      shelf.querySelectorAll(CARD_SELECTOR),
      function (item) {
        return item.closest(SHELF_SELECTOR) === shelf && isLeafCard(item);
      }
    );

    if (items.length === 0) {
      if (shelf.getAttribute(HIDDEN_ATTR) === 'non-music-shelf') unhide(shelf);
      return;
    }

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

    if (root.nodeType === 1 && root.matches(SHELF_SELECTOR)) {
      pruneShelf(root);
    }

    if (root.querySelectorAll) {
      var shelves = root.querySelectorAll(SHELF_SELECTOR);
      for (var i = 0; i < shelves.length; i += 1) pruneShelf(shelves[i]);
    }
  }

  function processNode(node) {
    if (!node) return;

    if (node.nodeType !== 1) {
      var parent = node.parentElement;
      if (
        parent &&
        (parent.closest(CARD_SELECTOR) ||
          parent.closest(CHIP_SELECTOR) ||
          parent.closest(GUIDE_SELECTOR) ||
          parent.closest(SHELF_SELECTOR))
      ) {
        processNode(parent);
      }
      return;
    }

    var element = node;

    if (element.matches(CHIP_SELECTOR) && Classifier.isPodcastChipText(getChipText(element))) {
      hide(element, 'podcast-chip');
    }

    if (element.matches(GUIDE_SELECTOR) && Classifier.isEpisodesForLaterText(getGuideTitle(element))) {
      hide(element, 'episodes-for-later');
    }

    if (element.matches(CARD_SELECTOR)) classifyCard(element);

    var cards = element.querySelectorAll(CARD_SELECTOR);
    for (var i = 0; i < cards.length; i += 1) classifyCard(cards[i]);

    var chips = element.querySelectorAll(CHIP_SELECTOR);
    for (var j = 0; j < chips.length; j += 1) {
      if (Classifier.isPodcastChipText(getChipText(chips[j]))) {
        hide(chips[j], 'podcast-chip');
      }
    }

    var guides = element.querySelectorAll(GUIDE_SELECTOR);
    for (var k = 0; k < guides.length; k += 1) {
      if (Classifier.isEpisodesForLaterText(getGuideTitle(guides[k]))) {
        hide(guides[k], 'episodes-for-later');
      }
    }

    // A mutation can add an anchor or text inside an existing card, chip or
    // guide entry. Re-evaluate the closest matching ancestor as well.
    var closestCard = element.closest(CARD_SELECTOR);
    if (closestCard) classifyCard(closestCard);

    var closestChip = element.closest(CHIP_SELECTOR);
    if (closestChip && Classifier.isPodcastChipText(getChipText(closestChip))) {
      hide(closestChip, 'podcast-chip');
    }

    var closestGuide = element.closest(GUIDE_SELECTOR);
    if (closestGuide && Classifier.isEpisodesForLaterText(getGuideTitle(closestGuide))) {
      hide(closestGuide, 'episodes-for-later');
    }

    var closestShelf = element.closest(SHELF_SELECTOR);
    if (closestShelf) pruneShelf(closestShelf);
  }

  function flushPending() {
    flushScheduled = false;
    if (pendingNodes.size === 0) return;

    var allNodes = Array.from(pendingNodes);
    pendingNodes.clear();

    // If a container and one of its children were both added in the same
    // batch, processing the container already covers the child.
    var nodes = allNodes.filter(function (node) {
      return !allNodes.some(function (other) {
        return (
          other !== node &&
          other.nodeType === 1 &&
          other.contains(node)
        );
      });
    });

    for (var i = 0; i < nodes.length; i += 1) processNode(nodes[i]);
    pruneShelves(document);
  }

  function scheduleFlush() {
    if (flushScheduled) return;
    flushScheduled = true;
    raf(flushPending);
  }

  function scanAll() {
    var cards = document.querySelectorAll(CARD_SELECTOR);
    for (var i = 0; i < cards.length; i += 1) classifyCard(cards[i]);

    var chips = document.querySelectorAll(CHIP_SELECTOR);
    for (var j = 0; j < chips.length; j += 1) {
      if (Classifier.isPodcastChipText(getChipText(chips[j]))) {
        hide(chips[j], 'podcast-chip');
      }
    }

    var guides = document.querySelectorAll(GUIDE_SELECTOR);
    for (var k = 0; k < guides.length; k += 1) {
      if (Classifier.isEpisodesForLaterText(getGuideTitle(guides[k]))) {
        hide(guides[k], 'episodes-for-later');
      }
    }

    pruneShelves(document);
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

  function updateEarlyCss() {
    var ids = Classifier.getEarlyCssIds(index);
    var key = Array.from(ids).sort().join('|');
    if (key === lastCssKey && earlyStyle && earlyStyle.isConnected) return;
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
  }

  function onIndexUpdated() {
    updateEarlyCss();
    scheduleFullScan();
  }

  function mergePageData(data) {
    if (!data) return;
    Classifier.mergeData(index, data);
    onIndexUpdated();
  }

  function parseScript(script) {
    if (!script || parsedScripts.has(script)) return;
    var text = script.textContent || '';
    if (text.indexOf('initialData.push') === -1) return;

    parsedScripts.add(script);
    var data = Classifier.extractInitialDataFromScriptText(text);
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
        mergePageData(JSON.parse(event.detail));
      } catch (error) {
        // Ignore malformed payloads.
      }
    },
    true
  );

  function requestPageData() {
    try {
      window.dispatchEvent(new CustomEvent('nopodcast:request'));
    } catch (error) {
      // The page bridge is optional; the script-tag fallback still works.
    }
  }

  // ---------------------------------------------------------------------------
  // Observers
  // ---------------------------------------------------------------------------

  var domObserver = new MutationObserver(function (records) {
    for (var i = 0; i < records.length; i += 1) {
      var record = records[i];

      if (record.type === 'childList') {
        for (var j = 0; j < record.addedNodes.length; j += 1) {
          pendingNodes.add(record.addedNodes[j]);
        }
      } else if (record.type === 'characterData') {
        if (record.target.parentElement) {
          pendingNodes.add(record.target.parentElement);
        }
      }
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
