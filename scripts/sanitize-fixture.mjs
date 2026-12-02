#!/usr/bin/env node
/*
 * Anonymizes a personal YouTube Music home capture into the committed fixture.
 * This header is the operational reference; for provenance and the privacy
 * rationale see `tests/fixtures/README.md`.
 *
 * Usage:
 *   node scripts/sanitize-fixture.mjs [input] [output]
 *
 * Defaults: reads `youtubeMusicStartpage.html` from the repository root and
 * writes `tests/fixtures/ytmusic-home.html`. The input is gitignored and kept
 * locally only; only the output is committed.
 *
 * What it rewrites, mechanically:
 *   - Account and session identifiers (visitorData, DATASYNC_ID, XSRF_TOKEN,
 *     profile picture).
 *   - Every content ID (video, playlist, channel, browse) to a deterministic
 *     synthetic ID.
 *   - Titles, artists, channels and thumbnails to generic placeholders.
 * It preserves the structure and the metadata the classifier reads (pageType,
 * musicVideoType, podcast/ links, chip params).
 */

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const Classifier = require('../src/classifier.js');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const inputPath = resolve(root, process.argv[2] || 'youtubeMusicStartpage.html');
const outputPath = resolve(root, process.argv[3] || 'tests/fixtures/ytmusic-home.html');

const PLACEHOLDER_AVATAR = 'https://example.com/avatar.png';
const PLACEHOLDER_THUMB_PREFIX = 'https://example.com/thumb/';

// Both maps below are written in Spanish, but the anonymization does not depend
// on the capture language:
//   - The strings to replace are collected structurally (item titles and
//     subtitles), so every personal title or artist is replaced regardless of
//     the page language.
//   - These maps only decide which short interface labels are left alone. On a
//     non-Spanish capture some generic labels are not recognized and get
//     replaced anyway: a cosmetic over-replacement, never a privacy leak.
//   - TITLE_LABELS is only the replacement text, so the fixture always ends up
//     with Spanish placeholders even when the input page is in another
//     language. The classifier ignores visible text, so this is harmless.
// The only theoretical miss is a personal title that exactly equals one of the
// words in GENERIC_TITLES, and that risk is slightly higher for a Spanish page,
// not lower.
const TITLE_LABELS = {
  show: 'Pódcast de ejemplo',
  episode: 'Episodio de ejemplo',
  album: 'Álbum de ejemplo',
  playlist: 'Lista de ejemplo',
  mix: 'Mix de ejemplo',
  song: 'Canción de ejemplo',
};

// Titles that are actually generic interface labels. They are not replaced
// because they appear inside text such as "Canción añadida a la cola" or
// "Álbum".
const GENERIC_TITLES = new Set([
  'album',
  'albumes',
  'artista',
  'cancion',
  'canciones',
  'episodio',
  'episodios',
  'lista',
  'listas',
  'mix',
  'musica',
  'podcast',
  'podcasts',
  'sencillo',
  'show',
  'single',
  'song',
  'video',
  'videos',
]);

