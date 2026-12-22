import { photoUrls } from './supa.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ───────── Dates (stored as YYYY-MM-DD, read as local dates) ─────────

export const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
export const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 86_400_000);
/** "12 – 16 August", "30 July – 2 August", "28 Dec 2025 – 2 Jan 2026"; just the day if there's no end. */
export function fmtRange(start, end, opts = { day: 'numeric', month: 'long' }) {
  if (!end || end <= start) return fmtDate(start, opts);
  if (start.slice(0, 4) !== end.slice(0, 4)) {
    const o = { day: 'numeric', month: 'short', year: 'numeric' };
    return `${fmtDate(start, o)} – ${fmtDate(end, o)}`;
  }
  if (start.slice(0, 7) === end.slice(0, 7)) return `${Number(start.slice(8))} – ${fmtDate(end, opts)}`;
  return `${fmtDate(start, { ...opts, year: undefined })} – ${fmtDate(end, opts)}`;
}
export const fmtDate = (s, opts = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  parseDate(s).toLocaleDateString('en-GB', opts);

// ───────── Icons ─────────

// The two of us, with our default colours (each can change theirs in Settings).
export const PEOPLE = [{ name: 'Tina', color: '#E5383B' }, { name: 'Luka', color: '#12B5CB' }];
export const COLORS = ['#E5383B', '#12B5CB', '#E0567A', '#4C7BD9', '#2F9E6F', '#E08A2E', '#1F1B1D'];

export const icon = {
  home: '<svg viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  timeline: '<svg viewBox="0 0 24 24"><circle cx="6" cy="6" r="2"/><circle cx="6" cy="18" r="2"/><path d="M6 8v8M11 6h9M11 18h9M11 12h6"/></svg>',
  map: '<svg viewBox="0 0 24 24"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/></svg>',
  watch: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="13" rx="2"/><path d="M8 21h8M10 9.5v5l4-2.5z"/></svg>',
  calendar: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M12 17.6s-2.6-1.5-2.6-3.3a1.4 1.4 0 0 1 2.6-.8 1.4 1.4 0 0 1 2.6.8c0 1.8-2.6 3.3-2.6 3.3z"/></svg>',
  more: '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  locate: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
};

// ───────── Toast ─────────

export function toast(msg, ms = 2200) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  $('#toast-root').appendChild(el);
  setTimeout(() => el.remove(), ms);
}

export function showError(err) {
  console.error(err);
  toast(err?.message ? `Oops: ${err.message}` : 'Something went wrong');
}

// ───────── Bottom sheet ─────────

/** Open a bottom sheet with the given HTML. Returns { el, close }. */
export function openSheet(html, { onClose } = {}) {
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  backdrop.innerHTML = `<div class="sheet" role="dialog"><div class="grab"></div>${html}</div>`;
  const el = backdrop.firstElementChild;
  const close = () => {
    backdrop.remove();
    if (!$('#sheet-root').children.length) document.documentElement.classList.remove('sheet-open');
    onClose?.();
  };
  backdrop.addEventListener('click', e => { if (e.target === backdrop && !el.dataset.busy) close(); });
  $$('[data-close]', el).forEach(b => b.addEventListener('click', close));
  enhanceDates(el);
  swipeToClose(el, backdrop, close);
  $('#sheet-root').appendChild(backdrop);
  document.documentElement.classList.add('sheet-open');
  return { el, close };
}

/** Swipe a sheet down (from its top, when it isn't scrolled) to close it, like a phone's own panels. */
function swipeToClose(el, backdrop, close) {
  let startY = null, dy = 0;
  el.addEventListener('touchstart', e => {
    if (el.dataset.busy || e.touches.length > 1 || el.scrollTop > 0) { startY = null; return; }
    startY = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (startY == null) return;
    dy = e.touches[0].clientY - startY;
    if (dy <= 0 || el.scrollTop > 0) { if (dy < 0) startY = null; el.style.transform = ''; return; }
    e.preventDefault();                     // we move the sheet instead of scrolling anything
    el.classList.remove('snap'); el.classList.add('dragging');
    el.style.transform = `translateY(${dy}px)`;
    backdrop.style.background = `rgba(20, 16, 18, ${Math.max(0, .38 * (1 - dy / el.offsetHeight))})`;
  }, { passive: false });
  el.addEventListener('touchend', () => {
    if (startY == null) return;
    startY = null;
    if (dy > Math.min(140, el.offsetHeight * .25)) { close(); return; }
    el.classList.add('snap'); el.style.transform = ''; backdrop.style.background = '';
  });
}

