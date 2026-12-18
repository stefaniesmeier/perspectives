// Syncs the public Google Photos shared album into site/photos.
// Runs on a schedule in GitHub Actions (see .github/workflows/sync.yml).
// Needs Node 20 or newer and the image library sharp (npm ci installs it).
//
// Why scraping: since March 2025 the Google Photos Library API can only read
// albums an app created itself, so a shared album you made in the Photos app
// can't be read through the API. The public share page, however, embeds the
// list of photos as data, which is what this script reads.

import { readFile, writeFile, mkdir, readdir, unlink, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import sharp from 'sharp';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ALBUM_URL = process.env.ALBUM_URL || 'https://photos.app.goo.gl/9RvLLVCeMYSLc5acA';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(ROOT, 'site');
const IMG = join(SITE, 'img');
const LEGACY = join(SITE, 'photos'); // JPEGs from before the switch to WebP; converted, then removed
const MANIFEST = join(SITE, 'photos.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

// Find the JSON value that starts at text[start] ('[' or '{') and return it.
function sliceJson(text, start) {
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') { if (--depth === 0) return text.slice(start, i + 1); }
  }
  throw new Error('Unterminated JSON in album page');
}

export function parseAlbum(html) {
  const key = html.indexOf("key: 'ds:1'");
  if (key < 0) throw new Error('Album data not found on the page (is the album still shared by link?)');
  const dataAt = html.indexOf('data:', key);
  const data = JSON.parse(sliceJson(html, html.indexOf('[', dataAt)));
  const items = (data[1] || [])
    .filter(it => Array.isArray(it) && typeof it[0] === 'string' && Array.isArray(it[1]) && typeof it[1][0] === 'string')
    .map(it => ({ id: it[0], src: it[1][0], w: it[1][1], h: it[1][2], taken: it[2], bytes: Number(it[1][9]?.[0]) || 0 }))
    .filter(p => /^[A-Za-z0-9_-]+$/.test(p.id) && p.w > 0 && p.h > 0);
  return { title: data[3]?.[1] || '', items, more: Boolean(data[2]) };
}

// The sizes the site uses, all WebP (about a quarter of a JPEG's size at the same look):
// two grid thumbnails already cropped to the grid's 4:5 frame (the browser picks one for
// the screen) and one large version for full screen.
export const SIZES = [
  { suffix: 's', w: 480, h: 600, crop: true, quality: 75 },
  { suffix: 'm', w: 800, h: 1000, crop: true, quality: 75 },
  { suffix: 'l', w: 2000, h: 2000, crop: false, quality: 82 },
];
export const imageFiles = id => SIZES.map(s => `${id}-${s.suffix}.webp`);

export async function makeImages(source, id, dir = IMG) {
  for (const s of SIZES) {
    const img = sharp(source).rotate();
    const sized = s.crop
      ? img.resize(s.w, s.h, { fit: 'cover', position: 'centre' })
      : img.resize(s.w, s.h, { fit: 'inside', withoutEnlargement: true });
    await sized.webp({ quality: s.quality, effort: 5 }).toFile(join(dir, `${id}-${s.suffix}.webp`));
  }
}

async function download(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`Download failed ${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

// Makes any missing WebP files. A photo saved as JPEG before the switch is converted
// from that file instead of being downloaded again.
export async function ensureImages(p, dir = IMG, legacyDir = LEGACY) {
  if (imageFiles(p.id).every(f => existsSync(join(dir, f)))) return false;
  const legacy = join(legacyDir, `${p.id}.jpg`);
  const source = existsSync(legacy) ? await readFile(legacy) : await download(`${p.src}=w2400-h2400`);
  await makeImages(source, p.id, dir);
  return true;
}

async function main() {
  const res = await fetch(ALBUM_URL, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, redirect: 'follow', signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`Album page answered ${res.status}`);
  const { title, items, more } = parseAlbum(await res.text());
  console.log(`Album "${title}": ${items.length} photos`);
  if (more) console.warn('Warning: the album has more photos than its first page; only the first page is synced.');

  const previous = existsSync(MANIFEST) ? JSON.parse(await readFile(MANIFEST, 'utf8')) : [];
  // Safety net: if Google changes its page and we read nothing, keep the site as it is.
  if (items.length === 0 && previous.length > 0) throw new Error('Read 0 photos; leaving the site unchanged.');

  await mkdir(IMG, { recursive: true });
  let added = 0;
  for (const p of items) if (await ensureImages(p)) added++;

  // Mirror the album: photos removed from it leave the site too.
  const keep = new Set(items.flatMap(p => imageFiles(p.id)));
  let removed = 0;
  for (const f of await readdir(IMG)) {
    if (f.endsWith('.webp') && !keep.has(f)) { await unlink(join(IMG, f)); if (f.endsWith('-l.webp')) removed++; }
  }
  // The old JPEGs are no longer used once every photo has its WebP files.
  await rm(LEGACY, { recursive: true, force: true });

  const manifest = items
    .map(({ id, w, h, taken, bytes }) => ({ id, w, h, taken, bytes }))
    .sort((a, b) => b.taken - a.taken); // newest first
  await writeFile(MANIFEST, JSON.stringify(manifest, null, 1) + '\n');
  console.log(`Added ${added}, removed ${removed}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(err.message); process.exit(1); });
}