function normalizeText(text) {
  return String(text == null ? '' : text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function hashChars(seed, count) {
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  let out = '';
  let salt = 0;

  while (out.length < count) {
    const digest = createHash('sha256')
      .update(`nopodcast-fixture:${salt}:${seed}`)
      .digest();
    salt += 1;
    for (const byte of digest) {
      out += alphabet[byte % alphabet.length];
      if (out.length === count) break;
    }
  }

  return out;
}

function synthVideo(id) {
  return hashChars(`video:${id}`, 11);
}

function synthPlaylist(id) {
  const prefixes = ['OLAK5uy_', 'RD', 'PL', 'VL', 'LL', 'MP'];
  const prefix = prefixes.find((candidate) => id.startsWith(candidate)) || '';
  return prefix + hashChars(`playlist:${id}`, id.length - prefix.length);
}

function synthBrowse(id) {
  const match = id.match(/^MP([A-Z]{2})/);
  if (match) {
    return `MP${match[1]}` + hashChars(`browse:${id}`, id.length - 4);
  }
  return hashChars(`browse:${id}`, id.length);
}

function synthChannel(id) {
  return 'UC' + hashChars(`channel:${id}`, 22);
}

function decodeJsString(raw) {
  return raw.replace(
    /\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|.)/g,
    (match, escape) => {
      if (escape[0] === 'x') {
        return String.fromCharCode(parseInt(escape.slice(1), 16));
      }
      if (escape[0] === 'u') {
        return String.fromCharCode(parseInt(escape.slice(1), 16));
      }
      switch (escape) {
        case 'n':
          return '\n';
        case 'r':
          return '\r';
        case 't':
          return '\t';
        default:
          return escape;
      }
    }
  );
}

function escapeJsString(value) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeHtml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function replaceAll(haystack, needle, replacement) {
  if (!needle || needle === replacement) return haystack;
  return haystack.split(needle).join(replacement);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function walk(value, visit) {
  if (!value || typeof value !== 'object') return;
  visit(value);
  if (Array.isArray(value)) {
    value.forEach((child) => walk(child, visit));
    return;
  }
  for (const key of Object.keys(value)) walk(value[key], visit);
}

function collectRuns(node, out) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    node.forEach((child) => collectRuns(child, out));
    return out;
  }
  if (Array.isArray(node.runs)) {
    for (const run of node.runs) {
      if (typeof run.text === 'string') out.push(run.text);
    }
  }
  if (typeof node.label === 'string') out.push(node.label);
  for (const key of Object.keys(node)) {
    if (key === 'runs' || key === 'label') continue;
    collectRuns(node[key], out);
  }
  return out;
}

function detectType(item) {
  const serialized = JSON.stringify(item);
  if (
    serialized.includes('MUSIC_PAGE_TYPE_PODCAST_SHOW_DETAIL_PAGE') ||
    /"browseId":"MPSP/.test(serialized)
  ) {
    return 'show';
  }
  if (
    serialized.includes('MUSIC_PAGE_TYPE_NON_MUSIC_AUDIO_TRACK_PAGE') ||
    serialized.includes('MUSIC_VIDEO_TYPE_PODCAST_EPISODE') ||
    /"browseId":"MPED/.test(serialized)
  ) {
    return 'episode';
  }
  if (
    serialized.includes('MUSIC_PAGE_TYPE_ALBUM') ||
    /"browseId":"MPRE/.test(serialized)
  ) {
    return 'album';
  }
  if (/"playlistId":"(RD|PL|OLAK5uy_)/.test(serialized)) {
    return 'mix';
  }
  if (
    serialized.includes('MUSIC_PAGE_TYPE_PLAYLIST') ||
    serialized.includes('watchPlaylistEndpoint')
  ) {
    return 'playlist';
  }
  return 'song';
}

function isGenericText(value) {
  const text = value.trim();
  if (text.length < 3) return true;
  if (/^[•·|]+$/.test(text)) return true;
  if (/^(Quedan|Faltan)\s+\d+/i.test(text)) return true;
  if (/^\d+\s*(min|minutos?|s|seg|segundos?|h|horas?)$/i.test(text)) {
    return true;
  }
  if (/^\d+:\d+$/.test(text)) return true;
  if (/^(Hace|hace)\s+/.test(text)) return true;
  if (
    /^(Reproducir|Pausar|Guardar|Compartir|Más|Menú|Añadir|Quitar|Marcar|Episodios para más tarde)$/i.test(
      text
    )
  ) {
    return true;
  }
  return false;
}

