import { sb, state, q, nameOf } from '../supa.js';
import { $, $$, esc, icon, openSheet, ask, formData, toast, showError } from '../ui.js';

let root, tab = 'mine';

async function render(el) {
  root = el;
  const all = await q(sb.from('coupons').select('*').order('status').order('created_at', { ascending: false }));
  const me = state.user.id;
  const list = all.filter(c => (tab === 'mine' ? c.to_user === me : c.from_user === me));
  const partner = state.partner?.name || 'them';

  el.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div class="row"><a class="icon-btn" href="#/more">${icon.back}</a><div><h1>Coupon <em>book</em></h1></div></div>
      </div>
      ${koalaBanner(all)}
      <div class="seg" style="margin-bottom:16px">
        <button data-tab="mine" class="${tab === 'mine' ? 'on' : ''}">For me</button>
        <button data-tab="given" class="${tab === 'given' ? 'on' : ''}">I gave ${esc(partner)}</button>
      </div>
      ${list.length ? `<div class="list">${list.map(c => coupon(c, tab)).join('')}</div>` : `<div class="empty"><span class="big">🎟️</span>${
        tab === 'mine' ? `No coupons yet. Drop ${esc(partner)} a hint 😉` : `Make ${esc(partner)} a coupon: a massage, breakfast in bed, choosing the movie…`}</div>`}
    </div>
    ${state.partner ? '<button class="fab" aria-label="New coupon">+</button>' : ''}`;

  $$('[data-tab]', el).forEach(b => b.onclick = () => { tab = b.dataset.tab; render(root); });
  const fab = $('.fab', el);
  if (fab) fab.onclick = () => create();
  $$('[data-redeem]', el).forEach(b => b.onclick = async () => {
    const c = all.find(x => x.id === b.dataset.redeem);
    if (c.title === KOALA.title) { // forever: redeeming never uses it up, it just says "Activated" from now on
      try {
        await q(sb.from('coupons').update({ redeemed_at: new Date().toISOString() }).eq('id', c.id));
      } catch (err) { showError(err); return; }
      render(root);
      openSheet(`
        <div style="text-align:center;padding:6px 0 4px">
          <div style="font-size:64px;line-height:1">🐨</div>
          <h2 style="margin:12px 0 6px">Koala mode activated!</h2>
          <p class="muted" style="margin:0">Go cling to ${esc(nameOf(c.from_user))}. No complaints allowed, it's forever ♥</p>
          <button class="btn rose block" style="margin-top:18px" data-close>Yay 🐨</button>
        </div>`);
      return;
    }
    if (!await ask(`Redeem “${c.title}”?`, `${nameOf(c.from_user)} will see that you've used it.`, 'Redeem ♥')) return;
    try {
      await q(sb.from('coupons').update({ status: 'redeemed', redeemed_at: new Date().toISOString() }).eq('id', c.id));
      toast('Redeemed! Enjoy ♥'); render(root);
    } catch (err) { showError(err); }
  });
  $$('[data-del]', el).forEach(b => b.onclick = async () => {
    const c = all.find(x => x.id === b.dataset.del);
    if (!await reallyTakeBack(c)) return;
    try {
      await q(sb.from('coupons').delete().eq('id', c.id));
      if (c.title === 'Koala mode') localStorage.setItem(KOALA_GONE, '1'); // from now on: "Take the koala back"
      render(root);
    } catch (err) { showError(err); }
  });
  wireKoala(el, () => { tab = 'given'; render(root); });
}

// ───────── Koala mode is forever ─────────
// Redeeming Koala mode never uses it up (just a happy popup). Whoever takes it back gets a banner on the
// Coupons page (remembered on that phone); tapping it gives a fresh one, and it all starts again.
const KOALA_GONE = 'us-two-koala-gone';
const KOALA = { emoji: '🐨', title: 'Koala mode', description: 'My space is your space, forever' };

function koalaBanner(all) {
  const mine = all.filter(c => c.title === KOALA.title && c.from_user === state.user.id);
  return localStorage.getItem(KOALA_GONE) && !mine.some(c => c.status === 'available') && state.partner
    ? `<button class="koala-banner" data-koala><span class="k-emo">🐨</span>
        <span class="grow"><b>Take the koala back</b><br><span>${esc(state.partner.name)} misses being your koala 🥺</span></span><span>›</span></button>`
    : '';
}

function wireKoala(el, after) {
  const b = $('[data-koala]', el);
  if (!b) return;
  b.onclick = async () => {
    b.disabled = true;
    try {
      await q(sb.from('coupons').insert({ ...KOALA, to_user: state.partner.id }));
      localStorage.removeItem(KOALA_GONE);
      toast('The koala is back 🐨♥');
      after?.();
    } catch (err) { b.disabled = false; showError(err); }
  };
}

