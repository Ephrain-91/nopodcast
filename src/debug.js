/*
 * NoPodcast diagnostic logger.
 *
 * DOM-free and storage-free. It starts disabled; content.js and page.js
 * configure it from the shared settings. Every method is a cheap no-op while
 * disabled, so instrumentation can stay in the source without a runtime cost.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NoPodcastDebug = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SLOW_MS = 50;
  var SUMMARY_INTERVAL_MS = 5000;
  var MAX_ENTRIES = 64;

  function normalizeConfig(raw) {
    var config = raw && typeof raw === 'object' ? raw : {};
    return {
      enabled: config.enabled === true,
      level: config.level === 'verbose' ? 'verbose' : 'summary',
      categories: Array.isArray(config.categories)
        ? config.categories.slice()
        : null,
    };
  }

  function formatValue(value) {
    if (typeof value === 'number') {
      if (!isFinite(value)) return '0';
      return value % 1 === 0 ? String(value) : value.toFixed(1);
    }
    return String(value);
  }

  function create(options) {
    var opts = options || {};
    var world = opts.world || 'page';
    var now =
      typeof opts.now === 'function'
        ? opts.now
        : function () {
            return typeof performance !== 'undefined' &&
              typeof performance.now === 'function'
              ? performance.now()
              : Date.now();
          };
    var sink = opts.sink || (typeof console !== 'undefined' ? console : null);
    var autoSummary = opts.autoSummary !== false;
    var setTimer = autoSummary
      ? opts.setInterval ||
        (typeof setInterval === 'function' ? setInterval : null)
      : null;
    var clearTimer = autoSummary
      ? opts.clearInterval ||
        (typeof clearInterval === 'function' ? clearInterval : null)
      : null;

    var config = normalizeConfig(opts.config);
    var wasEnabled = config.enabled;
    var timer = null;
    var spans = new Map();
    var counters = new Map();
    var gauges = new Map();

    function on(category) {
      if (!config.enabled) return false;
      if (!config.categories) return true;
      return config.categories.indexOf(category) >= 0;
    }

    function write(line) {
      if (!sink || typeof sink.log !== 'function') return;
      sink.log(line);
    }

    function announce() {
      write(
        '[NoPodcast][' +
          world +
          '] diagnostic logging enabled (' +
          config.level +
          ')'
      );
    }

    function startTimer() {
      if (!autoSummary || timer !== null || !setTimer) return;
      timer = setTimer(summary, SUMMARY_INTERVAL_MS);
    }

    function stopTimer() {
      if (timer === null) return;
      if (clearTimer) clearTimer(timer);
      timer = null;
    }

    function configure(raw) {
      config = normalizeConfig(raw);
      if (config.enabled) {
        if (!wasEnabled) announce();
        startTimer();
      } else {
        stopTimer();
      }
      wasEnabled = config.enabled;
    }

    function record(category, label, duration, meta) {
      var key = category + ':' + label;
      var entry = spans.get(key);

      if (!entry) {
        if (spans.size >= MAX_ENTRIES) return;
        entry = {
          category: category,
          label: label,
          count: 0,
          total: 0,
          max: 0,
          meta: null,
        };
        spans.set(key, entry);
      }

      entry.count += 1;
      entry.total += duration;
      if (duration > entry.max) entry.max = duration;

      if (!meta) return;
      if (!entry.meta) entry.meta = {};

      var keys = Object.keys(meta);
      for (var i = 0; i < keys.length; i += 1) {
        var name = keys[i];
        var value = meta[name];
        if (typeof value === 'number') {
          entry.meta[name] = Math.max(entry.meta[name] || 0, value);
        } else {
          entry.meta[name] = value;
        }
      }
    }

    function emit(category, label, duration, meta) {
      var parts = [
        '[NoPodcast][' + world + '][' + category + ':' + label + ']',
        duration.toFixed(1) + 'ms',
      ];

      if (meta) {
        var keys = Object.keys(meta);
        for (var i = 0; i < keys.length; i += 1) {
          parts.push(keys[i] + '=' + formatValue(meta[keys[i]]));
        }
      }

      write(parts.join(' '));
    }

    function start(category, label) {
      if (!on(category)) return null;

      var started = now();
      var done = false;

      return function end(meta) {
        if (done) return;
        done = true;

        var duration = now() - started;
        record(category, label, duration, meta);

        if (config.level === 'verbose' || duration >= SLOW_MS) {
          emit(category, label, duration, meta);
        }
      };
    }

    function count(category, name, amount) {
      if (!on(category)) return;

      var key = category + ':' + name;
      var entry = counters.get(key);

      if (!entry) {
        if (counters.size >= MAX_ENTRIES) return;
        entry = { category: category, name: name, value: 0 };
        counters.set(key, entry);
      }

      entry.value += typeof amount === 'number' ? amount : 1;
    }

    function sample(category, name, value) {
      if (!on(category)) return;
      gauges.set(category + ':' + name, {
        category: category,
        name: name,
        value: value,
      });
    }

    function log(category, message) {
      if (!on(category) || config.level !== 'verbose') return;
      write('[NoPodcast][' + world + '][' + category + '] ' + message);
    }

    function warn(category, message) {
      if (!on(category)) return;

      var line = '[NoPodcast][' + world + '][' + category + '] ' + message;
      if (sink && typeof sink.warn === 'function') sink.warn(line);
      else write(line);
    }

    function summary() {
      if (!config.enabled) return null;

      var parts = [];

      spans.forEach(function (entry) {
        var average = entry.count ? entry.total / entry.count : 0;
        var text =
          entry.category +
          ':' +
          entry.label +
          ' n=' +
          entry.count +
          ' avg=' +
          average.toFixed(1) +
          ' max=' +
          entry.max.toFixed(1);

        if (entry.meta) {
          var metaKeys = Object.keys(entry.meta);
          for (var i = 0; i < metaKeys.length; i += 1) {
            text +=
              ' ' + metaKeys[i] + '=' + formatValue(entry.meta[metaKeys[i]]);
          }
        }

        parts.push(text);
      });

      counters.forEach(function (entry) {
        parts.push(
          'count:' + entry.category + ':' + entry.name + '=' + entry.value
        );
      });

      gauges.forEach(function (entry) {
        parts.push(
          entry.category + ':' + entry.name + '=' + formatValue(entry.value)
        );
      });

      if (parts.length) {
        write('[NoPodcast][' + world + '][summary] ' + parts.join(' | '));
      }

      spans.clear();
      counters.clear();
      gauges.clear();

      return parts;
    }

    function snapshot() {
      var result = { spans: [], counters: [], gauges: [] };

      spans.forEach(function (entry) {
        result.spans.push({
          category: entry.category,
          label: entry.label,
          count: entry.count,
          total: entry.total,
          max: entry.max,
          meta: entry.meta,
        });
      });

      counters.forEach(function (entry) {
        result.counters.push({
          category: entry.category,
          name: entry.name,
          value: entry.value,
        });
      });

      gauges.forEach(function (entry) {
        result.gauges.push({
          category: entry.category,
          name: entry.name,
          value: entry.value,
        });
      });

      return result;
    }

    configure(opts.config);

    return {
      on: on,
      configure: configure,
      start: start,
      count: count,
      sample: sample,
      log: log,
      warn: warn,
      summary: summary,
      snapshot: snapshot,
      constants: {
        SLOW_MS: SLOW_MS,
        SUMMARY_INTERVAL_MS: SUMMARY_INTERVAL_MS,
      },
    };
  }

  return {
    SLOW_MS: SLOW_MS,
    SUMMARY_INTERVAL_MS: SUMMARY_INTERVAL_MS,
    create: create,
  };
});