function collectItem(item, index, maps) {
  const type = detectType(item);
  const label = TITLE_LABELS[type] || TITLE_LABELS.song;
  const renderer =
    item.musicTwoRowItemRenderer ||
    item.musicMultiRowListItemRenderer ||
    item.musicResponsiveListItemRenderer ||
    item;

  const titleTexts = collectRuns(renderer.title, []);
  for (const text of titleTexts) {
    const normalized = normalizeText(text);
    if (
      !isGenericText(text) &&
      !GENERIC_TITLES.has(normalized) &&
      !maps.text.has(text)
    ) {
      maps.text.set(text, `${label} ${index}`);
    }
  }

  const subtitleTexts = [
    ...collectRuns(renderer.subtitle, []),
    ...collectRuns(renderer.secondSubtitle, []),
    ...collectRuns(renderer.longBylineText, []),
    ...collectRuns(renderer.shortBylineText, []),
    ...collectRuns(renderer.flexColumns, []),
  ];
  for (const text of subtitleTexts) {
    const normalized = normalizeText(text);
    if (
      !isGenericText(text) &&
      !GENERIC_TITLES.has(normalized) &&
      !maps.text.has(text)
    ) {
      maps.text.set(text, `Artista de ejemplo ${index}`);
    }
  }

  // Compound labels such as "Reproducir <título>" or "Ir al canal <artista>".
  // The whole string is replaced so that pieces of titles are not swapped with
  // artist names.
  const sensitive = [...titleTexts, ...subtitleTexts].filter((text) =>
    maps.text.has(text)
  );
  walk(item, (node) => {
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (typeof value !== 'string' || value.length < 3) continue;
      if (maps.text.has(value)) continue;
      if (sensitive.some((text) => value.includes(text))) {
        maps.text.set(value, `${label} ${index}`);
      }
    }
  });

  walk(item, (node) => {
    for (const key of ['videoId', 'addedVideoId', 'removedVideoId']) {
      if (typeof node[key] === 'string' && node[key].length >= 6) {
        maps.video.add(node[key]);
      }
    }
    if (typeof node.playlistId === 'string' && node.playlistId.length >= 6) {
      maps.playlist.add(node.playlistId);
    }
    if (typeof node.browseId === 'string') {
      const id = node.browseId;
      if (id.startsWith('MPED') && id.length > 4) {
        maps.video.add(id.slice(4));
      } else if (id.startsWith('MPSP') && id.length > 4) {
        maps.playlist.add(id.slice(4));
      } else if (id.startsWith('UC') && id.length === 24) {
        maps.channel.add(id);
      } else if (id.startsWith('FEmusic_')) {
        // Interface identifier, not a content one.
      } else if (id.startsWith('VL') && id.length > 2) {
        maps.playlist.add(id.slice(2));
      } else if (id.startsWith('MP') && id.length >= 8) {
        maps.browse.add(id);
      } else if (/^(PL|RD|OLAK5uy_|LL)/.test(id) && id.length >= 8) {
        maps.playlist.add(id);
      }
    }

    if (node.thumbnail && Array.isArray(node.thumbnail.thumbnails)) {
      for (const thumb of node.thumbnail.thumbnails) {
        if (typeof thumb.url === 'string') maps.urls.add(thumb.url);
      }
    }
    if (Array.isArray(node.thumbnails)) {
      for (const thumb of node.thumbnails) {
        if (thumb && typeof thumb.url === 'string') maps.urls.add(thumb.url);
      }
    }
  });
}

const ITEM_RENDERERS = [
  'musicTwoRowItemRenderer',
  'musicMultiRowListItemRenderer',
  'musicResponsiveListItemRenderer',
];

function isItemRenderer(node) {
  return ITEM_RENDERERS.some((key) => node[key]);
}

function buildMaps(initialData) {
  const maps = {
    text: new Map(),
    video: new Set(),
    playlist: new Set(),
    channel: new Set(),
    browse: new Set(),
    urls: new Set(),
  };
  const items = [];

  // Anonymizes every item, not only those in the history shelves: this way the
  // fixture does not depend on shelf titles or on the capture language.
  walk(initialData, (node) => {
    if (isItemRenderer(node)) items.push(node);
  });

  let index = 0;
  for (const item of items) {
    index += 1;
    collectItem(item, index, maps);
  }

  const idMap = new Map();
  for (const id of maps.video) idMap.set(id, synthVideo(id));
  for (const id of maps.playlist) idMap.set(id, synthPlaylist(id));
  for (const id of maps.channel) idMap.set(id, synthChannel(id));
  for (const id of maps.browse) idMap.set(id, synthBrowse(id));

  const urlMap = new Map();
  let thumbIndex = 0;
  for (const url of maps.urls) {
    thumbIndex += 1;
    urlMap.set(url, `${PLACEHOLDER_THUMB_PREFIX}${thumbIndex}.jpg`);
  }

  return { idMap, textMap: maps.text, urlMap, itemCount: index };
}

function transformString(value, idEntries, textMap, urlMap) {
  if (textMap.has(value)) return textMap.get(value);
  if (urlMap.has(value)) return urlMap.get(value);

  let out = value;
  for (const [original, synthetic] of idEntries) {
    out = replaceAll(out, original, synthetic);
  }
  return out;
}

