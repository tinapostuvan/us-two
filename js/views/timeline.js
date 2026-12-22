import { sb, q, uploadPhoto, removePhotos, nameOf, colorOf } from '../supa.js';
import { loadEngine, savedPos, placeFromResult } from './map.js';
import { $, $$, esc, openSheet, ask, formData, toast, showError, todayStr, fmtDate, fmtRange, renderPhotos, photoPicker, initial, ordinal } from '../ui.js';

let root;

async function render(el) {
  root = el;
  const [moments, places, settings] = await Promise.all([
    q(sb.from('moments').select('*').order('date', { ascending: false }).order('created_at', { ascending: false })),
    q(sb.from('places').select('id,name,kind')),
    q(sb.from('settings').select('together_since').eq('id', 1).maybeSingle()),
  ]);
  const placeName = Object.fromEntries(places.map(p => [p.id, p.name]));

  // Our day and every anniversary so far, mixed in with the memories (newest first).
  const since = settings?.together_since;
  const annivs = [];
  if (since) {
    const today = todayStr();
    for (let n = 0; ; n++) {
      const date = `${Number(since.slice(0, 4)) + n}${since.slice(4)}`;
      if (date > today) break;
      annivs.push({ anniv: n, date });
    }
  }
  const entries = [...moments, ...annivs].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  let year = null;
  const items = entries.map(m => {
    const y = m.date.slice(0, 4);
    const head = y !== year ? `<div class="tl-year">${y}</div>` : '';
    year = y;
    if (m.anniv !== undefined) return `${head}
      <div class="tl-item tl-anniv">
        <div class="date">${fmtDate(m.date, { day: 'numeric', month: 'long' })}</div>
        <h3>${m.anniv === 0 ? 'The day it all began ♥' : `Our ${ordinal(m.anniv)} anniversary 🥂`}</h3>
      </div>`;
    return `${head}
      <article class="tl-item card" data-id="${m.id}" style="--who:${colorOf(m.created_by)}">
        <div class="row">
          <div class="grow">
            <div class="date">${fmtRange(m.date, m.end_date)}</div>
            <h3>${esc(m.title)}</h3>
          </div>
          <span class="avatar" title="Added by ${esc(nameOf(m.created_by))}" style="background:${colorOf(m.created_by)}">${initial(nameOf(m.created_by))}</span>
        </div>
        ${m.place_id && placeName[m.place_id] ? `<a class="chip rose" href="#/map" style="text-decoration:none">📍 ${esc(placeName[m.place_id])}</a>` : ''}
        ${m.note ? `<p class="note">${esc(m.note)}</p>` : ''}
        <div data-photos></div>
      </article>`;
  }).join('');

  el.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div><h1>Our <em>story</em></h1><div class="sub">${moments.length} memor${moments.length === 1 ? 'y' : 'ies'} and counting</div></div>
      </div>
      ${moments.length ? '' : `
        <div class="empty"><span class="big">📖</span>Your story starts here.<br>Add the day you met, your first date, your first trip…</div>`}
      ${entries.length ? `<div class="tl">${items}</div>` : ''}
      <div class="heart-divider">♥ ♥ ♥</div>
    </div>
    <button class="fab" aria-label="Add a memory">+</button>`;

  $('.fab', el).onclick = () => editMoment(null, { onSaved: () => render(root) });
  $$('.tl-item[data-id]', el).forEach(card => {
    const m = moments.find(x => x.id === card.dataset.id);
    renderPhotos($('[data-photos]', card), m.photos, 6);
    card.addEventListener('click', e => {
      if (e.target.closest('[data-photos], a')) return;
      editMoment(m, { onSaved: () => render(root) });
    });
  });
}

/**
 * Add or edit a memory. Used by the timeline, and by the map when you mark a place as visited.
 * `preset` can hold { title, place_id, place, date, end_date, event_id } for a new memory
 * (`place`: a place not on the map yet; it's only saved together with the memory).
 */
export async function editMoment(m, { preset = {}, onSaved } = {}) {
  const [places, plans, links] = await Promise.all([
    q(sb.from('places').select('id,name,kind,status,visited_on,country_code,lat,lng,google_place_id').order('name')),
    q(sb.from('countdowns').select('id,title,emoji,date,end_date,yearly').eq('yearly', false).lte('date', todayStr()).order('date')),
    q(sb.from('moments').select('id,event_id').not('event_id', 'is', null)),
  ]);
  let eventId = m?.event_id ?? preset.event_id ?? null;
  const placeId = m?.place_id || preset.place_id || '';
  const { el, close } = openSheet(`
    <h2>${m ? 'Edit memory' : preset.title ? `${esc(preset.title)} ♥` : 'New memory'}</h2>
    <form class="form">
      <label class="field"><span>Title</span><input name="title" required maxlength="80" placeholder="Our first date" value="${esc(m?.title ?? preset.title ?? '')}"></label>
      <div class="form-row">
        <label class="field"><span>Date</span><input type="date" name="date" required value="${m?.date || preset.date || todayStr()}"></label>
        <label class="field"><span>Until (optional)</span><input type="date" name="end_date" value="${m?.end_date || preset.end_date || ''}"></label>
      </div>
      <div data-link></div>
      <div class="field"><span>Where? (optional)</span><div data-where></div></div>
      <label class="field"><span>A few words</span><textarea name="note" maxlength="2000" placeholder="What made it special?">${esc(m?.note)}</textarea></label>
      <div class="field"><span>Photos</span><div data-picker></div></div>
      <div class="actions">
        ${m ? '<button type="button" class="btn danger" data-del>Delete</button>' : '<button type="button" class="btn ghost" data-close>Cancel</button>'}
        <button class="btn rose" data-save>Save</button>
      </div>
    </form>`);
  const startIn = $('[name=date]', el), endIn = $('[name=end_date]', el);
  const syncMin = () => { endIn.min = startIn.value; if (endIn.value && endIn.value < startIn.value) endIn.value = ''; };
  startIn.addEventListener('change', syncMin); syncMin();

  // Linking to a plan from the calendar, so the calendar shows the trip once (as this memory), not twice.
  const linkBox = $('[data-link]', el);
  const takenBy = Object.fromEntries(links.map(x => [x.event_id, x.id]));
  const dismissed = new Set();
  const drawLink = () => {
    const linked = plans.find(p => p.id === eventId);
    if (linked) {
      linkBox.innerHTML = `<div class="link-note"><span>🔗 From our plan <b>${esc(linked.emoji || '')} ${esc(linked.title)}</b></span><button type="button" class="link" data-unlink>Unlink</button></div>`;
      $('[data-unlink]', linkBox).onclick = () => { dismissed.add(eventId); eventId = null; drawLink(); };
      return;
    }
    const from = startIn.value, to = endIn.value && endIn.value > from ? endIn.value : from;
    const hits = plans.filter(p => !dismissed.has(p.id) && (!takenBy[p.id] || takenBy[p.id] === m?.id)
      && p.date <= to && (p.end_date || p.date) >= from);
    linkBox.innerHTML = hits.map(p => `<div class="link-note ask">
        <span>Is this <b>${esc(p.emoji || '')} ${esc(p.title)}</b> from the calendar?</span>
        <span class="row" style="gap:6px"><button type="button" class="btn rose sm" data-yes="${p.id}">Yes, link them</button><button type="button" class="link" data-no="${p.id}">No</button></span>
      </div>`).join('');
    $$('[data-yes]', linkBox).forEach(b => b.onclick = () => {
      eventId = b.dataset.yes;
      const plan = plans.find(p => p.id === eventId);
      const form = $('form', el);
      if (!form.title.value.trim()) form.title.value = plan.title;           // fill what's still empty
      if (!endIn.value && plan.end_date && plan.end_date > startIn.value) endIn.value = plan.end_date;
      drawLink();
    });
    $$('[data-no]', linkBox).forEach(b => b.onclick = () => { dismissed.add(b.dataset.no); drawLink(); });
  };
  startIn.addEventListener('change', drawLink); endIn.addEventListener('change', drawLink);
  drawLink();
  const picker = photoPicker($('[data-picker]', el), m?.photos || []);
  const where = wherePicker($('[data-where]', el), places, places.find(p => p.id === placeId) || preset.place || null);

  $('form', el).onsubmit = async e => {
    e.preventDefault();
    const btn = $('[data-save]', el);
    btn.disabled = true;
    el.dataset.busy = '1';
    const files = picker.files();
    btn.textContent = 'Saving…';
    try {
      const { title, date, note, end_date } = formData(e.target);
      const end = end_date && end_date > date ? end_date : null; // only a later day makes it a trip
      const { uploaded, failed } = await uploadMany(files, (done, total) => {
        btn.textContent = `Uploading ${done} of ${total}…`;
      });
      if (failed && !(await ask(`${failed} photo${failed === 1 ? '' : 's'} didn't upload`,
        `The other ${uploaded.length} did. Save the memory with those?`, 'Save anyway'))) {
        await removePhotos(uploaded);
        throw new Error('Nothing was saved. Check the internet connection and try again.');
      }
      // A spot found by search goes on the map as a place we've been.
      let place = where.value();
      if (place && !place.id) {
        place = await q(sb.from('places').insert({ ...place, wishers: [], status: 'visited', visited_on: date }).select().single());
      }
      const row = { title, date, end_date: end, event_id: eventId, note: note || null, place_id: place?.id || null, photos: [...picker.keep(), ...uploaded] };
      if (m) await q(sb.from('moments').update(row).eq('id', m.id));
      else await q(sb.from('moments').insert(row));
      await removePhotos(picker.removed());
      // A memory at a place we wished for means we've been there now (and since when).
      if (place && (place.status === 'wish' || !place.visited_on || date < place.visited_on)) {
        await q(sb.from('places').update({ status: 'visited', visited_on: date }).eq('id', place.id));
      }
      delete el.dataset.busy;
      close();
      toast('Memory saved ♥');
      onSaved?.();
    } catch (err) {
      delete el.dataset.busy;
      showError(err);
      btn.disabled = false;
      btn.textContent = 'Save';
    }
  };

  const del = $('[data-del]', el);
  if (del) del.onclick = async () => {
    close();
    if (await ask('Delete this memory?', 'Its photos will be deleted too.', 'Delete', true)) {
      try {
        await q(sb.from('moments').delete().eq('id', m.id));
        await removePhotos(m.photos);
        onSaved?.();
      } catch (err) { showError(err); }
    }
  };
}

