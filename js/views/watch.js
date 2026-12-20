import { sb, q, nameOf, colorOf } from '../supa.js';
import { $, $$, esc, icon, openSheet, ask, formData, showError } from '../ui.js';
import * as tmdb from '../tmdb.js';

let root, tab = 'to_watch', kindFilter = 'all', genreFilter = '';
const TABS = [['to_watch', 'To watch'], ['watching', 'Watching'], ['watched', 'Watched']];
const KINDS = [['all', 'All'], ['movie', '🎬 Movies'], ['series', '📺 Series']];

// TMDB names some series genres in pairs ("Sci-Fi & Fantasy"); split them so they match the movie genres.
const GENRE_PARTS = { 'Sci-Fi & Fantasy': ['Science Fiction', 'Fantasy'], 'Action & Adventure': ['Action', 'Adventure'], 'War & Politics': ['War', 'Politics'] };
// All genres TMDB uses for movies and series (series pairs already split).
const ALL_GENRES = ['Action', 'Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy',
  'History', 'Horror', 'Kids', 'Music', 'Mystery', 'Politics', 'Reality', 'Romance', 'Science Fiction', 'Thriller', 'War', 'Western'];
const genresOf = i => (i.genres || '').split(', ').filter(Boolean).flatMap(g => GENRE_PARTS[g] || [g]);
const passes = i => (kindFilter === 'all' || i.kind === kindFilter) && (!genreFilter || genresOf(i).includes(genreFilter));

// Info from TMDB, saved with each item (empty when added by hand).
const INFO = ['tmdb_id', 'imdb_id', 'poster', 'year', 'overview', 'genres', 'runtime', 'seasons', 'tmdb_rating'];

const posterBox = (i, size = 'w185') => i.poster
  ? `<img src="${esc(tmdb.poster(i.poster, size))}" alt="" loading="lazy">`
  : (i.kind === 'series' ? '📺' : '🎬');

