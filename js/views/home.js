import { sb, state, q, colorOf } from '../supa.js';
import { editEvent, nextOccurrence } from './calendar.js';
import { $, $$, esc, openSheet, ask, formData, toast, showError, todayStr, daysBetween, fmtDate, PEOPLE, ordinal } from '../ui.js';

let root;

async function render(el) {
  root = el;
  const [settings, countdowns, places, coupons, watch, moments, questions, answers] = await Promise.all([
    q(sb.from('settings').select('*').eq('id', 1).maybeSingle()),
    q(sb.from('countdowns').select('*').order('date')),
    q(sb.from('places').select('status')),
    q(sb.from('coupons').select('to_user,status')),
    q(sb.from('watchlist').select('status')),
    q(sb.from('moments').select('photos')),
    q(sb.from('quiz_questions').select('id,author,correct_index')),
    q(sb.from('quiz_answers').select('question_id,answerer,chosen_index')),
  ]);

  const today = todayStr();
  const since = settings?.together_since;
  // Counting down = calendar events marked "count down to this". Yearly ones count to the next time.
  const counted = countdowns.filter(c => c.countdown !== false).map(c => ({ ...c, on: nextOccurrence(c, today) }));
  // Our anniversary counts down too (it isn't stored as an event: it comes from "Together since").
  if (since) {
    let on = nextOccurrence({ yearly: true, date: since }, today);
    if (on <= since) on = nextOccurrence({ yearly: true, date: since }, `${Number(today.slice(0, 4)) + 1}-01-01`);
    const n = Number(on.slice(0, 4)) - Number(since.slice(0, 4));
    counted.push({ id: 'anniv', anniv: true, yearly: true, emoji: '🥂', title: `Our ${ordinal(n)} anniversary`, date: since, on, owner: null });
  }
  const upcoming = counted.filter(c => c.yearly || (c.end_date || c.date) >= today).sort((a, b) => (a.on < b.on ? -1 : 1));
  const SHOWN = 4; // the 4 closest; the rest behind "See more"
  const past = counted.filter(c => !c.yearly && (c.end_date || c.date) < today);
  const photoCount = moments.reduce((n, m) => n + (m.photos?.length || 0), 0);
  const myCoupons = coupons.filter(c => c.to_user === state.user.id && c.status === 'available').length;
  const greeting = (() => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Hi' : 'Good evening'; })();

  el.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>${greeting}, <em>${esc(state.me.name)}</em></h1>
          <div class="sub">You & ${esc(state.partner?.name || PEOPLE.find(p => p.name !== state.me.name)?.name || 'your other half')}</div>
        </div>
      </div>

      <section class="hero">
        <span class="beat">♥</span>
        ${since ? `
          <div class="label">Together for</div>
          <div class="days">${daysBetween(since, today).toLocaleString('en-GB')}<small>days</small></div>
          <div class="ymd">${ymdHtml(since, today)}</div>
          <div class="since">since ${fmtDate(since, { day: 'numeric', month: 'long', year: 'numeric' })} · <button class="link" data-since>edit</button></div>
          ${anniversaryHtml(since, today)}`
        : `
          <div class="label">When did it all begin?</div>
          <div class="days" style="font-size:34px;margin:10px 0 14px">Set your date</div>
          <button class="btn soft sm" data-since>Choose the day</button>`}
      </section>

      <div class="section-title"><span>Counting down</span><span><a class="link" href="#/calendar" style="text-decoration:none;font-size:13px;font-weight:600;margin-right:12px">📅 Calendar</a><button class="link" data-add-cd>+ Add</button></span></div>
      ${upcoming.length ? `<div class="countdowns">${upcoming.map((c, i) => cdCard(c, i >= SHOWN)).join('')}</div>
        ${upcoming.length > SHOWN ? `<div style="margin-top:10px"><button class="link" data-more>See ${upcoming.length - SHOWN} more</button></div>` : ''}`
        : `<div class="empty"><span class="big">⏳</span>Nothing to count down to yet.<br>Next trip? Next visit? Add one!</div>`}
      ${past.length ? `<div style="margin-top:10px"><button class="link" data-past>Show ${past.length} past countdown${past.length > 1 ? 's' : ''}</button></div>` : ''}

      <div class="section-title"><span>Us in numbers</span></div>
      <div class="stats">
        ${statTile('#/map/visited', '🌍', places.filter(p => p.status === 'visited').length, ['place we\'ve been', 'places we\'ve been'], 'lilac')}
        ${statTile('#/map/wish', '✈️', places.filter(p => p.status === 'wish').length, ['place we dream of', 'places we dream of'], 'sky')}
        ${statTile('#/timeline', '📖', moments.length, ['memory made', 'memories made'], 'rose')}
        ${statTile('#/timeline', '📸', photoCount, ['photo of us', 'photos of us'], 'peach')}
        ${statTile('#/coupons', '🎟️', myCoupons, ['coupon for you', 'coupons for you'], 'butter')}
        ${statTile('#/watch', '🍿', watch.filter(w => w.status !== 'watched').length, ['to watch together', 'to watch together'], 'mint')}
        ${quizTile(questions, answers)}
      </div>

      <div class="heart-divider">♥ ♥ ♥</div>
    </div>`;

  $$('[data-since]', el).forEach(b => b.onclick = () => editSince(since));
  $('[data-add-cd]', el).onclick = () => editEvent(null, { countdown: true, onSaved: () => render(root) });
  $$('[data-cd]', el).forEach(b => b.onclick = () => b.dataset.cd === 'anniv' ? (location.hash = '#/calendar')
    : editEvent(countdowns.find(c => c.id === b.dataset.cd), { onSaved: () => render(root) }));
  const moreBtn = $('[data-more]', el);
  if (moreBtn) moreBtn.onclick = () => {
    const hidden = $$('.cd.extra', el);
    const open = hidden.some(c => !c.hidden);
    hidden.forEach(c => (c.hidden = open));
    moreBtn.textContent = open ? `See ${hidden.length} more` : 'Show less';
  };
  const pastBtn = $('[data-past]', el);
  if (pastBtn) pastBtn.onclick = () => {
    const { el: s } = openSheet(`<h2>Past countdowns</h2><div class="countdowns">${past.reverse().map(cdCard).join('')}</div>`);
    $$('[data-cd]', s).forEach(b => b.onclick = () => editEvent(countdowns.find(c => c.id === b.dataset.cd), { onSaved: () => render(root) }));
  };
}

/** The next anniversary: which one, and how many days until it. */
/** How long together, as years + months + days, e.g. "3 years · 4 months · 19 days". */
function ymdHtml(since, today) {
  const [sy, sm, sd] = since.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  let months = (ty - sy) * 12 + (tm - sm);
  if (td < sd) months--;                                   // this month's "monthiversary" hasn't come yet
  const ay = sy + Math.floor((sm - 1 + months) / 12), am = (sm - 1 + months) % 12; // last full month
  const anchor = new Date(ay, am, Math.min(sd, new Date(ay, am + 1, 0).getDate()));
  const d = Math.round((new Date(ty, tm - 1, td) - anchor) / 864e5);
  const y = Math.floor(months / 12), m = months % 12;
  const part = (n, one) => `<span><b>${n}</b> ${one}${n === 1 ? '' : 's'}</span>`;
  return [y && part(y, 'year'), (y || m) && part(m, 'month'), part(d, 'day')].filter(Boolean).join('<i>·</i>');
}

function anniversaryHtml(since, today) {
  const [sy, sm, sd] = since.split('-').map(Number);
  const ty = Number(today.slice(0, 4));
  const dateIn = y => `${y}-${String(sm).padStart(2, '0')}-${String(sd).padStart(2, '0')}`;
  let year = ty;
  if (dateIn(year) < today) year += 1;
  const n = year - sy;
  if (n < 1) {
    const toFirst = daysBetween(today, dateIn(sy + 1));
    return `<div class="anniv"><span>🎉 Our 1st anniversary</span><b>in ${toFirst} day${toFirst === 1 ? '' : 's'}</b></div>`;
  }
  const left = daysBetween(today, dateIn(year));
  if (left === 0) return `<div class="anniv today"><span>🥂 Happy ${ordinal(n)} anniversary!</span><b>♥ today ♥</b></div>`;
  return `<div class="anniv"><span>🎉 Our ${ordinal(n)} anniversary</span>
    <b>in ${left} day${left === 1 ? '' : 's'} <small>· ${fmtDate(dateIn(year), { day: 'numeric', month: 'short', year: 'numeric' })}</small></b></div>`;
}

/** "How well do you know me?": both scores side by side, and how many questions wait for me. */
function quizTile(questions, answers) {
  const me = state.user.id;
  const partner = state.partner;
  const otherName = partner?.name || PEOPLE.find(p => p.name !== state.me.name)?.name || 'them';
  const answered = (who, qid) => answers.find(a => a.question_id === qid && a.answerer === who);
  const score = who => {
    const theirs = questions.filter(x => x.author !== who);
    const right = theirs.filter(x => answered(who, x.id)?.chosen_index === x.correct_index).length;
    return { right, of: theirs.filter(x => answered(who, x.id)).length };
  };
  const toGuess = questions.filter(x => x.author !== me && !answered(me, x.id)).length;
  const person = (name, color, s) => `<div class="qs">
      <span class="qn" style="color:${color}">${s ? s.right : '–'}<small>${s?.of ? ` / ${s.of}` : ''}</small></span>
      <span class="qw">${esc(name)}</span></div>`;
  return `<a class="stat quiz plum" href="#/quiz">
    <span class="emo">💭</span>
    <div class="qt">How well do you know me?<span>${toGuess ? `${toGuess} new to guess ✨` : 'right answers'}</span></div>
    <div class="qscores">
      ${person('You', state.me.color, score(me))}
      <span class="qvs">vs</span>
      ${person(otherName, partner?.color || PEOPLE.find(p => p.name === otherName)?.color || '#999', partner ? score(partner.id) : null)}
    </div>
  </a>`;
}

function statTile(href, emoji, n, [one, many], tint) {
  return `<a class="stat ${tint}" href="${href}">
    <span class="emo">${emoji}</span>
    <div class="v">${n.toLocaleString('en-GB')}</div>
    <div class="k">${n === 1 ? one : many}</div>
  </a>`;
}

function cdCard(c, extra = false) {
  const today = todayStr();
  const on = c.on || c.date;
  const n = daysBetween(today, on);
  const ongoing = !c.yearly && c.end_date && on <= today && today <= c.end_date;
  const label = n === 0 || ongoing ? `<div class="n">${ongoing && n !== 0 ? 'Now!' : 'Today!'}</div>`
    : n > 0 ? `<div class="n">${n}<small>day${n === 1 ? '' : 's'}</small></div>`
    : `<div class="n">${-n}<small>days ago</small></div>`;
  const color = c.owner ? colorOf(c.owner) : '#8B5CF6'; // whose plan: same colours as the calendar
  const range = c.end_date && !c.yearly ? ` – ${fmtDate(c.end_date, { day: 'numeric', month: 'short' })}` : '';
  return `<button class="cd ${n === 0 || ongoing ? 'today' : ''} ${extra ? 'extra' : ''}" data-cd="${c.id}" style="--c:${color}"${extra ? ' hidden' : ''}>
    <div class="cd-top"><span class="emoji">${esc(c.emoji)}</span>${label}</div>
    <div class="cd-bottom">
      <div class="t ellipsis">${esc(c.title)}</div>
      <div class="d">${fmtDate(on, { day: 'numeric', month: 'short', year: 'numeric' })}${range}</div>
    </div></button>`;
}

function editSince(current) {
  const { el, close } = openSheet(`
    <h2>Our day ♥</h2>
    <form class="form">
      <label class="field"><span>Together since</span><input type="date" name="since" value="${current || ''}" required max="${todayStr()}"></label>
      <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn rose">Save</button></div>
    </form>`);
  $('form', el).onsubmit = async e => {
    e.preventDefault();
    try {
      await q(sb.from('settings').upsert({ id: 1, together_since: formData(e.target).since }));
      close(); render(root);
    } catch (err) { showError(err); }
  };
}

export default { render };
