import { feature } from 'https://cdn.jsdelivr.net/npm/topojson-client@3/+esm';
import { geoContains } from 'https://cdn.jsdelivr.net/npm/d3-geo@3/+esm';
import { COUNTRIES } from '../data/countries.js';
import { sb, state, q, nameOf, colorOf } from '../supa.js';
import { $, $$, esc, openSheet, ask, toast, showError, todayStr, fmtDate, fmtRange, renderPhotos } from '../ui.js';
import { GOOGLE_MAPS_KEY } from '../config.js';
import { editMoment } from './timeline.js';

const ROSE = '#E0567A';
const BEEN = '#8B5CF6'; // places we've been: bright violet, far from Tina's red and Luka's aqua
let engine = null, places = [], filter = 'all', countriesGeo = null, alive = false;
let beenMode = 'pins'; // under "Been": 'pins' (each place) or 'world' (the coloured-countries overview)
const worldView = () => filter === 'visited' && beenMode === 'world';
let been = new Map(); // "Been" view: country code → the visited places in it (a visited country row counts too)
const CONTINENTS = 7;
const SOVEREIGN = Object.values(COUNTRIES).filter(c => c[2]).length; // 195
const WORLD_AREA = Object.values(COUNTRIES).reduce((n, c) => n + (c[0] === 'AN' ? 0 : c[1]), 0);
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
  // Links like #/map/wish (from the Home tiles) open the map on that filter
  const asked = location.hash.split('/')[2];
  if (['all', 'wish', 'visited'].includes(asked)) { filter = asked; beenMode = 'pins'; }
  el.innerHTML = `
    <div class="map-page">
      <div id="map"></div>
      <div class="map-top">
        <form class="map-search">
          <input class="input" type="search" placeholder="Search a city, beach, restaurant…" enterkeyhint="search" autocomplete="off">
          <button type="button" class="locate-btn" data-list aria-label="Our places as a list" title="Our places as a list">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1.2" fill="currentColor" stroke="none"/></svg>
          </button>
          <button type="button" class="locate-btn" data-locate aria-label="Show where I am" title="Show where I am">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>
          </button>
        </form>
        <div class="search-results" hidden></div>
      </div>
      <div class="world-stats" hidden></div>

      <div class="map-legend">
        <div class="row"><span class="dot" style="background:${colorOf(state.user.id)}"></span>${esc(state.me.name)} wants to go</div>
        ${state.partner ? `<div class="row"><span class="dot" style="background:${colorOf(state.partner.id)}"></span>${esc(state.partner.name)} wants to go</div>` : ''}
        <div class="row"><span class="dot" style="background:${BEEN};box-shadow:0 0 0 2px #fff,0 0 0 3px ${BEEN}"></span>We've been ♥</div>
      </div>
      <div class="map-filter">
        <div class="seg">
          ${[['all', 'All'], ['wish', 'Wishes'], ['visited', 'Been']].map(([k, l]) => `<button data-f="${k}" class="${filter === k ? 'on' : ''}">${l}</button>`).join('')}
        </div>
        <button class="world-btn ${beenMode === 'world' ? 'on' : ''}" data-world ${filter === 'visited' ? '' : 'hidden'}
          aria-label="World overview" title="World overview: the countries we've been to">🌍</button>
      </div>
    </div>`;

  $$('[data-f]', el).forEach(b => b.onclick = () => {
    const wasWorld = worldView();
    filter = b.dataset.f;
    $$('[data-f]', el).forEach(x => x.classList.toggle('on', x === b));
    $('[data-world]', el).hidden = filter !== 'visited';
    if (worldView() && !wasWorld) engine?.flyTo(30, 15, 2); // the whole world at once
    draw();
  });
  $('[data-world]', el).onclick = e => {
    beenMode = beenMode === 'world' ? 'pins' : 'world';
    e.currentTarget.classList.toggle('on', beenMode === 'world');
    if (worldView()) engine?.flyTo(30, 15, 2);
    draw();
  };

  engine = await loadEngine();
  const near = myPos || savedPos();
  await engine.init($('#map', el), {
    start: near ? { ...near, zoom: START_ZOOM } : null,
    countryStyle,
    onCountry: (code, name) => worldView() && been.has(code) ? openBeenCountry(code, name) : openCountry(code, name),
    onPoi: poi => openFound(poi),
  });
  $('[data-list]', el).onclick = () => openList(filter === 'wish' ? 'wish' : 'visited');
  setupSearch(el);
  setupLocate(el);

  const [geo] = await Promise.all([loadCountries(), loadPlaces()]);
  if (!alive) return; // left the page while loading
  findBeen(); // needs both the countries and the places
  engine.setCountries(geo);
  draw();
}

async function loadPlaces() {
  places = await q(sb.from('places').select('*').order('created_at'));
  findBeen();
}

/** Which countries we've been to: visited countries, plus the countries our visited places are in. */
function countryOf(p) {
  if (p.kind === 'country') return p.country_code;
  if (p.lat == null || !countriesGeo) return null;
  if (!(p.id in countryOf.memo)) {
    countryOf.memo[p.id] = countriesGeo.features.find(f => geoContains(f, [p.lng, p.lat]))?.id ?? null;
  }
  return countryOf.memo[p.id] == null ? null : String(countryOf.memo[p.id]);
}
countryOf.memo = {};
const countryName = code => countriesGeo?.features.find(f => String(f.id) === code)?.properties.name || '';

