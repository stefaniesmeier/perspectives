// Takes a snapshot of every photo's like count and writes it to site/likes.json.
// Runs hourly in GitHub Actions (see .github/workflows/sync.yml), right after the photo sync.
// No dependencies: needs Node 20 or newer.
//
// Why: the free counter service (abacus.jasoncameron.dev) allows only 30 requests
// per visitor every 10 seconds and has no way to read many counters at once. A page
// with many photos asking for every count went over that limit, got blocked, and
// showed no hearts. With this snapshot the page shows every count at once from its
// own files and only asks the service about the few photos a visitor is looking at.
//
// Prints "changed=true|false" to $GITHUB_OUTPUT: true when the counts differ from
// the ones the live site already has, so the workflow knows whether to publish.

import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const API = 'https://abacus.jasoncameron.dev';
const NS = 'steffi-ee-perspectives';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(ROOT, 'site');
const OUT = join(SITE, 'likes.json');
const GAP_MS = Number(process.env.GAP_MS) || 400; // 2.5 requests a second, under the service's 30 per 10 seconds
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function read(key) {
  for (let attempt = 0; attempt < 5; attempt++) {
    await sleep(GAP_MS);
    let res;
    try {
      res = await fetch(`${API}/get/${NS}/${key}`, { signal: AbortSignal.timeout(15000) });
    } catch { await sleep(2000); continue; }
    if (res.status === 404) return 0;
    if (res.status === 429) {
      const after = Number(res.headers.get('retry-after')); // milliseconds, per the service's docs
      await sleep(after > 0 ? (after < 100 ? after * 1000 : after) : 10000);
      continue;
    }
    if (!res.ok) { await sleep(2000); continue; }
    return Number((await res.json()).value) || 0;
  }
  throw new Error(`Could not read ${key}`);
}

async function liveCounts() {
  try {
    const cname = (await readFile(join(SITE, 'CNAME'), 'utf8')).trim();
    const res = await fetch(`https://${cname}/likes.json`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    return res.ok ? (await res.json()).counts || {} : {};
  } catch { return {}; }
}

async function main() {
  const photos = JSON.parse(await readFile(join(SITE, 'photos.json'), 'utf8'));
  const live = await liveCounts();
  const counts = {};
  let failed = 0;
  for (const { id } of photos) {
    try {
      const n = Math.max(0, (await read(id)) - (await read(`u-${id}`)));
      if (n > 0) counts[id] = n;
    } catch {
      failed++;
      if (live[id]) counts[id] = live[id]; // keep the last known count
    }
  }
  if (failed && failed === photos.length) console.warn('The like counter service did not answer; keeping the counts the site already has.');
  await writeFile(OUT, JSON.stringify({ at: Date.now(), counts }) + '\n');

  const same = JSON.stringify(Object.entries(live).sort()) === JSON.stringify(Object.entries(counts).sort());
  console.log(`Likes on ${Object.keys(counts).length} of ${photos.length} photos${failed ? `, ${failed} unreadable` : ''}; ${same ? 'same as' : 'different from'} the live site.`);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `changed=${!same}\n`);
}

main().catch(err => {
  console.error(err.message);
  // Never block the photo sync: publish without a fresh snapshot.
  if (process.env.GITHUB_OUTPUT) appendFile(process.env.GITHUB_OUTPUT, 'changed=false\n');
});
