// Syncs the public Google Photos shared album into site/photos.
// Runs on a schedule in GitHub Actions (see .github/workflows/sync.yml).
// No dependencies: needs Node 20 or newer.
//
// Why scraping: since March 2025 the Google Photos Library API can only read
// albums an app created itself, so a shared album you made in the Photos app
// can't be read through the API. The public share page, however, embeds the
// list of photos as data, which is what this script reads.

import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ALBUM_URL = process.env.ALBUM_URL || 'https://photos.app.goo.gl/9RvLLVCeMYSLc5acA';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(ROOT, 'site');
const LARGE = join(SITE, 'photos');
const SMALL = join(SITE, 'photos', 'sm');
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

async function download(url, file) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`Download failed ${res.status} for ${file}`);
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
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

  await mkdir(SMALL, { recursive: true });
  let added = 0;
  for (const p of items) {
    const big = join(LARGE, `${p.id}.jpg`), sm = join(SMALL, `${p.id}.jpg`);
    if (!existsSync(big)) { await download(`${p.src}=w2400-h2400`, big); added++; }
    if (!existsSync(sm)) await download(`${p.src}=w1000-h1000`, sm);
  }

  // Mirror the album: photos removed from it leave the site too.
  const keep = new Set(items.map(p => `${p.id}.jpg`));
  let removed = 0;
  for (const dir of [LARGE, SMALL]) {
    for (const f of await readdir(dir)) {
      if (f.endsWith('.jpg') && !keep.has(f)) { await unlink(join(dir, f)); if (dir === LARGE) removed++; }
    }
  }

  const manifest = items
    .map(({ id, w, h, taken, bytes }) => ({ id, w, h, taken, bytes }))
    .sort((a, b) => b.taken - a.taken); // newest first
  await writeFile(MANIFEST, JSON.stringify(manifest, null, 1) + '\n');
  console.log(`Added ${added}, removed ${removed}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(err.message); process.exit(1); });
}
