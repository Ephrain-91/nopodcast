import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const Debug = require('../src/debug.js');

function harness(config) {
  let time = 0;
  const lines = [];

  const logger = Debug.create({
    world: 'test',
    config,
    autoSummary: false,
    now: () => time,
    sink: {
      log(line) {
        lines.push(line);
      },
      warn(line) {
        lines.push(line);
      },
    },
  });

  return {
    logger,
    lines,
    advance(ms) {
      time += ms;
    },
  };
}

test('disabled logger is a no-op', () => {
  const { logger, lines } = harness({ enabled: false });

  assert.equal(logger.start('dom', 'flush'), null);
  logger.count('dom', 'flushes');
  logger.sample('css', 'ids', 10);
  logger.log('dom', 'hidden');

  assert.equal(logger.summary(), null);
  assert.deepEqual(lines, []);
});

test('summary mode records but only emits slow spans', () => {
  const { logger, lines, advance } = harness({
    enabled: true,
    level: 'summary',
    categories: ['dom'],
  });

  const fast = logger.start('dom', 'flush');
  advance(10);
  fast({ nodes: 3 });

  const slow = logger.start('dom', 'flush');
  advance(80);
  slow({ nodes: 9 });

  assert.equal(lines.length, 1);
  assert.match(lines[0], /\[NoPodcast\]\[test\]\[dom:flush\] 80\.0ms/);
  assert.match(lines[0], /nodes=9/);
});

test('verbose mode emits every span', () => {
  const { logger, lines, advance } = harness({
    enabled: true,
    level: 'verbose',
    categories: ['dom'],
  });

  const end = logger.start('dom', 'flush');
  advance(2);
  end({ nodes: 1 });

  assert.equal(lines.length, 1);
  assert.match(lines[0], /2\.0ms/);
});

test('category filter disables unrelated spans', () => {
  const { logger, lines, advance } = harness({
    enabled: true,
    level: 'verbose',
    categories: ['css'],
  });

  assert.equal(logger.start('dom', 'flush'), null);

  const end = logger.start('css', 'update');
  advance(5);
  end({ rules: 2 });

  assert.equal(lines.length, 1);
  assert.match(lines[0], /css:update/);
});

test('summary aggregates spans, counters and gauges', () => {
  const { logger, lines, advance } = harness({
    enabled: true,
    level: 'verbose',
    categories: ['dom', 'css'],
  });

  for (let i = 0; i < 2; i += 1) {
    const end = logger.start('dom', 'flush');
    advance(10 + i * 10);
    end({ nodes: i + 1 });
  }

  logger.count('dom', 'flushes', 2);
  logger.sample('css', 'ids', 42);
  logger.summary();

  const summary = lines.find((line) => line.includes('[summary]'));
  assert.ok(summary);
  assert.match(summary, /dom:flush n=2/);
  assert.match(summary, /count:dom:flushes=2/);
  assert.match(summary, /css:ids=42/);
});

test('configure can enable and disable at runtime', () => {
  const { logger, lines, advance } = harness({ enabled: false });

  logger.configure({ enabled: true, level: 'verbose', categories: ['scan'] });

  const end = logger.start('scan', 'all');
  advance(3);
  end({ cards: 1 });

  assert.equal(lines.length, 2);
  assert.match(lines[0], /diagnostic logging enabled/);
  assert.match(lines[1], /scan:all/);

  logger.configure({ enabled: false });
  assert.equal(logger.start('scan', 'all'), null);
});