function findBeen() {
  been = new Map();
  if (!countriesGeo) return;
  const add = (code, p) => { if (!been.has(code)) been.set(code, []); if (p) been.get(code).push(p); };
  for (const p of places) {
    if (p.status !== 'visited') continue;
    if (p.kind === 'country' && p.country_code) add(p.country_code, null);
    else if (p.kind === 'place') {
      const code = countryOf(p);
      if (code) add(code, p);
    }
  }
}

/** The numbers for the "Been" view: countries, continents, how much of the world. */
function worldStats() {
  const rows = [...been.keys()].map(code => COUNTRIES[code]).filter(Boolean);
  const countries = rows.filter(c => c[2]).length;
  const continents = new Set(rows.map(c => c[0])).size;
  const share = rows.reduce((n, c) => n + (c[0] === 'AN' ? 0 : c[1]), 0) / WORLD_AREA;
  const pct = share * 100;
  const pctText = pct === 0 ? '0' : pct < 1 ? pct.toFixed(1) : String(Math.round(pct));
  return [
    { part: countries / SOVEREIGN, big: countries, label: `of ${SOVEREIGN} countries` },
    { part: continents / CONTINENTS, big: continents, label: `of ${CONTINENTS} continents` },
    { part: share, big: `${pctText}%`, label: 'of the world' },
  ];
}

/** A ring that fills up with the share, number in the middle. */
function ring({ part, big, label }) {
  const r = 22, len = 2 * Math.PI * r;
  const fill = part > 0 ? Math.max(part, 0.02) * len : 0; // a sliver always shows once you've started
  return `<div class="ws">
    <div class="ws-ring">
      <svg viewBox="0 0 54 54" width="54" height="54">
        <circle cx="27" cy="27" r="${r}" fill="none" stroke="#EEE6F9" stroke-width="6"/>
        <circle cx="27" cy="27" r="${r}" fill="none" stroke="${BEEN}" stroke-width="6" stroke-linecap="round"
          stroke-dasharray="${fill} ${len}" transform="rotate(-90 27 27)"/>
      </svg>
      <b>${big}</b>
    </div>
    <span>${label}</span></div>`;
}

const visible = p => filter === 'all' || p.status === filter;

function wishColor(p) {
  if (p.status === 'visited') return BEEN;
  if (p.wishers.length === 1) return colorOf(p.wishers[0]);
  return ROSE;
}