function coupon(c, tab) {
  const used = c.status === 'redeemed';
  const activated = c.title === KOALA.title && !used && c.redeemed_at; // Koala mode: redeemed once = on forever
  const when = used && c.redeemed_at ? new Date(c.redeemed_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
  return `
    <div class="coupon ${used ? 'used' : ''}">
      <div class="stub">${esc(c.emoji)}</div>
      <div class="body">
        <div class="small muted">${tab === 'mine' ? `From ${esc(nameOf(c.from_user))}` : `For ${esc(nameOf(c.to_user))}`}</div>
        <h3>${esc(c.title)}</h3>
        ${c.description ? `<div class="desc">${esc(c.description)}</div>` : '<div style="height:8px"></div>'}
        ${activated ? `<span class="chip rose">🐨 Activated, forever</span>${tab === 'mine' ? '' : ` <button class="link" data-del="${c.id}" style="margin-left:8px">Delete</button>`}`
          : used ? `<span class="chip">Redeemed ${when}</span>`
          : tab === 'mine' ? `<button class="btn rose sm" data-redeem="${c.id}">Redeem</button>`
          : `<span class="chip rose">Not used yet</span> <button class="link" data-del="${c.id}" style="margin-left:8px">Delete</button>`}
      </div>
    </div>`;
}

// Tina's coupon set: quick picks in the form, and "Give the whole set" makes all of them at once
const IDEAS = [
  ['🦶', 'Foot massage', '20 minutes, with lotion'],
  ['💆', 'Back massage', 'As long as you want, no complaining'],
  ['🤏', 'Back scratchies', 'Exactly where it itches'],
  ['🍝', 'Dinner', 'My treat, you pick the place'],
  ['🍰', 'Homemade dessert', 'Something sweet for my sweetie'],
  ['🤗', 'Unlimited cuddlies & kissies', 'Never expires ♥'],
  ['🎁', 'A surprise date', 'I plan everything, you just show up'],
  ['🎀', 'Lingerie night', 'You pick, I wear it 😉'],
];

function create() {
  let emoji = '🎟️';
  const { el, close } = openSheet(`
    <h2>A coupon for ${esc(state.partner.name)}</h2>
    <div class="field" style="margin-bottom:14px"><span>Need ideas?</span>
      <div class="ideas">${IDEAS.map((x, i) => `<button type="button" class="idea" data-idea="${i}"><span class="e">${x[0]}</span><span>${esc(x[1])}</span></button>`).join('')}</div>
      <button type="button" class="btn soft sm" data-all style="margin-top:10px">🎟️ Give the whole set (${IDEAS.length} coupons)</button>
    </div>
    <form class="form">
      <div class="form-row" style="grid-template-columns:72px 1fr">
        <label class="field"><span>Emoji</span><input name="emoji" maxlength="4" value="${emoji}" style="text-align:center;font-size:22px;padding:8px"></label>
        <label class="field"><span>Coupon for…</span><input name="title" required maxlength="60" placeholder="One back massage"></label>
      </div>
      <label class="field"><span>Small print (optional)</span><input name="description" maxlength="140" placeholder="Valid any day, forever ♥"></label>
      <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn rose">Give it 🎁</button></div>
    </form>`);
  const form = $('form', el);
  $$('[data-idea]', el).forEach(b => b.onclick = () => {
    const [e, t, d] = IDEAS[Number(b.dataset.idea)];
    form.emoji.value = e; form.title.value = t; form.description.value = d;
  });
  $('[data-all]', el).onclick = async () => {
    if (!await ask(`Give ${state.partner.name} all ${IDEAS.length} coupons?`, IDEAS.map(x => `${x[0]} ${x[1]}`).join(' · '), 'Give them 🎁')) return;
    try {
      await q(sb.from('coupons').insert(IDEAS.map(([e, t, d]) => ({ emoji: e, title: t, description: d, to_user: state.partner.id }))));
      close(); tab = 'given'; toast(`${IDEAS.length} coupons sent to ${state.partner.name} 🎁`); render(root);
    } catch (err) { showError(err); }
  };
  form.onsubmit = async e => {
    e.preventDefault();
    const f = formData(form);
    try {
      await q(sb.from('coupons').insert({ emoji: f.emoji || '🎟️', title: f.title, description: f.description || null, to_user: state.partner.id }));
      close(); tab = 'given'; toast(`Sent to ${state.partner.name} 🎁`); render(root);
    } catch (err) { showError(err); }
  };
}

/** Taking a coupon back. Koala mode is forever, so that one begs first, sadder each time. */
async function reallyTakeBack(c) {
  if (c.title !== 'Koala mode') return ask(`Take back “${c.title}”?`, '', 'Delete', true);
  const her = nameOf(c.to_user);
  const steps = [
    ['🥺 Are you sure?', `${her} loves being your koala…`, 'Yes, take it back'],
    ['🥹 Really, really sure?', 'Koalas have feelings too, you know.', 'Still yes'],
    ['😢 But you said forever…', '“My space is your space, forever.” Remember?', 'I know…'],
    ['😭 Last chance…', `${her} will be so sad. And she'll cling to you anyway.`, 'Take it back 💔'],
  ];
  for (const [title, text, ok] of steps) {
    if (!await ask(title, text, ok, true)) { toast('Phew. Koala stays 🐨♥'); return false; }
  }
  return true;
}

export default { render };
