{
  const gallery = document.getElementById('gallery');
  const empty = document.getElementById('empty');
  const lb = document.getElementById('lightbox');
  const lbImg = document.getElementById('lb-img');
  const lbInfo = document.getElementById('lb-info');
  document.getElementById('year').textContent = new Date().getFullYear();

  // window.PHOTO_URL lets a preview point at other image hosts; the live site uses its own files.
  // Sizes: 's' (480x600) and 'm' (800x1000) grid thumbnails, cropped to the grid's 4:5 frame,
  // and 'l' (up to 2000 px) for full screen.
  const url = window.PHOTO_URL || ((p, size) => `img/${p.id}-${size}.webp`);
  // How wide a grid tile is drawn, so the browser can pick the thumbnail that is just big enough.
  const TILE_SIZES = '(max-width: 480px) 50vw, (max-width: 1320px) 33vw, 440px';
  const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const fmtDate = ms => (ms ? dateFmt.format(new Date(ms)) : '');
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };


  // Likes: a heart per photo. Totals are kept by a free public counter service
  // (abacus.jasoncameron.dev, no account needed). It can only count up, so each
  // photo has two counters: likes (key = photo id) and unlikes (key = "u-" + id);
  // the total shown is likes minus unlikes. Each visitor's own hearts are
  // remembered in their browser, so tapping again takes their like back.
  //
  // The service lets each visitor make only 30 requests every 10 seconds, and
  // blocks them for a while after that. So the page never asks it for every photo:
  // all counts arrive at once from likes.json, a snapshot the hourly sync writes,
  // and the service is only asked, a few requests a second, about the photos on
  // screen and about each tap.
  const LIKE_API = 'https://abacus.jasoncameron.dev';
  const LIKE_NS = 'steffi-ee-perspectives';
  const STORE = 'perspectives-liked';
  const COUNT_STORE = 'perspectives-counts'; // id -> [count, time seen], newer than the snapshot until it catches up
  const store = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; } };
  const keep = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
  const liked = new Set(store(STORE, []));
  const seenCounts = store(COUNT_STORE, {});
  const saveLiked = () => keep(STORE, [...liked]);
  const counts = new Map();
  const hearts = new Map();
  const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.1C1.5 8.3 3.4 4.8 6.9 4.5c2.1-.2 3.9.9 5.1 2.7 1.2-1.8 3-2.9 5.1-2.7 3.5.3 5.4 3.8 4.2 6.9-1.8 4.5-9.3 9.1-9.3 9.1z"/></svg>';

  function paintHeart(btn, id) {
    const mine = liked.has(id);
    const n = counts.get(id);
    // Red whenever anyone has liked the photo; the number says how many.
    btn.classList.toggle('on', mine || n > 0);
    btn.setAttribute('aria-pressed', mine);
    btn.setAttribute('aria-label', mine ? 'Remove your like' : 'Like this photograph');
    btn.querySelector('.count').textContent = n > 0 ? n : '';
  }
  const paintAll = id => (hearts.get(id) || []).forEach(b => paintHeart(b, id));

  // A count this visitor saw live (or changed by tapping) is remembered, so a
  // reload shows it until the hourly snapshot is newer.
  const touched = new Map(); // id -> time of this visitor's last tap
  function setCount(id, n, live) {
    counts.set(id, n);
    if (live) { seenCounts[id] = [n, Date.now()]; keep(COUNT_STORE, seenCounts); }
    paintAll(id);
  }

  function heartButton(id) {
    const btn = el('button', 'heart');
    btn.type = 'button';
    btn.innerHTML = HEART;
    btn.append(el('span', 'count'));
    btn.addEventListener('click', e => { e.stopPropagation(); toggleLike(id, btn); });
    if (!hearts.has(id)) hearts.set(id, new Set());
    hearts.get(id).add(btn);
    paintHeart(btn, id);
    return btn;
  }

  // All requests to the service go through one line, at most 20 every 10 seconds,
  // so a visitor never reaches its limit. Taps go to the front of the line.
  const WINDOW = 10000, PER_WINDOW = 20;
  const sent = [];
  const line = [];
  let pausedUntil = 0, pumping = false;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  function enqueue(job, urgent) { urgent ? line.unshift(job) : line.push(job); pump(); }
  async function pump() {
    if (pumping) return;
    pumping = true;
    while (line.length) {
      const now = Date.now();
      while (sent.length && now - sent[0] > WINDOW) sent.shift();
      const delay = Math.max(pausedUntil - now, sent.length >= PER_WINDOW ? WINDOW - (now - sent[0]) + 50 : 0);
      if (delay > 0) { await wait(delay); continue; }
      const job = line.shift();
      try { await job(); } catch {}
    }
    pumping = false;
  }
  // One request; on "too many requests" waits as the service asks and tries again.
  async function call(path, tries = 3) {
    for (;;) {
      while (Date.now() < pausedUntil) await wait(pausedUntil - Date.now());
      sent.push(Date.now());
      const r = await fetch(`${LIKE_API}/${path}`, window.AbortSignal && AbortSignal.timeout ? { signal: AbortSignal.timeout(10000) } : {});
      if (r.status === 429 && --tries > 0) {
        const after = Number(r.headers.get('Retry-After'));
        pausedUntil = Date.now() + (after > 0 ? (after < 100 ? after * 1000 : after) : WINDOW);
        continue;
      }
      return r;
    }
  }
  const readCounter = async key => {
    const r = await call(`get/${LIKE_NS}/${key}`);
    if (r.status === 404) return 0;
    if (!r.ok) throw new Error(r.status);
    return Number((await r.json()).value) || 0;
  };

  const onScreen = new Set();
  const asked = new Set();
  function refreshCount(id) {
    if (asked.has(id)) return;
    asked.add(id);
    enqueue(async () => {
      // Skip photos scrolled past while waiting in line; they can ask again later.
      if (!onScreen.has(id) && lbHeart?.id !== id) { asked.delete(id); return; }
      const started = Date.now();
      try {
        const up = await readCounter(id);
        const down = await readCounter(`u-${id}`);
        // A tap during the request makes the answer out of date; keep the tap.
        if ((touched.get(id) || 0) < started) setCount(id, Math.max(0, up - down), true);
      } catch { asked.delete(id); }
    });
  }

  function toggleLike(id, btn) {
    btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop');
    const n = counts.get(id) || 0;
    const undo = liked.has(id);
    if (undo) liked.delete(id); else liked.add(id);
    touched.set(id, Date.now());
    saveLiked();
    setCount(id, Math.max(0, n + (undo ? -1 : 1)), true);
    enqueue(() => call(`hit/${LIKE_NS}/${undo ? 'u-' : ''}${id}`, 5), true);
  }

  // The hourly snapshot: every count at once, from the site's own files.
  function applySnapshot(snap) {
    const at = Number(snap && snap.at) || 0;
    const all = (snap && snap.counts) || {};
    photos.forEach(({ id }) => {
      if (counts.has(id) && touched.has(id)) return;
      const mine = seenCounts[id];
      const n = mine && mine[1] > at ? mine[0] : Number(all[id]) || 0;
      if (snap || mine) setCount(id, n, false);
    });
    // Forget remembered counts the snapshot has caught up with.
    Object.keys(seenCounts).forEach(id => { if (seenCounts[id][1] <= at) delete seenCounts[id]; });
    keep(COUNT_STORE, seenCounts);
  }
  const snapshot = fetch('likes.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null);

  const seen = 'IntersectionObserver' in window
    ? new IntersectionObserver(entries => entries.forEach(en => {
        const id = en.target.dataset.id;
        if (en.isIntersecting) { onScreen.add(id); refreshCount(id); } else onScreen.delete(id);
      }))
    : null;

  let photos = [];
  let current = -1;
  let lbHeart = null;

  function render() {
    hearts.clear();
    const total = photos.length;
    const works = photos.map((p, i) => {
      const fig = el('figure', 'work');
      const btn = el('button', 'tile');
      btn.type = 'button';
      btn.setAttribute('aria-label', `Open photograph ${total - i} full screen`);
      const img = el('img');
      img.alt = '';
      img.loading = i < 6 ? 'eager' : 'lazy';
      if (i < 3) img.fetchPriority = 'high';
      img.decoding = 'async';
      if (!window.PHOTO_URL) { img.sizes = TILE_SIZES; img.srcset = `${url(p, 's')} 480w, ${url(p, 'm')} 800w`; }
      img.src = url(p, 'm');
      const show = () => img.classList.add('in');
      if (img.complete) show(); else img.addEventListener('load', show, { once: true });
      btn.append(img);
      btn.addEventListener('click', () => open(i));
      // Wall label: newest photo carries the highest number.
      const label = el('figcaption', 'label');
      label.append(el('b', 'no', `No. ${total - i}`), el('span', 'date', fmtDate(p.taken)), heartButton(p.id));
      fig.append(btn, label);
      fig.dataset.id = p.id;
      if (seen) seen.observe(fig);
      return fig;
    });
    gallery.replaceChildren(...works);
    gallery.removeAttribute('aria-busy');
    empty.hidden = total > 0;
  }

  function show(i) {
    current = (i + photos.length) % photos.length;
    const p = photos[current];
    lbImg.src = url(p, 'l');
    const parts = [fmtDate(p.taken)].filter(Boolean);
    lbInfo.replaceChildren(el('b', null, `No. ${photos.length - current}`));
    parts.forEach(t => { lbInfo.append(' · '); lbInfo.append(el('span', null, t)); });
    if (lbHeart) hearts.get(lbHeart.id)?.delete(lbHeart.btn);
    lbHeart = { id: p.id, btn: heartButton(p.id) };
    lbInfo.append(lbHeart.btn);
    refreshCount(p.id);
    // Warm the neighbours so arrows feel instant.
    [current + 1, current - 1].forEach(j => { const n = photos[(j + photos.length) % photos.length]; new Image().src = url(n, 'l'); });
  }
  let opener = null;
  function open(i) {
    opener = document.activeElement;
    lb.hidden = false;
    document.body.style.overflow = 'hidden';
    show(i);
    document.getElementById('lb-close').focus();
  }
  function close() {
    lb.hidden = true;
    document.body.style.overflow = '';
    lbImg.removeAttribute('src');
    if (opener) opener.focus();
  }

  document.getElementById('lb-close').addEventListener('click', close);
  document.getElementById('lb-prev').addEventListener('click', () => show(current - 1));
  document.getElementById('lb-next').addEventListener('click', () => show(current + 1));
  lb.addEventListener('click', e => { if (e.target === lb || e.target.classList.contains('lb-stage')) close(); });
  document.addEventListener('keydown', e => {
    if (lb.hidden) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') show(current - 1);
    else if (e.key === 'ArrowRight') show(current + 1);
  });
  let x0 = null;
  lb.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener('touchend', e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 50) show(current + (dx < 0 ? 1 : -1));
    x0 = null;
  });

  const load = window.PHOTOS
    ? Promise.resolve(window.PHOTOS)
    // The page starts this download early (the preload link in index.html); this picks it up.
    : fetch(document.getElementById('photo-list').href).then(r => (r.ok ? r.json() : []));
  load
    .then(list => { photos = Array.isArray(list) ? list.filter(p => p && p.id && p.w > 0 && p.h > 0) : []; render(); })
    .catch(() => { photos = []; render(); })
    .then(() => snapshot)
    .then(applySnapshot);
}
