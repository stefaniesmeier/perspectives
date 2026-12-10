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

  let photos = [];
  let current = -1;

  function render() {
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
      label.append(el('b', null, `No. ${total - i}`), el('span', null, fmtDate(p.taken)));
      fig.append(btn, label);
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