function countryStyle(code) {
  if (worldView()) {
    return been.has(code) ? { color: BEEN, weight: 1, strokeOpacity: 1, fill: BEEN, fillOpacity: 0.6 }
      : { color: '#C9C1BE', weight: 0.6, strokeOpacity: 1, fill: '#000', fillOpacity: 0 };
  }
  const p = places.find(x => x.kind === 'country' && x.country_code === code);
  if (!p || !visible(p)) return { color: '#C9C1BE', weight: 0.6, strokeOpacity: 1, fill: '#000', fillOpacity: 0 };
  // A country we've been to is a heart pin in its middle here; only the overview colours whole countries.
  if (p.status === 'visited') return { color: '#C9C1BE', weight: 0.6, strokeOpacity: 1, fill: '#000', fillOpacity: 0 };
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
  const beenView = worldView();
  const stats = $('.world-stats'), legend = $('.map-legend');
  if (stats) { stats.hidden = !beenView; if (beenView) stats.innerHTML = worldStats().map(ring).join(''); }
  if (legend) legend.hidden = beenView;
  engine.restyle();
  if (beenView) { engine.setMarkers([]); return; } // the overview: only coloured countries, no pins
  const middle = p => (p.kind === 'country' ? COUNTRIES[p.country_code] : null);
  engine.setMarkers(places.filter(p => visible(p) && (
    (p.kind === 'place' && p.lat != null) || (p.status === 'visited' && middle(p)))).map(p => ({
    lat: p.kind === 'place' ? p.lat : middle(p)[3], lng: p.kind === 'place' ? p.lng : middle(p)[4],
    html: pinHtml(p), onClick: () => openPlace(p),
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
  const btn = $('[data-locate]', el);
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

// ───────── Our places as a list (small countries are hard to tap on the map) ─────────

const CONTINENT_NAMES = [['EU', 'Europe'], ['AS', 'Asia'], ['AF', 'Africa'], ['NA', 'North America'],
  ['SA', 'South America'], ['OC', 'Oceania'], ['AN', 'Antarctica'], ['', 'Somewhere else']];
const flag = code => {
  const cc = COUNTRIES[code]?.[5];
  return cc ? String.fromCodePoint(...[...cc].map(ch => 0x1F1E6 + ch.charCodeAt(0) - 65)) : '🌍';
};
const continentOf = code => COUNTRIES[code]?.[0] || '';

function listHtml(kind) {
  // Each entry: { code, name, place row or null, spots: places inside it }
  const entries = [];
  if (kind === 'visited') {
    for (const [code, spots] of been) {
      entries.push({ code, row: places.find(x => x.kind === 'country' && x.country_code === code && x.status === 'visited'), spots });
    }
  } else {
    const wishes = places.filter(p => p.status === 'wish');
    const byCode = new Map();
    for (const p of wishes) {
      const code = countryOf(p) || `?${p.id}`;
      if (!byCode.has(code)) byCode.set(code, { code, row: null, spots: [] });
      if (p.kind === 'country') byCode.get(code).row = p; else byCode.get(code).spots.push(p);
    }
    entries.push(...byCode.values());
  }
  if (!entries.length) {
    return `<div class="empty"><span class="big">${kind === 'wish' ? '✈️' : '🌍'}</span>${kind === 'wish' ? 'No wishes yet. Find a place on the map and tap ★' : 'Nowhere yet. Your first trip is waiting!'}</div>`;
  }
  const dots = p => (p?.wishers || []).map(id => `<span class="dot" style="background:${colorOf(id)}" title="${esc(nameOf(id))}"></span>`).join('');
  return CONTINENT_NAMES.map(([c, title]) => {
    const here = entries.filter(e => continentOf(e.code) === c)
      .map(e => ({ ...e, name: e.row?.name || countryName(e.code) || 'Other places' }))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!here.length) return '';
    return `<div class="pl-cont"><div class="pl-head"><span>${title}</span><span>${here.length}</span></div>
      ${here.map(e => `
        <div class="pl-item">
          ${kind === 'wish' && !e.row
            ? `<div class="pl-country plain"><span class="pl-flag">${flag(e.code)}</span><span class="grow">${esc(e.name)}</span></div>`
            : `<button class="pl-country" data-code="${esc(e.code)}"${e.row ? ` data-p="${e.row.id}"` : ''}>
            <span class="pl-flag">${flag(e.code)}</span><span class="grow">${esc(e.name)}</span>
            ${kind === 'wish' ? `<span class="pl-dots">${dots(e.row)}</span>` : e.spots.length ? `<span class="muted small">${e.spots.length} place${e.spots.length > 1 ? 's' : ''}</span>` : ''}
          </button>`}
          ${e.spots.length ? `<div class="pl-spots">${e.spots.map(p => `
            <button class="pl-spot" data-p="${p.id}"><span>📍 ${esc(p.name)}</span>${kind === 'wish' ? `<span class="pl-dots">${dots(p)}</span>` : ''}</button>`).join('')}</div>` : ''}
        </div>`).join('')}
    </div>`;
  }).join('');
}

function openList(kind) {
  const { el, close } = openSheet(`
    <h2>Our places</h2>
    <div class="seg" style="margin-bottom:14px">
      <button data-k="wish">★ Wishes</button><button data-k="visited">♥ Been</button>
    </div>
    <div class="pl-body"></div>`);
  const show = k => {
    kind = k;
    $$('[data-k]', el).forEach(b => b.classList.toggle('on', b.dataset.k === k));
    $('.pl-body', el).innerHTML = listHtml(k);
    $$('.pl-body [data-p], .pl-body [data-code]', el).forEach(b => b.onclick = e => {
      e.stopPropagation();
      const p = b.dataset.p && places.find(x => x.id === b.dataset.p);
      close();
      if (p) openPlace(p);
      else openBeenCountry(b.dataset.code, countryName(b.dataset.code));
    });
  };
  $$('[data-k]', el).forEach(b => b.onclick = () => show(b.dataset.k));
  show(kind);
}

/** "Been" view: a country we've been to, with the places we visited there. */
function openBeenCountry(code, name) {
  const row = places.find(x => x.kind === 'country' && x.country_code === code);
  const spots = been.get(code) || [];
  if (!spots.length && row) return openPlace(row);
  const { el, close } = openSheet(`
    <div class="muted small">🌍 Country</div>
    <h2 style="margin-bottom:6px">${esc(row?.name || name)}</h2>
    <span class="chip ok">♥ We've been here</span>
    <div class="list" style="margin-top:14px">${spots.map(p => `
      <button class="card been-spot" data-p="${p.id}"><span>📍 ${esc(p.name)}</span><span class="muted">›</span></button>`).join('')}
    </div>
    ${row ? '<button class="btn ghost block" style="margin-top:14px" data-country>Open the country</button>' : ''}`);
  $$('[data-p]', el).forEach(b => b.onclick = () => { close(); openPlace(places.find(p => p.id === b.dataset.p)); });
  const c = $('[data-country]', el);
  if (c) c.onclick = () => { close(); openPlace(row); };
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

  // Nothing is saved yet: the place only becomes "been" when the memory is saved (Cancel changes nothing).
  $('[data-went]', el).onclick = () => {
    close();
    const unsaved = isNew ? {
      kind: p.kind, name: p.name, country_code: p.country_code || null,
      lat: p.lat ?? null, lng: p.lng ?? null, google_place_id: p.google_place_id || null,
    } : null;
    editMoment(null, { preset: { title: p.name, place_id: p.id, place: unsaved }, onSaved: refresh });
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
