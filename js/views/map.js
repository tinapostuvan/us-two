import { feature } from 'https://cdn.jsdelivr.net/npm/topojson-client@3/+esm';
import { sb, state, q, nameOf, colorOf } from '../supa.js';
import { $, $$, esc, openSheet, ask, toast, showError, todayStr, fmtDate, fmtRange, renderPhotos } from '../ui.js';
import { GOOGLE_MAPS_KEY } from '../config.js';
import { editMoment } from './timeline.js';

const ROSE = '#E0567A';
const BEEN = '#8B5CF6'; // places we've been: bright violet, far from Tina's red and Luka's aqua
let engine = null, places = [], filter = 'all', countriesGeo = null, alive = false;
let myPos = null; // { lat, lng } once you've shared your location
const LAST_POS = 'us-two-last-pos'; // saved on this device only, so the map opens near you
const START_ZOOM = 8; // about half of Slovenia on a phone

export function savedPos() {
  try { return JSON.parse(localStorage.getItem(LAST_POS)); } catch { return null; }
}

// Google Maps when a key is set in config.js, otherwise the simple fallback map.
export const loadEngine = () => GOOGLE_MAPS_KEY ? import('../maps/google.js') : import('../maps/leaflet.js');

async function loadCountries() {
  if (!countriesGeo) {
    const topo = await fetch('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json').then(r => r.json());
    countriesGeo = feature(topo, topo.objects.countries);
    countriesGeo.features = countriesGeo.features.filter(f => f.id !== '010'); // no Antarctica
  }
  return countriesGeo;
}

async function render(el) {
  alive = true;
  el.innerHTML = `
    <div class="map-page">
      <div id="map"></div>
      <div class="map-top">
        <form class="map-search">
          <input class="input" type="search" placeholder="Search a city, beach, restaurant…" enterkeyhint="search" autocomplete="off">
          <button type="button" class="locate-btn" aria-label="Show where I am" title="Show where I am">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>
          </button>
        </form>
        <div class="search-results" hidden></div>
      </div>
      <div class="map-legend">
        <div class="row"><span class="dot" style="background:${colorOf(state.user.id)}"></span>${esc(state.me.name)} wants to go</div>
        ${state.partner ? `<div class="row"><span class="dot" style="background:${colorOf(state.partner.id)}"></span>${esc(state.partner.name)} wants to go</div>` : ''}
        <div class="row"><span class="dot" style="background:${BEEN};box-shadow:0 0 0 2px #fff,0 0 0 3px ${BEEN}"></span>We've been ♥</div>
      </div>
      <div class="map-filter"><div class="seg" style="background:rgba(255,255,255,.94);box-shadow:var(--shadow)">
        ${[['all', 'All'], ['wish', 'Wishes'], ['visited', 'Been']].map(([k, l]) => `<button data-f="${k}" class="${filter === k ? 'on' : ''}">${l}</button>`).join('')}
      </div></div>
    </div>`;

  $$('[data-f]', el).forEach(b => b.onclick = () => {
    filter = b.dataset.f;
    $$('[data-f]', el).forEach(x => x.classList.toggle('on', x === b));
    draw();
  });

  engine = await loadEngine();
  const near = myPos || savedPos();
  await engine.init($('#map', el), {
    start: near ? { ...near, zoom: START_ZOOM } : null,
    countryStyle,
    onCountry: (code, name) => openCountry(code, name),
    onPoi: poi => openFound(poi),
  });
  setupSearch(el);
  setupLocate(el);

  const [geo] = await Promise.all([loadCountries(), loadPlaces()]);
  if (!alive) return; // left the page while loading
  engine.setCountries(geo);
  draw();
}

async function loadPlaces() {
  places = await q(sb.from('places').select('*').order('created_at'));
}

const visible = p => filter === 'all' || p.status === filter;

function wishColor(p) {
  if (p.status === 'visited') return BEEN;
  if (p.wishers.length === 1) return colorOf(p.wishers[0]);
  return ROSE;
}

function countryStyle(code) {
  const p = places.find(x => x.kind === 'country' && x.country_code === code);
  if (!p || !visible(p)) return { color: '#C9C1BE', weight: 0.6, strokeOpacity: 1, fill: '#000', fillOpacity: 0 };
  if (p.status === 'visited') return { color: BEEN, weight: 1.2, strokeOpacity: 1, fill: BEEN, fillOpacity: 0.45 };
  return { color: wishColor(p), weight: 1.2, strokeOpacity: 1, dashed: true, fill: wishColor(p), fillOpacity: 0.22 };
}

function pinHtml(p) {
  let bg = wishColor(p);
  if (p.status === 'wish' && p.wishers.length > 1) {
    bg = `linear-gradient(135deg, ${colorOf(p.wishers[0])} 50%, ${colorOf(p.wishers[1])} 50%)`;
  }
  return `<div class="pin" style="background:${bg}"><span>${p.status === 'visited' ? '♥' : '★'}</span></div>`;
}