function transformDataDeep(value, idEntries, textMap, urlMap) {
  if (Array.isArray(value)) {
    return value.map((child) =>
      transformDataDeep(child, idEntries, textMap, urlMap)
    );
  }
  if (!value || typeof value !== 'object') {
    return typeof value === 'string'
      ? transformString(value, idEntries, textMap, urlMap)
      : value;
  }

  const out = {};
  for (const key of Object.keys(value)) {
    out[key] = transformDataDeep(value[key], idEntries, textMap, urlMap);
  }
  return out;
}

function rebuildInitialDataScript(html, initialData) {
  const scriptMatch = html.match(
    /<script\b[^>]*>([\s\S]*?initialData\.push[\s\S]*?)<\/script>/
  );
  if (!scriptMatch) {
    throw new Error('Could not find the initialData.push script');
  }

  const paths = [];
  const pathPattern = /initialData\.push\(\{path:\s*'((?:[^'\\]|\\.)*)'/g;
  let pathMatch;
  while ((pathMatch = pathPattern.exec(scriptMatch[1])) !== null) {
    paths.push(decodeJsString(pathMatch[1]));
  }

  const pushes = initialData.map((entry, index) => {
    const path = paths[index] || (index === 0 ? '/guide' : '/browse');
    const data = escapeJsString(JSON.stringify(entry));
    return `initialData.push({path: '${escapeJsString(path)}', params: {}, data: '${data}'});`;
  });

  const content = `try {const initialData = [];${pushes.join(
    ''
  )}ytcfg.set({'YTMUSIC_INITIAL_DATA': initialData});} catch (e) {}`;

  return (
    html.slice(0, scriptMatch.index) +
    scriptMatch[0].replace(scriptMatch[1], () => content) +
    html.slice(scriptMatch.index + scriptMatch[0].length)
  );
}