async function render(el) {
  root = el;
  const items = await q(sb.from('watchlist').select('*').order('created_at', { ascending: false }));
  const shown = items.filter(passes);
  const list = shown.filter(i => i.status === tab);
  const genres = [...new Set([...ALL_GENRES, ...items.flatMap(genresOf)])].sort();
  const filtering = kindFilter !== 'all' || genreFilter;

  el.innerHTML = `
    <div class="page">
      <div class="page-head"><div class="row"><a class="icon-btn" href="#/more">${icon.back}</a><div><h1>Movie <em>nights</em></h1><div class="sub">Pick something, grab snacks 🍿</div></div></div></div>
      <div class="seg" style="margin-bottom:16px">
        ${TABS.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l} · ${shown.filter(i => i.status === k).length}</button>`).join('')}
      </div>
      <div class="watch-filters">
        <div class="seg sm">${KINDS.map(([k, l]) => `<button data-kindf="${k}" class="${kindFilter === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        ${tmdb.enabled ? `<select class="input sm" data-genre aria-label="Genre">
          <option value="">All genres</option>
          ${genres.map(g => `<option value="${esc(g)}" ${g === genreFilter ? 'selected' : ''}>${esc(g)}</option>`).join('')}
        </select>` : ''}
      </div>
      ${list.length ? `<div class="watch-grid">${list.map(card).join('')}</div>` : filtering && items.some(i => i.status === tab)
        ? `<div class="empty"><span class="big">🔍</span>Nothing here with these filters.<br><button class="btn soft sm" data-clear style="margin-top:10px">Show everything</button></div>`
        : `<div class="empty"><span class="big">${tab === 'watched' ? '🏆' : '🎬'}</span>${
        tab === 'to_watch' ? 'Nothing on the list yet.<br>Add the next thing you want to watch together!'
        : tab === 'watching' ? 'Not watching anything right now.' : 'Nothing finished yet.'}</div>`}
      ${tab === 'to_watch' && list.length > 1 ? '<div style="text-align:center;margin-top:16px"><button class="btn soft sm" data-random>🎲 Can\'t decide? Pick for us</button></div>' : ''}
    </div>
    <button class="fab" aria-label="Add">+</button>`;

  $$('[data-tab]', el).forEach(b => b.onclick = () => { tab = b.dataset.tab; render(root); });
  $$('[data-kindf]', el).forEach(b => b.onclick = () => { kindFilter = b.dataset.kindf; render(root); });
  const gsel = $('[data-genre]', el);
  if (gsel) gsel.onchange = () => { genreFilter = gsel.value; render(root); };
  const clear = $('[data-clear]', el);
  if (clear) clear.onclick = () => { kindFilter = 'all'; genreFilter = ''; render(root); };
  $('.fab', el).onclick = () => edit();
  $$('[data-id]', el).forEach(c => c.onclick = () => edit(items.find(i => i.id === c.dataset.id)));
  const rnd = $('[data-random]', el);
  if (rnd) rnd.onclick = () => {
    const pick = list[Math.floor(Math.random() * list.length)];
    const { el: s, close } = openSheet(`
      <div style="text-align:center">
        ${pick.poster ? `<img class="pick-poster" src="${esc(tmdb.poster(pick.poster, 'w342'))}" alt="">` : `<div style="font-size:48px">${pick.kind === 'series' ? '📺' : '🎬'}</div>`}
        <p class="muted" style="margin:6px 0 0">Tonight we're watching…</p>
        <h2 style="margin:4px 0 18px">${esc(pick.title)}</h2>
      </div>
      <div class="actions"><button class="btn ghost" data-close>Pick again</button><button class="btn rose" data-start>Start watching</button></div>`);
    $('[data-close]', s).onclick = () => { close(); rnd.click(); };
    $('[data-start]', s).onclick = async () => {
      try { await q(sb.from('watchlist').update({ status: 'watching' }).eq('id', pick.id)); close(); tab = 'watching'; render(root); } catch (err) { showError(err); }
    };
  };
}

function card(i) {
  return `
    <button class="watch-tile" data-id="${i.id}" title="${esc(i.title)}">
      <div class="cover ${i.poster ? '' : 'empty'}">
        ${i.poster ? `<img src="${esc(tmdb.poster(i.poster, 'w342'))}" alt="" loading="lazy">`
          : `<span class="emoji">${i.kind === 'series' ? '📺' : '🎬'}</span><span class="cover-title">${esc(i.title)}</span>`}
        <span class="picker" style="background:${colorOf(i.added_by)}" title="${esc(nameOf(i.added_by))}'s pick"></span>
        ${i.kind === 'series' ? '<span class="badge">Series</span>' : ''}
      </div>
      <div class="t ellipsis">${esc(i.title)}</div>
      <div class="m">${i.rating
        ? `<span style="color:var(--rose)">${'♥'.repeat(i.rating)}</span><span style="color:#DDD3D0">${'♥'.repeat(5 - i.rating)}</span>`
        : esc(i.year || '')}</div>
    </button>`;
}

function infoHtml(d) {
  if (!d?.tmdb_id) return '';
  const len = d.kind === 'movie'
    ? (d.runtime ? `${Math.floor(d.runtime / 60) ? `${Math.floor(d.runtime / 60)} h ` : ''}${d.runtime % 60} min` : '')
    : (() => { const n = (d.seasons || []).filter(c => c > 0).length; return n ? `${n} season${n > 1 ? 's' : ''}` : ''; })();
  const facts = [d.year, d.genres, len, d.tmdb_rating ? `★ ${d.tmdb_rating}` : ''].filter(Boolean).join(' · ');
  return `
    <div class="watch-info">
      <div class="poster big">${posterBox(d, 'w185')}</div>
      <div style="min-width:0">
        <div style="font-weight:600">${esc(d.title)}</div>
        ${facts ? `<div class="small muted">${esc(facts)}</div>` : ''}
        ${d.overview ? `<p class="small overview">${esc(d.overview)}</p>` : ''}
        <div class="small links">
          ${d.imdb_id ? `<a href="${esc(tmdb.imdbUrl(d.imdb_id))}" target="_blank" rel="noopener">IMDb ↗</a>` : ''}
          <a href="${esc(tmdb.tmdbUrl(d.kind, d.tmdb_id))}" target="_blank" rel="noopener">TMDB ↗</a>
          <button type="button" class="linklike" data-unlink>Not this one</button>
        </div>
      </div>
    </div>`;
}

function edit(i) {
  let kind = i?.kind || 'movie', status = i?.status || tab, rating = i?.rating || 0;
  let info = i?.tmdb_id ? Object.fromEntries([...INFO, 'kind', 'title'].map(k => [k, i[k]])) : null;

  const { el, close } = openSheet(`
    <h2>${i ? esc(i.title) : 'Add to our list'}</h2>
    <form class="form">
      <div class="field"><span>Title</span>
        <input name="title" required maxlength="100" autocomplete="off" value="${esc(i?.title)}"
          placeholder="${tmdb.enabled ? 'Search a movie or series…' : ''}">
        <div class="search-results" data-results hidden></div>
      </div>
      <div data-info></div>
      <div class="field"><span>Type</span><div class="seg" data-kind>
        <button type="button" data-v="movie">🎬 Movie</button><button type="button" data-v="series">📺 Series</button></div></div>
      <div class="field"><span>Status</span><div class="seg" data-status>
        ${TABS.map(([k, l]) => `<button type="button" data-v="${k}">${l}</button>`).join('')}</div></div>
      <div class="field" data-rating-wrap><span>How much did we love it?</span><div class="stars" data-rating></div></div>
      <label class="field"><span>Note</span><input name="note" maxlength="140" placeholder="Recommended by…, on Netflix…" value="${esc(i?.note)}"></label>
      <div class="actions">
        ${i ? '<button type="button" class="btn danger" data-del>Delete</button>' : '<button type="button" class="btn ghost" data-close>Cancel</button>'}
        <button class="btn rose">Save</button>
      </div>
    </form>`);

  const titleInput = $('[name=title]', el), box = $('[data-results]', el);

  const showInfo = () => {
    $('[data-info]', el).innerHTML = infoHtml(info);
    const un = $('[data-unlink]', el);
    if (un) un.onclick = () => { info = null; showInfo(); titleInput.focus(); };
  };
  const sync = () => {
    $$('[data-kind] button', el).forEach(b => b.classList.toggle('on', b.dataset.v === kind));
    $$('[data-status] button', el).forEach(b => b.classList.toggle('on', b.dataset.v === status));
    $('[data-rating-wrap]', el).hidden = status !== 'watched';
    $('[data-rating]', el).innerHTML = [1, 2, 3, 4, 5].map(n => `<button type="button" data-r="${n}" class="${n <= rating ? 'on' : ''}">♥</button>`).join('');
    $$('[data-r]', el).forEach(b => b.onclick = () => { rating = Number(b.dataset.r) === rating ? 0 : Number(b.dataset.r); sync(); });
  };
  $$('[data-kind] button', el).forEach(b => b.onclick = () => { kind = b.dataset.v; sync(); });
  $$('[data-status] button', el).forEach(b => b.onclick = () => { status = b.dataset.v; sync(); });
  sync();
  showInfo();

  // Search TMDB while typing the title.
  if (tmdb.enabled) {
    let timer = null, seq = 0;
    const run = async () => {
      const text = titleInput.value.trim();
      if (text.length < 2) { box.hidden = true; return; }
      const mine = ++seq;
      try {
        const results = await tmdb.search(text);
        if (mine !== seq) return;
        box.hidden = false;
        box.innerHTML = results.length
          ? results.map((r, n) => `<button type="button" data-n="${n}" class="watch-hit">
              <span class="poster">${posterBox(r, 'w92')}</span>
              <span><b>${esc(r.title)}</b><br><span class="muted small">${[r.year, r.kind === 'series' ? 'Series' : 'Movie'].filter(Boolean).join(' · ')}</span></span>
            </button>`).join('') + '<button type="button" class="muted small" data-hand>Not in the list? Just save it with this title.</button>'
          : '<button type="button" class="muted small" data-hand>Nothing found. Just save it with this title.</button>';
        $('[data-hand]', box).onclick = () => { box.hidden = true; };
        $$('[data-n]', box).forEach(b => b.onclick = async () => {
          const r = results[Number(b.dataset.n)];
          box.innerHTML = '<button type="button" disabled class="muted">Getting the details…</button>';
          try {
            info = await tmdb.details(r.kind, r.tmdb_id);
            titleInput.value = info.title;
            kind = info.kind;
            box.hidden = true;
            sync(); showInfo();
          } catch (err) { box.hidden = true; showError(err); }
        });
      } catch (err) {
        console.error(err);
        box.hidden = false;
        box.innerHTML = '<button type="button" disabled class="muted">Search failed. Check your connection.</button>';
      }
    };
    titleInput.addEventListener('input', () => {
      clearTimeout(timer);
      if (!titleInput.value.trim()) { box.hidden = true; return; }
      timer = setTimeout(run, 300);
    });
    if (!i) setTimeout(() => titleInput.focus(), 50);
  }

  $('form', el).onsubmit = async e => {
    e.preventDefault();
    const f = formData(e.target);
    const row = {
      title: f.title, kind, status, note: f.note || null,
      rating: status === 'watched' && rating ? rating : null,
      ...Object.fromEntries(INFO.map(k => [k, info?.[k] ?? null])),
    };
    try {
      if (i) await q(sb.from('watchlist').update(row).eq('id', i.id));
      else await q(sb.from('watchlist').insert(row));
      close(); tab = status; render(root);
    } catch (err) { showError(err); }
  };
  const del = $('[data-del]', el);
  if (del) del.onclick = async () => {
    close();
    if (await ask(`Delete “${i.title}”?`, '', 'Delete', true)) {
      try { await q(sb.from('watchlist').delete().eq('id', i.id)); render(root); } catch (err) { showError(err); }
    }
  };
}

export default { render };