function draw() {
  if (!alive || !engine) return;
  engine.restyle();
  engine.setMarkers(places.filter(p => p.kind === 'place' && p.lat != null && visible(p)).map(p => ({
    lat: p.lat, lng: p.lng, html: pinHtml(p), onClick: () => openPlace(p),
  })));
}

async function refresh() {
  await loadPlaces();
  draw();
}

function destroy() {
  alive = false;
  engine?.destroy();
  engine = null;
}

// ───────── Your location ─────────

function useMyPos() {
  if (!myPos || !engine) return;
  // Rounded to about 100 m: plenty for opening the map in the right area.
  localStorage.setItem(LAST_POS, JSON.stringify({ lat: +myPos.lat.toFixed(3), lng: +myPos.lng.toFixed(3) }));
  engine.setNear?.(myPos.lat, myPos.lng);
  engine.showMe?.(myPos.lat, myPos.lng);
}

function getPosition() {
  return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
    p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
    reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }));
}

function setupLocate(el) {
  const btn = $('.locate-btn', el);
  if (!('geolocation' in navigator)) { btn.hidden = true; return; }

  btn.onclick = async () => {
    btn.classList.add('busy');
    try {
      myPos = await getPosition();
      if (!alive) return;
      useMyPos();
      engine.flyTo(myPos.lat, myPos.lng, 14);
    } catch (err) {
      toast(err.code === 1
        ? 'Location is blocked. Allow it for this site in your browser settings.'
        : "Couldn't find your location. Try again in a moment.", 3500);
    } finally { btn.classList.remove('busy'); }
  };

  // Already allowed before? Then quietly use it for search, without asking again.
  if (myPos) return useMyPos();
  navigator.permissions?.query({ name: 'geolocation' }).then(s => {
    if (s.state !== 'granted') return;
    const hadStart = !!savedPos();
    getPosition().then(pos => {
      myPos = pos;
      if (!alive) return;
      useMyPos();
      if (!hadStart) engine.flyTo(pos.lat, pos.lng, START_ZOOM); // first time only: go to you
    }).catch(() => {});
  }).catch(() => {});
}

// ───────── Search ─────────

function setupSearch(el) {
  const form = $('.map-search', el), input = $('input', form), box = $('.search-results', el);
  let timer = null, seq = 0;

  const run = async () => {
    const text = input.value.trim();
    if (!text) { box.hidden = true; return; }
    const mine = ++seq;
    box.hidden = false;
    if (!engine.liveSearch) box.innerHTML = '<button disabled class="muted">Searching…</button>';
    try {
      const results = await engine.search(text);
      if (mine !== seq) return; // a newer search is on its way
      box.innerHTML = results.length
        ? results.map((r, i) => `<button type="button" data-i="${i}"><b>${esc(r.title)}</b>${r.sub ? `<br><span class="muted small">${esc(r.sub)}</span>` : ''}</button>`).join('')
        : '<button disabled class="muted">No results. Try another spelling?</button>';
      $$('[data-i]', box).forEach(b => b.onclick = async () => {
        box.hidden = true; input.value = ''; input.blur();
        try { pickResult(await results[Number(b.dataset.i)].resolve()); } catch (err) { showError(err); }
      });
    } catch (err) {
      console.error(err);
      box.innerHTML = '<button disabled class="muted">Search failed. Check your connection.</button>';
    }
  };

  form.onsubmit = e => { e.preventDefault(); clearTimeout(timer); run(); };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    if (!input.value) { box.hidden = true; return; }
    if (engine.liveSearch) timer = setTimeout(run, 250);
  });
}

function pickResult(r) {
  if (r.isCountry) {
    const f = countriesGeo?.features.find(f => f.properties.name.toLowerCase() === (r.name || '').toLowerCase());
    if (f) { engine.flyTo(r.lat, r.lng, 4); return openCountry(String(f.id), f.properties.name); }
  }
  engine.flyTo(r.lat, r.lng, 14);
  openFound(r);
}

/** A place found by search or by tapping the map: open it, or the saved copy if we have one. */
function openFound(r) {
  const existing = places.find(p => p.kind === 'place' && (
    (r.google_place_id && p.google_place_id === r.google_place_id) ||
    (Math.abs(p.lat - r.lat) < 1e-4 && Math.abs(p.lng - r.lng) < 1e-4)));
  if (existing) return openPlace(existing);
  openPlace({ kind: 'place', name: r.name, lat: r.lat, lng: r.lng, google_place_id: r.google_place_id || null, wishers: [], status: 'new', subtitle: r.subtitle });
}

/**
 * Turn a search result into a place row for the map (a country, or a spot).
 * Returns the saved place if we already have it, otherwise a new row (not saved yet, no id).
 */
export async function placeFromResult(r, saved) {
  if (r.isCountry) {
    const geo = await loadCountries();
    const f = geo.features.find(f => f.properties.name.toLowerCase() === (r.name || '').toLowerCase());
    if (f) {
      const code = String(f.id);
      return saved.find(p => p.kind === 'country' && p.country_code === code)
        || { kind: 'country', name: f.properties.name, country_code: code, lat: null, lng: null, google_place_id: null };
    }
  }
  return saved.find(p => p.kind === 'place' && (
    (r.google_place_id && p.google_place_id === r.google_place_id) ||
    (Math.abs(p.lat - r.lat) < 1e-4 && Math.abs(p.lng - r.lng) < 1e-4)))
    || { kind: 'place', name: r.name, country_code: null, lat: r.lat, lng: r.lng, google_place_id: r.google_place_id || null };
}

