import {
  cp,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const srcDir = join(root, 'src');
const distDir = join(root, 'dist');
const packageJson = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const version = packageJson.version;

if (!/^\d+(\.\d+){0,3}$/.test(version)) {
  throw new Error(`Invalid version in package.json: ${version}`);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function merge(base, extra) {
  if (Array.isArray(base) || Array.isArray(extra)) {
    return extra === undefined ? base : extra;
  }

  if (isObject(base) && isObject(extra)) {
    const result = { ...base };
    for (const key of Object.keys(extra)) {
      result[key] = merge(base[key], extra[key]);
    }
    return result;
  }

  return extra === undefined ? base : extra;
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFiles(path)));
    } else if (entry.isFile()) {
      files.push(path);
    }
  }

  return files;
}

async function copyFile(from, to) {
  await mkdir(dirname(to), { recursive: true });
  await cp(from, to);
}

async function buildBrowser(name, specificManifest) {
  const baseManifest = await readJson(join(srcDir, 'manifest.base.json'));
  const manifest = merge(merge(baseManifest, specificManifest), { version });
  const outDir = join(distDir, name);

  await mkdir(outDir, { recursive: true });
  await writeFile(
    join(outDir, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`
  );

  for (const file of [
    'classifier.js',
    'settings.js',
    'debug.js',
    'tree.js',
    'content.js',
    'page.js',
    'styles.css',
    'options.html',
    'options.css',
    'options.js',
  ]) {
    await copyFile(join(srcDir, file), join(outDir, file));
  }

  const iconsDir = join(srcDir, 'icons');
  if (existsSync(iconsDir)) {
    await cp(iconsDir, join(outDir, 'icons'), { recursive: true });
  }

  const localesDir = join(srcDir, '_locales');
  if (existsSync(localesDir)) {
    await cp(localesDir, join(outDir, '_locales'), { recursive: true });
  }

  return outDir;
}

// ---------------------------------------------------------------------------
// Minimal ZIP writer (no dependencies). It writes standard deflate entries and
// works for both the Chrome ZIP and the Firefox XPI.
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const time =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const day =
    (((date.getFullYear() - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { time, day };
}

function createZip(entries) {
  const now = new Date();
  const { time, day } = dosDateTime(now);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const compressed = deflateRawSync(data, { level: 9 });
    const checksum = crc32(data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(time, 10);
    localHeader.writeUInt16LE(day, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(name.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, name, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(time, 12);
    centralHeader.writeUInt16LE(day, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(name.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, name);

    offset += localHeader.length + name.length + compressed.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, end]);
}

async function packageBrowser(browser, extension) {
  const directory = join(distDir, browser);
  const files = await listFiles(directory);
  const entries = [];

  for (const file of files) {
    entries.push({
      name: relative(directory, file).split('\\').join('/'),
      data: await readFile(file),
    });
  }

  const archive = createZip(entries);
  const output = join(distDir, `nopodcast-${browser}.${extension}`);
  await writeFile(output, archive);
  return output;
}

// ---------------------------------------------------------------------------

const chromeManifest = await readJson(join(srcDir, 'manifest.chrome.json'));
const firefoxManifest = await readJson(join(srcDir, 'manifest.firefox.json'));

await rm(distDir, { recursive: true, force: true });

const chromeDir = await buildBrowser('chrome', chromeManifest);
const firefoxDir = await buildBrowser('firefox', firefoxManifest);

console.log(`Version ${version}`);
console.log(`Chrome:  ${relative(root, chromeDir)}`);
console.log(`Firefox: ${relative(root, firefoxDir)}`);

if (process.argv.includes('--package')) {
  const chromeZip = await packageBrowser('chrome', 'zip');
  const firefoxXpi = await packageBrowser('firefox', 'xpi');
  console.log(`Chrome package:  ${relative(root, chromeZip)}`);
  console.log(`Firefox package: ${relative(root, firefoxXpi)}`);
}