/**
 * The "Where?" field: pick one of our wishes, or search any place in the world.
 * value() is a saved place (with id), a new place row (no id yet) or null.
 */
function wherePicker(box, places, start) {
  let chosen = start;
  let engine = null, seq = 0, timer = null;
  const wishes = places.filter(p => p.status === 'wish');
  const icon = p => (p.kind === 'country' ? '🌍' : '📍');
  const getEngine = async () => {
    if (!engine) {
      engine = await loadEngine();
      await engine.prepare();
      const pos = savedPos();
      if (pos) engine.setNear(pos.lat, pos.lng); // results near you first
    }
    return engine;
  };

  const draw = () => {
    if (chosen) {
      box.innerHTML = `<div class="where-chosen">
        <span>${icon(chosen)} <b>${esc(chosen.name)}</b>${chosen.id ? '' : ' <span class="small muted">· new on the map</span>'}</span>
        <button type="button" class="link small" data-change>Change</button></div>`;
      $('[data-change]', box).onclick = () => { chosen = null; draw(); $('input', box).focus(); };
      return;
    }
    box.innerHTML = `
      <input class="input" type="search" placeholder="Search any place, or pick a wish" autocomplete="off" enterkeyhint="search">
      <div class="search-results" hidden></div>`;
    const input = $('input', box), list = $('.search-results', box);

    const show = (wishHits, found, note = '') => {
      list.hidden = false;
      list.innerHTML =
        (wishHits.length ? `<div class="where-head">★ Places we wanted to go</div>` : '') +
        wishHits.map(p => `<button type="button" data-w="${p.id}">${icon(p)} <b>${esc(p.name)}</b></button>`).join('') +
        (found.length ? `<div class="where-head">🔎 Anywhere</div>` : '') +
        found.map((r, i) => `<button type="button" data-r="${i}"><b>${esc(r.title)}</b>${r.sub ? `<br><span class="muted small">${esc(r.sub)}</span>` : ''}</button>`).join('') +
        (note ? `<button type="button" disabled class="muted">${note}</button>` : '');
      if (!list.innerHTML) list.hidden = true;
      $$('[data-w]', list).forEach(b => b.onclick = () => { chosen = places.find(p => p.id === b.dataset.w); draw(); });
      $$('[data-r]', list).forEach(b => b.onclick = async () => {
        b.disabled = true;
        try { chosen = await placeFromResult(await found[Number(b.dataset.r)].resolve(), places); draw(); }
        catch (err) { showError(err); b.disabled = false; }
      });
    };

    const run = async () => {
      const text = input.value.trim();
      const wishHits = wishes.filter(p => !text || p.name.toLowerCase().includes(text.toLowerCase()));
      if (text.length < 2) return show(wishHits, []);
      const mine = ++seq;
      show(wishHits, [], 'Searching…');
      try {
        const eng = await getEngine();
        const found = await eng.search(text);
        if (mine === seq) show(wishHits, found, found.length ? '' : 'No places found. Try another spelling?');
      } catch (err) {
        console.error(err);
        if (mine === seq) show(wishHits, [], 'Search failed. Check your connection.');
      }
    };

    input.addEventListener('focus', () => { if (!input.value) run(); });
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(run, 350);
    });
    // Enter searches instead of saving the memory
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); run(); } });
  };

  draw();
  return { value: () => chosen };
}

/** Uploads photos a few at a time (each one is tried twice), keeping their order. */
async function uploadMany(files, onProgress) {
  const paths = new Array(files.length);
  let next = 0, done = 0, failed = 0;
  onProgress?.(0, files.length);
  const worker = async () => {
    while (next < files.length) {
      const n = next++;
      try { paths[n] = await uploadPhoto(files[n]); }
      catch { try { paths[n] = await uploadPhoto(files[n]); } catch { failed++; } }
      onProgress?.(++done, files.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, files.length) }, worker));
  return { uploaded: paths.filter(Boolean), failed };
}

export default { render };
