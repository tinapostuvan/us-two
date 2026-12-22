import { sb, configured, state, q, loadProfiles } from './supa.js';
import { $, $$, esc, icon, toast, showError, formData, PEOPLE } from './ui.js';
import { APP_NAME } from './config.js';

import home from './views/home.js';
import timeline from './views/timeline.js';
import map from './views/map.js';
import watch from './views/watch.js';
import more from './views/more.js';
import coupons from './views/coupons.js';
import quiz from './views/quiz.js';
import chores from './views/chores.js';
import calendar from './views/calendar.js';
import settings from './views/settings.js';

const routes = { home, timeline, map, watch, more, coupons, quiz, chores, settings, calendar };
const tabOf = { coupons: 'more', quiz: 'more', chores: 'more', settings: 'more', watch: 'more' };

const app = $('#app');
let current = null;       // the view on screen
let channel = null;       // live-sync subscription

// ───────── Start ─────────

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

if (!configured) {
  const banner = document.createElement('div');
  banner.className = 'demo-banner';
  banner.textContent = 'Demo mode: data stays in this browser until Supabase is set up';
  document.body.prepend(banner);
}
sb.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT') { state.user = null; showLogin(); }
  if (event === 'SIGNED_IN' && !state.user && session) start(session.user);
});
const { data } = await sb.auth.getSession();
data.session ? start(data.session.user) : showLogin();

// ───────── Login ─────────

function showLogin() {
  channel?.unsubscribe();
  document.title = APP_NAME;
  app.innerHTML = `
    <div class="auth">
      <h1>${esc(APP_NAME).replace(/two/i, '<em>$&</em>')}</h1>
      <p class="lead">Our little corner of the internet ♥</p>
      <form class="form">
        <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>
        <label class="field"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>
        <div class="err"></div>
        <button class="btn rose block">Sign in</button>
      </form>
    </div>`;
  const form = $('form', app);
  form.onsubmit = async e => {
    e.preventDefault();
    const btn = $('button', form);
    btn.disabled = true;
    const { email, password } = formData(form);
    const { error } = await sb.auth.signInWithPassword({ email, password });
    btn.disabled = false;
    if (error) $('.err', form).textContent = 'That email and password don’t match. Try again?';
  };
}

// ───────── After sign-in ─────────

async function start(user) {
  state.user = user;
  try {
    await loadProfiles();
    if (!state.me || !state.me.name) return showWelcome();
    showShell();
  } catch (err) {
    showError(err);
  }
}

function showWelcome() {
  const taken = state.partner?.name;
  app.innerHTML = `
    <div class="auth">
      <h1>Hello <em>you</em></h1>
      <p class="lead">Who's this?</p>
      <div class="who-pick">
        ${PEOPLE.map((p, n) => `
          <button type="button" class="who" data-n="${n}" ${p.name === taken ? 'disabled' : ''}>
            <span class="avatar" style="background:${p.color}">${p.name[0]}</span>
            <span class="who-name">I'm ${p.name}</span>
            ${p.name === taken ? '<span class="small muted">already here ♥</span>' : ''}
          </button>`).join('')}
      </div>
    </div>`;
  $$('[data-n]', app).forEach(b => b.onclick = async () => {
    const { name, color } = PEOPLE[Number(b.dataset.n)];
    $$('[data-n]', app).forEach(x => { x.disabled = true; });
    try {
      await q(sb.from('profiles').upsert({ id: state.user.id, name, color }));
      await loadProfiles();
      showShell();
    } catch (err) { showError(err); showWelcome(); }
  });
}

function showShell() {
  app.innerHTML = `
    <div class="shell"><main id="view"></main></div>
    <nav class="nav">
      ${[['home', 'Home'], ['timeline', 'Timeline'], ['map', 'Map'], ['calendar', 'Calendar'], ['more', 'Us']]
        .map(([r, label]) => `<a href="#/${r}" data-tab="${r}">${icon[r]}<span>${label}</span></a>`).join('')}
    </nav>`;
  window.onhashchange = render;
  render();
  subscribe();
}

// ───────── Router ─────────

function routeName() {
  const r = location.hash.replace(/^#\/?/, '').split('/')[0];
  return routes[r] ? r : 'home';
}

async function render() {
  const name = routeName();
  current?.destroy?.();
  $$('.nav a').forEach(a => a.classList.toggle('active', a.dataset.tab === (tabOf[name] || name)));
  $('#sheet-root').innerHTML = ''; document.documentElement.classList.remove('sheet-open');
  const view = $('#view');
  view.innerHTML = '';
  current = routes[name];
  window.scrollTo(0, 0);
  $('#app').scrollTo?.(0, 0); // on a computer the app scrolls inside the phone-sized frame
  try {
    await current.render(view);
  } catch (err) { showError(err); }
}

// ───────── Live sync ─────────

let refreshTimer = null;
function subscribe() {
  channel?.unsubscribe();
  channel = sb.channel('us-two')
    .on('postgres_changes', { event: '*', schema: 'public' }, payload => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(async () => {
        if (payload.table === 'profiles') await loadProfiles();
        // Don't redraw under someone who is filling in a form.
        if ($('#sheet-root').children.length) return;
        current?.refresh ? current.refresh(payload) : render();
      }, 400);
    })
    .subscribe();
}

// Refresh when the app comes back to the foreground (phones pause connections).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.user && $('#view') && !$('#sheet-root').children.length) {
    current?.refresh ? current.refresh() : render();
  }
});
