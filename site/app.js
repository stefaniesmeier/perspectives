{
  const gallery = document.getElementById('gallery');
  const empty = document.getElementById('empty');
  const lb = document.getElementById('lightbox');
  const lbImg = document.getElementById('lb-img');
  const lbInfo = document.getElementById('lb-info');
  document.getElementById('year').textContent = new Date().getFullYear();

  // window.PHOTO_URL lets a preview point at other image hosts; the live site uses its own files.
  const url = window.PHOTO_URL || ((p, size) => size === 'sm' ? `photos/sm/${p.id}.jpg` : `photos/${p.id}.jpg`);
  const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const fmtDate = ms => (ms ? dateFmt.format(new Date(ms)) : '');
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };


  // Likes: a heart per photo. Totals are kept by a free public counter service
  // (abacus.jasoncameron.dev, no account needed). It can only count up, so each
  // photo has two counters: likes (key = photo id) and unlikes (key = "u-" + id);
  // the total shown is likes minus unlikes. Each visitor's own hearts are
  // remembered in their browser, so tapping again takes their like back.
  const LIKE_API = 'https://abacus.jasoncameron.dev';
  const LIKE_NS = 'steffi-ee-perspectives';
  const STORE = 'perspectives-liked';
  let liked;
  try { liked = new Set(JSON.parse(localStorage.getItem(STORE) || '[]')); } catch { liked = new Set(); }
  const saveLiked = () => { try { localStorage.setItem(STORE, JSON.stringify([...liked])); } catch {} };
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

  const readCounter = async key => {
    const r = await fetch(`${LIKE_API}/get/${LIKE_NS}/${key}`);
    if (r.status === 404) return 0;
    if (!r.ok) throw new Error(r.status);
    return Number((await r.json()).value) || 0;
  };
  const hitCounter = key => fetch(`${LIKE_API}/hit/${LIKE_NS}/${key}`).catch(() => {});

  async function loadCount(id) {
    if (counts.has(id)) return;
    counts.set(id, undefined);
    try {
      const [up, down] = await Promise.all([readCounter(id), readCounter(`u-${id}`)]);
      counts.set(id, Math.max(0, up - down));
    } catch { counts.delete(id); }
    paintAll(id);
  }

  function toggleLike(id, btn) {
    btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop');
    const n = counts.get(id);
    if (liked.has(id)) {
      liked.delete(id);
      if (typeof n === 'number') counts.set(id, Math.max(0, n - 1));
      hitCounter(`u-${id}`);
    } else {
      liked.add(id);
      if (typeof n === 'number') counts.set(id, n + 1);
      hitCounter(id);
    }
    saveLiked();
    paintAll(id);
  }

  const seen = 'IntersectionObserver' in window
    ? new IntersectionObserver(entries => entries.forEach(en => {
        if (en.isIntersecting) { seen.unobserve(en.target); loadCount(en.target.dataset.id); }
      }), { rootMargin: '300px' })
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
      img.decoding = 'async';
      img.src = url(p, 'sm');
      const show = () => img.classList.add('in');
      if (img.complete) show(); else img.addEventListener('load', show, { once: true });
      btn.append(img);
      btn.addEventListener('click', () => open(i));
      // Wall label: newest photo carries the highest number.
      const label = el('figcaption', 'label');
      const meta = el('span', 'meta');
      meta.append(el('span', null, fmtDate(p.taken)), heartButton(p.id));
      label.append(el('b', null, `No. ${total - i}`), meta);
      fig.append(btn, label);
      fig.dataset.id = p.id;
      if (seen) seen.observe(fig); else loadCount(p.id);
      return fig;
    });
    gallery.replaceChildren(...works);
    gallery.removeAttribute('aria-busy');
    empty.hidden = total > 0;
  }

  function show(i) {
    current = (i + photos.length) % photos.length;
    const p = photos[current];
    lbImg.src = url(p, 'lg');
    const parts = [fmtDate(p.taken)].filter(Boolean);
    lbInfo.replaceChildren(el('b', null, `No. ${photos.length - current}`));
    parts.forEach(t => { lbInfo.append(' · '); lbInfo.append(el('span', null, t)); });
    if (lbHeart) hearts.get(lbHeart.id)?.delete(lbHeart.btn);
    lbHeart = { id: p.id, btn: heartButton(p.id) };
    lbInfo.append(lbHeart.btn);
    loadCount(p.id);
    // Warm the neighbours so arrows feel instant.
    [current + 1, current - 1].forEach(j => { const n = photos[(j + photos.length) % photos.length]; new Image().src = url(n, 'lg'); });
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
    : fetch('photos.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : []));
  load
    .then(list => { photos = Array.isArray(list) ? list.filter(p => p && p.id && p.w > 0 && p.h > 0) : []; render(); })
    .catch(() => { photos = []; render(); });
}