// ───────── Place / country sheet ─────────

function openCountry(code, name) {
  const p = places.find(x => x.kind === 'country' && x.country_code === code);
  openPlace(p || { kind: 'country', name, country_code: code, wishers: [], status: 'new' });
}

function googleLink(p) {
  if (p.kind === 'country') return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}`;
  const base = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}`;
  return p.google_place_id ? `${base}&query_place_id=${encodeURIComponent(p.google_place_id)}` : `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
}

async function openPlace(p) {
  const isNew = p.status === 'new';
  const me = state.user.id;
  const iWish = p.wishers.includes(me);
  const moments = isNew ? [] : await q(sb.from('moments').select('*').eq('place_id', p.id).order('date'));

  const who = p.wishers.length
    ? p.wishers.map(id => `<span class="chip"><span class="dot" style="background:${colorOf(id)}"></span>${esc(nameOf(id))}</span>`).join(' ')
    : '';

  const { el, close } = openSheet(`
    <div class="row">
      <div class="muted small grow">${p.kind === 'country' ? '🌍 Country' : '📍 Place'}</div>
      <a class="small" href="${esc(googleLink(p))}" target="_blank" rel="noopener" style="font-weight:600;text-decoration:none">Open in Google Maps ↗</a>
    </div>
    <h2 style="margin-bottom:6px">${esc(p.name)}</h2>
    ${p.subtitle ? `<p class="muted small" style="margin:0 0 10px">${esc(p.subtitle)}</p>` : ''}
    <div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:6px">
      ${p.status === 'visited' ? `<span class="chip ok">♥ We've been here${p.visited_on ? ` · ${fmtDate(p.visited_on)}` : ''}</span>` : ''}
      ${p.status === 'wish' && who ? `<span class="muted small">Wished by</span> ${who}` : ''}
    </div>
    ${moments.length ? `<div class="list" style="margin-top:12px">${moments.map(m => `
      <div class="card" data-m="${m.id}">
        <div class="muted small">${fmtRange(m.date, m.end_date, { day: 'numeric', month: 'short', year: 'numeric' })}</div><div style="font-weight:600">${esc(m.title)}</div>
        <div data-photos></div>
      </div>`).join('')}</div>` : ''}
    <div class="form" style="margin-top:18px">
      ${p.status !== 'visited' ? `
        <button class="btn ${iWish ? 'ghost' : 'soft'} block" data-wish>${iWish ? 'Remove my wish' : '★ I want to go here'}</button>
        <button class="btn rose block" data-went>We went! Add photos 🎉</button>`
      : `<button class="btn rose block" data-went>+ Add a memory from here</button>`}
      ${!isNew ? '<button class="btn danger block" data-del>Remove from map</button>' : ''}
    </div>`);

  $$('[data-m]', el).forEach(card => renderPhotos($('[data-photos]', card), moments.find(m => m.id === card.dataset.m).photos, 3));

  const save = async changes => {
    const row = {
      kind: p.kind, name: p.name, country_code: p.country_code || null,
      lat: p.lat ?? null, lng: p.lng ?? null, google_place_id: p.google_place_id || null, ...changes,
    };
    if (isNew) return q(sb.from('places').insert(row).select().single());
    return q(sb.from('places').update(changes).eq('id', p.id).select().single());
  };

  const wishBtn = $('[data-wish]', el);
  if (wishBtn) wishBtn.onclick = async () => {
    try {
      const wishers = iWish ? p.wishers.filter(x => x !== me) : [...p.wishers, me];
      if (!isNew && !wishers.length && !moments.length) {
        await q(sb.from('places').delete().eq('id', p.id));
      } else {
        await save({ wishers, status: 'wish' });
      }
      close();
      toast(iWish ? 'Wish removed' : wishers.length > 1 ? 'You both want to go 💞' : 'Added to your wishes ★');
      refresh();
    } catch (err) { showError(err); }
  };

  $('[data-went]', el).onclick = async () => {
    try {
      const saved = p.status === 'visited' ? p : await save({ status: 'visited', visited_on: todayStr() });
      close();
      await refresh();
      editMoment(null, { preset: { title: p.name, place_id: saved.id }, onSaved: refresh });
    } catch (err) { showError(err); }
  };

  const del = $('[data-del]', el);
  if (del) del.onclick = async () => {
    close();
    const ok = await ask(`Remove ${p.name} from the map?`, moments.length ? 'Its memories stay in the timeline.' : '', 'Remove', true);
    if (!ok) return;
    try { await q(sb.from('places').delete().eq('id', p.id)); refresh(); } catch (err) { showError(err); }
  };
}

export default { render, refresh, destroy };
