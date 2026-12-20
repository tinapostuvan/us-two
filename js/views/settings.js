import { sb, state, q, loadProfiles } from '../supa.js';
import { pushSupported, remindersOn, turnOn, turnOff, sendTest } from '../push.js';
import { $, $$, esc, icon, formData, toast, showError, ask, openSheet, COLORS } from '../ui.js';

async function render(el) {
  let color = state.me.color;
  el.innerHTML = `
    <div class="page">
      <div class="page-head"><div class="row"><a class="icon-btn" href="#/more">${icon.back}</a><h1>Settings</h1></div></div>
      <form class="card form">
        <label class="field"><span>Your name</span><input name="name" required maxlength="30" value="${esc(state.me.name)}"></label>
        <div class="field"><span>Your colour</span><div class="swatches"></div></div>
        <button class="btn rose">Save</button>
      </form>
      <div class="card reminders" style="margin-top:12px">
        <div style="font-weight:600">🔔 Reminders</div>
        <div class="small muted" style="margin:2px 0 12px">A notification at 9:00 before your plans (choose when in each event; 1 day before by default). Turn it on on each phone.</div>
        <div class="rem-body small muted">Checking…</div>
      </div>
      <div class="card" style="margin-top:12px">
        <div class="small muted">Signed in as</div>
        <div style="font-weight:600;margin-bottom:12px">${esc(state.user.email)}</div>
        <button class="btn ghost block" data-pw style="margin-bottom:8px">🔒 Change password</button>
        <button class="btn ghost block" data-out>Sign out</button>
      </div>
      <p class="small muted" style="text-align:center;margin-top:24px">
        Tip: add this app to your home screen.<br>In Chrome: ⋮ → Install app
      </p>
      <p class="small muted" style="text-align:center;margin-top:12px;opacity:.8">
        Movie and series info and posters from <a href="https://www.themoviedb.org" target="_blank" rel="noopener" style="color:inherit">TMDB</a>.<br>
        This product uses the TMDB API but is not endorsed or certified by TMDB.
      </p>
    </div>`;
  const sw = $('.swatches', el);
  const draw = () => {
    sw.innerHTML = COLORS.map(c => `<button type="button" data-c="${c}" class="${c === color ? 'on' : ''}" style="background:${c}"></button>`).join('');
    $$('button', sw).forEach(b => b.onclick = () => { color = b.dataset.c; draw(); });
  };
  draw();
  $('form', el).onsubmit = async e => {
    e.preventDefault();
    try {
      await q(sb.from('profiles').update({ name: formData(e.target).name, color }).eq('id', state.user.id));
      await loadProfiles();
      toast('Saved ♥');
    } catch (err) { showError(err); }
  };
  $('[data-pw]', el).onclick = changePassword;
  drawReminders($('.rem-body', el));
  $('[data-out]', el).onclick = async () => {
    if (await ask('Sign out?', '', 'Sign out')) await sb.auth.signOut();
  };
}

/** The reminders card: on/off for this phone, plus a test button. */
async function drawReminders(box) {
  if (!pushSupported) { box.textContent = 'This browser can\'t show notifications. Install the app on your phone (⋮ → Install app) and open it from there.'; return; }
  const on = await remindersOn();
  box.className = 'rem-body';
  box.innerHTML = on
    ? `<div class="row" style="gap:8px"><span class="chip rose">On for this phone ✓</span><span style="flex:1"></span>
         <button class="link" data-rtest>Send a test</button><button class="link" data-roff>Turn off</button></div>`
    : `<button class="btn rose block" data-ron>Turn on reminders</button>`;
  const run = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (err) { showError(err); } drawReminders(box); };
  if (box.querySelector('[data-ron]')) box.querySelector('[data-ron]').onclick = e => run(e.target, async () => { await turnOn(); toast('Reminders on 🔔'); });
  if (box.querySelector('[data-roff]')) box.querySelector('[data-roff]').onclick = e => run(e.target, async () => { await turnOff(); toast('Reminders off'); });
  if (box.querySelector('[data-rtest]')) box.querySelector('[data-rtest]').onclick = e => run(e.target, async () => {
    const n = await sendTest(); toast(n ? 'Test sent! It should pop up in a moment 🔔' : 'Nothing was sent. Try turning reminders off and on again.');
  });
}

/** Change your own login password (it's changed in Supabase, so it works on every phone right away). */
function changePassword() {
  const { el, close } = openSheet(`
    <h2>Change <em>password</em></h2>
    <form class="form">
      <label class="field"><span>New password</span><input name="pw" type="password" autocomplete="new-password" minlength="8" required></label>
      <label class="field"><span>Once more</span><input name="pw2" type="password" autocomplete="new-password" minlength="8" required></label>
      <div class="small muted">At least 8 characters. You stay signed in here; next time you sign in anywhere, use the new one.</div>
      <div class="err small" style="color:var(--rose-ink);min-height:1em"></div>
      <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn rose">Save</button></div>
    </form>`);
  const form = $('form', el);
  form.onsubmit = async e => {
    e.preventDefault();
    const { pw, pw2 } = formData(form);
    if (pw !== pw2) { $('.err', form).textContent = 'The two passwords are not the same.'; return; }
    el.dataset.busy = '1';
    try {
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) throw error;
      close(); toast('Password changed 🔒');
    } catch (err) { $('.err', form).textContent = err.message || 'Could not change it. Try again?'; }
    finally { delete el.dataset.busy; }
  };
}

export default { render };