function applyTextMap(html, textMap) {
  const entries = [...textMap.entries()].sort(
    (a, b) => b[0].length - a[0].length
  );

  for (const [original, replacement] of entries) {
    const variants = new Set([
      original,
      escapeHtml(original),
      original.replace(/'/g, '&#x27;'),
      original.replace(/'/g, '&#039;'),
    ]);
    for (const variant of variants) {
      html = replaceAll(html, variant, replacement);
    }
  }

  return html;
}

function applyTextMapToDom(html, textMap) {
  const match = html.match(
    /<script\b[^>]*>[\s\S]*?initialData\.push[\s\S]*?<\/script>/
  );
  if (!match) return applyTextMap(html, textMap);

  const start = match.index;
  const end = start + match[0].length;
  return (
    applyTextMap(html.slice(0, start), textMap) +
    match[0] +
    applyTextMap(html.slice(end), textMap)
  );
}

function applyIdMap(html, idMap) {
  const entries = [...idMap.entries()].sort(
    (a, b) => b[0].length - a[0].length
  );
  for (const [original, replacement] of entries) {
    html = replaceAll(html, original, replacement);
  }
  return html;
}

function applyUrlMap(html, urlMap) {
  for (const [original, replacement] of urlMap) {
    html = replaceAll(html, original, replacement);
    html = replaceAll(html, escapeHtml(original), replacement);
  }
  return html;
}

function scrubAccount(html) {
  const visitorData = 'CgtkdW1teXZpc2l0b3ISGAoKcGxhY2Vob2xkZXI';
  const datasyncId = '000000000000000000000||';
  const xsrfToken = 'dummy_xsrf_token_for_fixture';
  const apiKey = 'AIza' + '0'.repeat(35);

  html = html.replace(
    /("visitorData":")[^"]*(")/g,
    (match, start, end) => start + visitorData + end
  );
  html = html.replace(
    /("DATASYNC_ID":")[^"]*(")/g,
    (match, start, end) => start + datasyncId + end
  );
  html = html.replace(
    /("XSRF_TOKEN":")[^"]*(")/g,
    (match, start, end) => start + xsrfToken + end
  );
  html = html.replace(
    /("SESSION_INDEX":")[^"]*(")/,
    (match, start, end) => start + '0' + end
  );
  html = html.replace(
    /("LOGGED_IN":)(?:true|false)/,
    (match, start) => start + 'false'
  );
  html = html.replace(
    /("key":"logged_in","value":")1(")/g,
    (match, start, end) => start + '0' + end
  );
  html = html.replace(/AIza[0-9A-Za-z_-]{35}/g, apiKey);

  const avatarMatch = html.match(
    /ytmusic-settings-button[^>]*?delayed-src="([^"]+)"/
  );
  if (avatarMatch) {
    const avatarUrl = avatarMatch[1];
    const hashMatch = avatarUrl.match(/yt3\.ggpht\.com\/([^=/?"'\\]+)/);
    if (hashMatch) {
      const pattern = new RegExp(
        `https://yt3\\.ggpht\\.com/${escapeRegExp(hashMatch[1])}[^"'\\\\\\s<>]*`,
        'g'
      );
      html = html.replace(pattern, PLACEHOLDER_AVATAR);
    } else {
      html = replaceAll(html, avatarUrl, PLACEHOLDER_AVATAR);
      html = replaceAll(html, escapeHtml(avatarUrl), PLACEHOLDER_AVATAR);
    }
  } else {
    console.warn('Warning: could not find the account avatar URL.');
  }

  return html;
}

function captureAccountValues(html) {
  const values = [];
  for (const key of ['visitorData', 'DATASYNC_ID', 'XSRF_TOKEN']) {
    const match = html.match(new RegExp(`"${key}":"([^"]*)"`));
    if (match && match[1]) values.push(match[1]);
  }
  const avatar = html.match(
    /ytmusic-settings-button[^>]*?delayed-src="([^"]+)"/
  );
  if (avatar) {
    values.push(avatar[1]);
    const hash = avatar[1].match(/yt3\.ggpht\.com\/([^=/?"'\\]+)/);
    if (hash) values.push(hash[1]);
  }
  return values;
}

function verify(html, idMap, textMap, accountValues) {
  const problems = [];

  for (const [original] of idMap) {
    if (html.includes(original)) problems.push(`Original ID present: ${original}`);
  }
  for (const [original] of textMap) {
    if (html.includes(original)) problems.push(`Original text present: ${original}`);
  }
  for (const value of accountValues) {
    if (html.includes(value)) problems.push(`Account value present: ${value}`);
  }

  const outputData = Classifier.extractInitialDataFromHtml(html);
  const strings = new Set();
  walk(outputData, (node) => {
    for (const key of Object.keys(node)) {
      if (typeof node[key] === 'string') strings.add(node[key]);
    }
  });

  for (const [original] of idMap) {
    if (strings.has(original)) problems.push(`Original ID in initialData: ${original}`);
  }

  return { problems, outputData };
}

function main() {
  const html = readFileSync(inputPath, 'utf8');
  const initialData = Classifier.extractInitialDataFromHtml(html);
  if (!initialData.length) {
    throw new Error('Could not find YTMUSIC_INITIAL_DATA in the capture.');
  }

  const { idMap, textMap, urlMap, itemCount } = buildMaps(initialData);
  const idEntries = [...idMap.entries()].sort(
    (a, b) => b[0].length - a[0].length
  );

  const transformed = initialData.map((entry) =>
    transformDataDeep(entry, idEntries, textMap, urlMap)
  );

  const accountValues = captureAccountValues(html);

  let output = rebuildInitialDataScript(html, transformed);
  output = scrubAccount(output);
  output = applyUrlMap(output, urlMap);
  output = applyIdMap(output, idMap);
  output = applyTextMapToDom(output, textMap);

  const { problems } = verify(output, idMap, textMap, accountValues);
  if (problems.length) {
    console.error('Verification failed:');
    for (const problem of problems.slice(0, 20)) console.error('  - ' + problem);
    process.exitCode = 1;
  }

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, output);

  console.log(`Fixture: ${outputPath}`);
  console.log(`Anonymized items: ${itemCount}`);
  console.log(`Remapped IDs: ${idMap.size} (videos, playlists, channels and browse)`);
  console.log(`Replaced texts: ${textMap.size}`);
  console.log(`Replaced thumbnails: ${urlMap.size}`);
  console.log(`Size: ${html.length} -> ${output.length} bytes`);
  if (process.env.SHOW_ID_MAP) {
    for (const [original, synthetic] of idMap) {
      console.log(`${original} -> ${synthetic}`);
    }
  }
}

main();