// ───────── Date fields ─────────
// Phones show their own date box: its format follows the phone's language (mm/dd/yyyy on a US-English
// phone) and you can't type in it. So every <input type="date"> in a sheet becomes: a text box that always
// reads dd.mm.yyyy and opens the number keyboard, plus a 📅 button for the calendar picker.
// The original date input stays (hidden under the button) and keeps its name, value, min/max and
// change events, so forms and the code around them work exactly as before.

const toDMY = iso => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? `${iso.slice(8)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');

/** "21.12.2026", "1.3.2024", "21122026", "1.3.24" → "2026-12-21"; '' if empty; null if not a real date. */
function fromDMY(text) {
  const s = text.trim();
  if (!s) return '';
  let parts = s.split(/[^0-9]+/).filter(Boolean);
  if (parts.length === 1 && parts[0].length === 8) parts = [parts[0].slice(0, 2), parts[0].slice(2, 4), parts[0].slice(4)];
  if (parts.length !== 3) return null;
  let [d, m, y] = parts.map(Number);
  if (parts[2].length <= 2) y += 2000;
  if (parts[2].length === 3 || y < 1900 || y > 2200) return null;
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function enhanceDates(root) {
  $$('input[type="date"]', root).forEach(native => {
    if (native.dataset.enhanced) return;
    native.dataset.enhanced = '1';
    const wrap = document.createElement('span');
    wrap.className = 'datefield';
    native.replaceWith(wrap);
    wrap.innerHTML = `<input type="text" class="date-text" inputmode="numeric" autocomplete="off" maxlength="10" placeholder="dd.mm.yyyy">
      <button type="button" class="date-pick" aria-label="Choose on the calendar">📅</button>`;
    wrap.appendChild(native);
    native.tabIndex = -1;
    const text = $('.date-text', wrap);
    if (native.required) { text.required = true; native.required = false; }
    text.value = toDMY(native.value);

    // Code that sets the date (e.g. "Until" cleared, or filled from a plan) updates the text box too.
    const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    Object.defineProperty(native, 'value', {
      get() { return proto.get.call(this); },
      set(v) { proto.set.call(this, v); text.value = toDMY(v); text.setCustomValidity(''); wrap.classList.remove('bad'); },
    });

    const check = (final) => {
      const iso = fromDMY(text.value);
      let msg = '';
      if (iso === null) msg = final || text.value.length >= 10 ? 'Write the date as dd.mm.yyyy, e.g. 21.12.2026' : '';
      else if (iso && native.min && iso < native.min) msg = `Pick ${toDMY(native.min)} or later`;
      else if (iso && native.max && iso > native.max) msg = `Pick ${toDMY(native.max)} or earlier`;
      text.setCustomValidity(msg);
      wrap.classList.toggle('bad', !!msg);
      if (iso !== null && !msg && iso !== proto.get.call(native)) {
        proto.set.call(native, iso);
        native.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return iso;
    };

    text.addEventListener('input', e => {
      // Add the dots while typing digits: 21 → 21. → 21.12 → 21.12.
      if (!e.inputType?.startsWith('delete') && /^(\d{2}|\d{1,2}\.\d{2})$/.test(text.value)) text.value += '.';
      if (text.value.length >= 10 || text.value === '') check(false);
    });
    text.addEventListener('blur', () => { const iso = check(true); if (iso) text.value = toDMY(iso); });
    native.addEventListener('change', () => { text.value = toDMY(proto.get.call(native)); text.setCustomValidity(''); wrap.classList.remove('bad'); });
    $('.date-pick', wrap).addEventListener('click', () => {
      try { native.showPicker(); } catch { native.focus(); native.click(); }
    });
  });
}

/** A friendly yes/no question, instead of the browser's confirm(). */
export function ask(title, text = '', okLabel = 'Yes', danger = false) {
  return new Promise(resolve => {
    let answered = false;
    const { el, close } = openSheet(`
      <h2>${esc(title)}</h2>
      ${text ? `<p class="muted">${esc(text)}</p>` : ''}
      <div class="actions">
        <button class="btn ghost" data-close>Cancel</button>
        <button class="btn ${danger ? 'rose' : ''}" data-ok>${esc(okLabel)}</button>
      </div>`, { onClose: () => { if (!answered) resolve(false); } });
    $('[data-ok]', el).addEventListener('click', () => { answered = true; close(); resolve(true); });
  });
}

/** Read every named input in a form into an object. */
export function formData(form) {
  const out = {};
  for (const [k, v] of new FormData(form).entries()) out[k] = typeof v === 'string' ? v.trim() : v;
  return out;
}

// ───────── Photos ─────────

/** Thumbnails of a memory's photos. Shows up to `max`, then a "+N" tile; all of them open in the lightbox. */
export async function renderPhotos(container, paths, max = 6) {
  if (!paths?.length) return;
  const urls = await photoUrls(paths);
  const shown = paths.length > max ? max - 1 : paths.length;
  container.className = `photos n${Math.min(paths.length, 3)}`;
  container.innerHTML = urls.slice(0, shown).map((u, i) => `<button data-i="${i}"><img loading="lazy" src="${esc(u)}" alt=""></button>`).join('')
    + (paths.length > shown ? `<button class="more" data-i="${shown}"><img loading="lazy" src="${esc(urls[shown])}" alt=""><span>+${paths.length - shown}</span></button>` : '');
  $$('button', container).forEach(b => b.addEventListener('click', () => lightbox(urls, Number(b.dataset.i))));
}

export function lightbox(urls, start = 0) {
  let i = start;
  const el = document.createElement('div');
  el.className = 'lightbox';
  const many = urls.length > 1;
  el.innerHTML = `
    <img alt="">
    <button class="icon-btn close" aria-label="Close">${icon.close}</button>
    ${many ? `<button class="icon-btn nav-l" aria-label="Previous">${icon.left}</button><button class="icon-btn nav-r" aria-label="Next">${icon.right}</button>
      <div class="lb-count"></div>` : ''}`;
  const img = $('img', el);
  const show = n => {
    i = (n + urls.length) % urls.length;
    img.src = urls[i];
    if (many) {
      $('.lb-count', el).textContent = `${i + 1} / ${urls.length}`;
      new Image().src = urls[(i + 1) % urls.length]; // get the next one ready
    }
  };
  const close = () => { el.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => {
    if (e.key === 'Escape') close();
    else if (many && e.key === 'ArrowLeft') show(i - 1);
    else if (many && e.key === 'ArrowRight') show(i + 1);
  };
  $('.close', el).onclick = close;
  if (many) {
    $('.nav-l', el).onclick = e => { e.stopPropagation(); show(i - 1); };
    $('.nav-r', el).onclick = e => { e.stopPropagation(); show(i + 1); };
    // Swipe left / right on a phone
    let x0 = null;
    el.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
    el.addEventListener('touchend', e => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 40) { show(dx < 0 ? i + 1 : i - 1); el.dataset.swiped = '1'; setTimeout(() => delete el.dataset.swiped, 400); }
    });
  }
  el.addEventListener('click', e => { if (!el.dataset.swiped && (e.target === el || e.target === img)) close(); });
  document.addEventListener('keydown', onKey);
  show(start);
  document.body.appendChild(el);
}

const isImage = f => f.type.startsWith('image/') || /\.(jpe?g|png|gif|webp|heic|heif|avif)$/i.test(f.name);

/**
 * A photo picker inside a form: pick many photos at once, or (on a computer) a whole folder.
 * `existing` are paths already saved.
 * Returns { keep(): paths still wanted, removed(): paths taken out, files(): new File objects }.
 */
export function photoPicker(container, existing = []) {
  let keep = [...existing];
  let files = [];
  const removed = [];
  const previews = new Map(); // File -> object URL
  const preview = f => { if (!previews.has(f)) previews.set(f, URL.createObjectURL(f)); return previews.get(f); };
  const SHOW_NEW = 40; // previews of new photos (the rest are just counted, to stay quick)
  const folderOk = 'webkitdirectory' in document.createElement('input') && !/iPhone|iPad|iPod/.test(navigator.userAgent);

  const add = list => {
    const seen = new Set(files.map(f => `${f.name}|${f.size}`));
    const fresh = [...list].filter(f => isImage(f) && !seen.has(`${f.name}|${f.size}`));
    // Oldest first, so a trip reads in order
    files = files.concat(fresh).sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name));
    draw();
    return fresh.length;
  };

  const draw = async () => {
    const urls = keep.length ? await photoUrls(keep) : [];
    const total = keep.length + files.length;
    container.className = 'photo-pick-wrap';
    container.innerHTML = `
      <div class="photo-pick-bar">
        <label class="btn soft sm">＋ Photos<input type="file" accept="image/*" multiple hidden data-files></label>
        ${folderOk ? `<label class="btn soft sm">📁 Whole folder<input type="file" webkitdirectory multiple hidden data-folder></label>` : ''}
        ${total ? `<span class="small muted">${total} photo${total === 1 ? '' : 's'}${files.length ? ` · ${files.length} new` : ''}</span>` : ''}
        ${files.length > 1 ? `<button type="button" class="link small" data-clear-new>Remove new</button>` : ''}
      </div>
      ${total ? `<div class="photo-pick">
        ${urls.map((u, i) => `<div class="ph"><img loading="lazy" src="${esc(u)}" alt=""><button type="button" data-k="${i}" aria-label="Remove">×</button></div>`).join('')}
        ${files.slice(0, SHOW_NEW).map((f, i) => `<div class="ph new"><img loading="lazy" src="${preview(f)}" alt=""><button type="button" data-f="${i}" aria-label="Remove">×</button></div>`).join('')}
        ${files.length > SHOW_NEW ? `<div class="ph more-new">+${files.length - SHOW_NEW}</div>` : ''}
      </div>` : ''}`;
    $$('[data-k]', container).forEach(b => b.onclick = () => { removed.push(...keep.splice(Number(b.dataset.k), 1)); draw(); });
    $$('[data-f]', container).forEach(b => b.onclick = () => { files.splice(Number(b.dataset.f), 1); draw(); });
    const clear = $('[data-clear-new]', container);
    if (clear) clear.onclick = () => { files = []; draw(); };
    $('[data-files]', container).onchange = e => add(e.target.files);
    const folder = $('[data-folder]', container);
    if (folder) folder.onchange = e => {
      const n = add(e.target.files);
      toast(n ? `Added ${n} photo${n === 1 ? '' : 's'} from the folder` : 'No new photos in that folder');
    };
  };

  // Drag photos (or a whole folder) from the computer onto the form
  const form = container.closest('form') || container;
  form.addEventListener('dragover', e => { e.preventDefault(); container.classList.add('drop'); });
  form.addEventListener('dragleave', e => { if (!form.contains(e.relatedTarget)) container.classList.remove('drop'); });
  form.addEventListener('drop', async e => {
    e.preventDefault(); container.classList.remove('drop');
    const got = await droppedFiles(e.dataTransfer);
    const n = add(got);
    if (n) toast(`Added ${n} photo${n === 1 ? '' : 's'}`);
  });

  draw();
  return { keep: () => keep, removed: () => removed, files: () => files };
}

/** Files from a drag and drop, including everything inside dropped folders. */
async function droppedFiles(dt) {
  const entries = [...(dt.items || [])].map(it => it.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return [...dt.files];
  const out = [];
  const walk = async entry => {
    if (entry.isFile) out.push(await new Promise(res => entry.file(res, () => res(null))));
    else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const batch = await new Promise(res => reader.readEntries(res, () => res([])));
        if (!batch.length) break;
        for (const e of batch) await walk(e);
      }
    }
  };
  for (const e of entries) await walk(e);
  return out.filter(Boolean);
}

export const initial = name => esc((name || '?').trim().charAt(0).toUpperCase());
