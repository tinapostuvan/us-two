// Our shared calendar. Events live in the `countdowns` table, so the ones marked
// "count down to this" show up in Counting down on Home: one list, always in sync.
import { sb, state, q, colorOf, nameOf } from '../supa.js';
import { $, $$, esc, icon, openSheet, ask, formData, toast, showError, todayStr, fmtDate, ordinal, parseDate, PEOPLE } from '../ui.js';
import { editMoment } from './timeline.js';

const TOGETHER = '#8B5CF6'; // plans for both of us: the same violet as "we've been" on the map
const MEMORY = '#E0567A';   // memories without a plan behind them: soft rose
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const EMOJIS = ['✈️', '🏖️', '🎂', '💍', '🎄', '🎉', '🏔️', '🚗', '💕', '🍾', '🎫', '✨', '🍽️', '🎬', '🩺', '💼'];

let root, month = null, selected = null; // month as 'YYYY-MM', selected as 'YYYY-MM-DD'

const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return ymd(d); };

/** For a yearly event: its date in a given year (29 Feb falls on 28 Feb in other years). */
function inYear(s, year) {
  const [, m, d] = s.split('-').map(Number);
  const last = new Date(year, m, 0).getDate();
  return `${year}-${pad(m)}-${pad(Math.min(d, last))}`;
}

/** The next time an event happens, on or after `from`. For trips, the start (or today, while it's on). */
export function nextOccurrence(ev, from = todayStr()) {
  if (!ev.yearly) return ev.date;
  let s = inYear(ev.date, Number(from.slice(0, 4)));
  if (s < from) s = inYear(ev.date, Number(from.slice(0, 4)) + 1);
  return s;
}

/** Every event that touches a given day (plus our anniversary, added automatically). */
function eventsOn(day, events, since) {
  const out = [];
  for (const ev of events) {
    if (ev.yearly) {
      if (inYear(ev.date, Number(day.slice(0, 4))) === day && day >= ev.date) out.push(ev);
    } else if (day >= ev.date && day <= (ev.end_date || ev.date)) out.push(ev);
  }
  if (since && day > since && inYear(since, Number(day.slice(0, 4))) === day) {
    const n = Number(day.slice(0, 4)) - Number(since.slice(0, 4));
    out.unshift({ auto: true, emoji: '🥂', title: `Our ${ordinal(n)} anniversary`, date: day, owner: null });
  }
  return out;
}

const whoColor = ev => (ev.mem ? MEMORY : ev.owner ? colorOf(ev.owner) : TOGETHER);
const whoName = ev => (ev.owner ? nameOf(ev.owner) : 'Both of us');

async function render(el) {
  root = el;
  const today = todayStr();
  month ||= today.slice(0, 7);
  selected ||= today;
  const [plans, settings, moments] = await Promise.all([
    q(sb.from('countdowns').select('*').order('date')),
    q(sb.from('settings').select('together_since').eq('id', 1).maybeSingle()),
    q(sb.from('moments').select('id,title,date,end_date,event_id,photos').order('date')),
  ]);
  const since = settings?.together_since;
  // Memories join the calendar. One that came from a plan rides on that plan (one banner, with 📸);
  // the others get their own soft rose banner.
  const byId = Object.fromEntries(plans.map(ev => [ev.id, ev]));
  const loose = [];
  for (const mo of moments) {
    if (mo.event_id && byId[mo.event_id]) byId[mo.event_id].memory = mo;
    else loose.push({ mem: mo, id: `m-${mo.id}`, emoji: '📸', title: mo.title, date: mo.date, end_date: mo.end_date, owner: null });
  }
  const events = [...plans, ...loose];

  // The month grid, Monday first
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const lead = (first.getDay() + 6) % 7;
  const daysIn = new Date(y, m, 0).getDate();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= daysIn; d++) cells.push(`${month}-${pad(d)}`);
  while (cells.length % 7) cells.push(null);

  const dayEvents = eventsOn(selected, events, since);
  const upcoming = plans
    .map(ev => ({ ev, on: nextOccurrence(ev, today) }))
    .filter(x => (x.ev.yearly ? x.on : (x.ev.end_date || x.ev.date)) >= today)
    .sort((a, b) => (a.on < b.on ? -1 : 1))
    .slice(0, 5);

  el.innerHTML = `
    <div class="page">
      <div class="page-head"><div><h1>Our <em>calendar</em></h1><div class="sub">Plans, trips and birthdays</div></div></div>

      <div class="card cal">
        <div class="cal-head">
          <button class="icon-btn" data-prev aria-label="Previous month">${icon.left}</button>
          <div class="cal-mid">
            <button class="cal-title" data-pick title="Choose a month">${first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })} <span class="caret">▾</span></button>
            <button class="cal-today ${month === today.slice(0, 7) && selected === today ? 'here' : ''}" data-today title="Go to today">Today</button>
          </div>
          <button class="icon-btn" data-next aria-label="Next month">${icon.right}</button>
        </div>
        <div class="cal-grid">${WEEKDAYS.map(d => `<div class="cal-wd">${d[0]}</div>`).join('')}</div>
        ${weeks(cells, events, since, today)}
        <div class="cal-legend small muted">
          <span><i style="background:${state.me.color}"></i>${esc(state.me.name)}</span>
          <span><i style="background:${state.partner?.color || PEOPLE.find(p => p.name !== state.me.name)?.color}"></i>${esc(state.partner?.name || PEOPLE.find(p => p.name !== state.me.name)?.name || '')}</span>
          <span><i style="background:${TOGETHER}"></i>Together</span>
        </div>
      </div>

      <div class="section-title"><span>${fmtDate(selected, { weekday: 'long', day: 'numeric', month: 'long' })}</span><button class="link" data-add>+ Add</button></div>
      ${dayEvents.length ? `<div class="list">${dayEvents.map(ev => evRow(ev)).join('')}</div>`
        : `<div class="empty small">Nothing on this day.</div>`}

      ${upcoming.length ? `
        <div class="section-title"><span>Coming up</span></div>
        <div class="list">${upcoming.map(x => evRow(x.ev, x.on)).join('')}</div>` : ''}
      <div class="heart-divider">♥ ♥ ♥</div>
    </div>
    <button class="fab" aria-label="New event">+</button>`;

  const go = n => { const d = new Date(y, m - 1 + n, 1); month = ymd(d).slice(0, 7); render(root); };
  $('[data-prev]', el).onclick = () => go(-1);
  $('[data-next]', el).onclick = () => go(1);
  $('[data-pick]', el).onclick = () => pickMonth(events, today);
  $('[data-today]', el).onclick = () => { month = today.slice(0, 7); selected = today; render(root); };
  $$('[data-day]', el).forEach(b => b.onclick = () => { selected = b.dataset.day; render(root); });
  const add = () => editEvent(null, { date: selected, onSaved: () => render(root) });
  $('[data-add]', el).onclick = add;
  $('.fab', el).onclick = add;
  $$('[data-ev]', el).forEach(b => b.onclick = () => {
    const ev = events.find(e => e.id === b.dataset.ev);
    const mo = ev.mem || ev.memory; // a memory (or a plan that became one) opens the memory
    if (mo) openMemory(mo.id);
    else editEvent(ev, { onSaved: () => render(root) });
  });
}

/** Jump to any month: pick a year with the arrows, then tap a month. Months with plans get a dot. */
function pickMonth(events, today) {
  let year = Number(month.slice(0, 4));
  const { el, close } = openSheet(`<h2>Go to <em>month</em></h2><div class="mp"></div>
    <div class="row" style="margin-top:16px"><button class="btn ghost" data-close>Cancel</button><button class="btn" data-now>Today</button></div>`);
  const busy = y => {
    const set = new Set();
    for (const ev of events) {
      if (ev.yearly) { set.add(Number(ev.date.slice(5, 7))); continue; }
      const end = ev.end_date && ev.end_date > ev.date ? ev.end_date : ev.date;
      for (let mm = 1; mm <= 12; mm++) {
        const a = `${y}-${pad(mm)}-01`, b = `${y}-${pad(mm)}-31`;
        if (ev.date <= b && end >= a) set.add(mm);
      }
    }
    return set;
  };
  const draw = () => {
    const has = busy(year);
    $('.mp', el).innerHTML = `
      <div class="mp-year">
        <button class="icon-btn" data-y="-1" aria-label="Previous year">${icon.left}</button>
        <b>${year}</b>
        <button class="icon-btn" data-y="1" aria-label="Next year">${icon.right}</button>
      </div>
      <div class="mp-grid">${Array.from({ length: 12 }, (_, i) => {
        const key = `${year}-${pad(i + 1)}`;
        const name = new Date(year, i, 1).toLocaleDateString('en-GB', { month: 'short' });
        return `<button class="mp-m ${key === month ? 'on' : ''} ${key === today.slice(0, 7) ? 'now' : ''}" data-m="${key}">
          ${name}${has.has(i + 1) ? '<i></i>' : ''}</button>`;
      }).join('')}</div>`;
    $$('[data-y]', el).forEach(b => b.onclick = () => { year += Number(b.dataset.y); draw(); });
    $$('[data-m]', el).forEach(b => b.onclick = () => {
      month = b.dataset.m;
      selected = month === today.slice(0, 7) ? today : `${month}-01`;
      close(); render(root);
    });
  };
  draw();
  $('[data-now]', el).onclick = () => { month = today.slice(0, 7); selected = today; close(); render(root); };
}

/**
 * The month, one week per row. Every event is a banner across its days (one day or several);
 * long ones are cut at the week's edge and continue on the next row. Overlaps go in lanes.
 */
function weeks(cells, events, since, today) {
  let html = '';
  for (let w = 0; w < cells.length; w += 7) {
    const days = cells.slice(w, w + 7);
    const realDays = days.filter(Boolean);
    const wFirst = realDays[0], wLast = realDays[realDays.length - 1];

    // What happens this week, as [event, from, to]
    const items = [];
    for (const ev of events) {
      if (ev.yearly) {
        for (const day of realDays) if (eventsOn(day, [ev], null).length) items.push([ev, day, day]);
      } else {
        const end = ev.end_date && ev.end_date > ev.date ? ev.end_date : ev.date;
        if (end >= wFirst && ev.date <= wLast) items.push([ev, ev.date, end]);
      }
    }
    for (const day of realDays) eventsOn(day, [], since).forEach(a => items.push([a, day, day])); // anniversary
    // Longer ones first, so they keep a straight line
    items.sort((x, y) => (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : (y[2] > x[2] ? 1 : -1)));

    const lanes = [], bars = [];
    for (const [ev, start, end] of items) {
      const from = start < wFirst ? wFirst : start;
      const to = end > wLast ? wLast : end;
      const a = days.indexOf(from), b = days.indexOf(to);
      let lane = lanes.findIndex(last => last < a);
      if (lane === -1) { lane = lanes.length; lanes.push(b); } else lanes[lane] = b;
      bars.push({ ev, a, b, lane, starts: from === start, ends: to === end });
    }
    const MAX = 3;
    const shown = Math.min(lanes.length, MAX);
    html += `<div class="cal-week" style="grid-template-rows: 34px ${'17px '.repeat(shown)}8px">
      ${days.map((day, i) => {
        if (!day) return `<div style="grid-column:${i + 1};grid-row:1 / -1"></div>`;
        const inDay = bars.filter(x => i >= x.a && i <= x.b);
        const hidden = inDay.filter(x => x.lane >= MAX).length;
        return `<button class="cal-day ${day === today ? 'today' : ''} ${day === selected ? 'sel' : ''} ${inDay.length ? 'has' : ''}" data-day="${day}" style="grid-column:${i + 1};grid-row:1 / -1">
          <span>${Number(day.slice(8))}</span><b>${hidden ? `+${hidden}` : ''}</b></button>`;
      }).join('')}
      ${bars.filter(x => x.lane < MAX).map(x => {
        const emoji = x.ev.memory ? '📸' : x.ev.emoji;
        return `<div class="cal-bar ${x.starts ? 'start' : ''} ${x.ends ? 'end' : ''} ${x.a === x.b ? 'one' : ''} ${x.ev.mem ? 'mem' : ''}"
          style="grid-column:${x.a + 1} / ${x.b + 2};grid-row:${x.lane + 2};--c:${whoColor(x.ev)}">
          <span>${esc(`${emoji || ''} ${x.ev.title}`.trim())}</span></div>`;
      }).join('')}
    </div>`;
  }
  return html;
}

function evRow(ev, on) {
  const when = [];
  if (on && on !== selected) when.push(fmtDate(on, { weekday: 'short', day: 'numeric', month: 'short' }));
  if (ev.end_date && ev.end_date !== ev.date) when.push(`until ${fmtDate(ev.end_date, { day: 'numeric', month: 'short' })}`);
  if (ev.time) when.push(ev.time);
  if (ev.yearly) when.push('every year');
  const mo = ev.mem || ev.memory;
  if (mo?.photos?.length) when.push(`${mo.photos.length} photo${mo.photos.length === 1 ? '' : 's'}`);
  const tag = ev.auto ? '' : mo ? '<span class="chip rose">📸 memory</span>'
    : ev.countdown !== false && (ev.yearly || (ev.end_date || ev.date) >= todayStr()) ? '<span class="chip rose">⏳ counting down</span>' : '';
  return `<${ev.auto ? 'div' : 'button'} class="card ev-row ${ev.mem ? 'mem' : ''}" ${ev.auto ? '' : `data-ev="${ev.id}"`} style="--who:${whoColor(ev)}">
    <span class="ev-emoji">${esc(ev.mem ? '📸' : ev.emoji || '✨')}</span>
    <span class="grow" style="min-width:0">
      <b class="ellipsis" style="display:block">${esc(ev.title)}</b>
      <span class="small muted">${esc([ev.mem ? 'Memory' : whoName(ev), ...when].join(' · '))}</span>
    </span>${tag}
  </${ev.auto ? 'div' : 'button'}>`;
}

async function openMemory(id) {
  const [mo] = await q(sb.from('moments').select('*').eq('id', id));
  if (mo) editMoment(mo, { onSaved: () => render(root) });
}

/**
 * Add or edit an event. Used by the calendar and by Counting down on Home.
 * `date` presets the day; `countdown` presets the "count down" switch for new events.
 */
export function editEvent(ev, { date, countdown = true, onSaved } = {}) {
  let emoji = ev?.emoji || '✨';
  let owner = ev ? ev.owner ?? '' : '';
  const people = [['', '💞 Both'], [state.user.id, state.me.name]];
  if (state.partner) people.push([state.partner.id, state.partner.name]);
  const { el, close } = openSheet(`
    <h2>${ev ? 'Edit event' : 'New event'}</h2>
    <form class="form">
      <label class="field"><span>What's happening?</span><input name="title" required maxlength="60" placeholder="Trip to Lisbon" value="${esc(ev?.title)}"></label>
      <div class="row" style="gap:10px">
        <label class="field grow"><span>Date</span><input type="date" name="date" required value="${ev?.date || date || todayStr()}"></label>
        <label class="field grow"><span>Until (optional)</span><input type="date" name="end_date" value="${ev?.end_date || ''}"></label>
      </div>
      <label class="field"><span>Time (optional)</span><input type="time" name="time" value="${esc(ev?.time || '')}"></label>
      <div class="field"><span>Whose plan?</span><div class="seg" data-owner></div></div>
      <div class="field"><span>Emoji</span><div class="swatches" data-emoji></div></div>
      <label class="check"><input type="checkbox" name="countdown" ${(ev ? ev.countdown !== false : countdown) ? 'checked' : ''}> ⏳ Count down to this on Home</label>
      <label class="check"><input type="checkbox" name="yearly" ${ev?.yearly ? 'checked' : ''}> 🔁 Every year (birthdays…)</label>
      ${reminderField(ev)}
      <label class="field"><span>Note (optional)</span><textarea name="note" maxlength="500" placeholder="Flight at 7:05, bring the camera">${esc(ev?.note || '')}</textarea></label>
      ${ev && !ev.yearly && ev.date <= todayStr() ? '<div data-went></div>' : ''}
      ${ev ? '<button type="button" class="btn ghost block" data-ics>📅 Add to my phone calendar</button>' : ''}
      <div class="actions">
        ${ev ? '<button type="button" class="btn danger" data-del>Delete</button>' : '<button type="button" class="btn ghost" data-close>Cancel</button>'}
        <button class="btn rose">Save</button>
      </div>
    </form>`);

  const ownerBox = $('[data-owner]', el);
  const drawOwner = () => {
    ownerBox.innerHTML = people.map(([id, name]) => `<button type="button" data-o="${id}" class="${id === owner ? 'on' : ''}">${esc(name)}</button>`).join('');
    $$('[data-o]', ownerBox).forEach(b => b.onclick = () => { owner = b.dataset.o; drawOwner(); });
  };
  drawOwner();
  const emojiBox = $('[data-emoji]', el);
  const drawEmoji = () => {
    emojiBox.innerHTML = EMOJIS.map(e => `<button type="button" class="${e === emoji ? 'on' : ''}" style="background:#fff;font-size:18px;width:40px;height:40px">${e}</button>`).join('');
    $$('button', emojiBox).forEach(b => b.onclick = () => { emoji = b.textContent; drawEmoji(); });
  };
  drawEmoji();
  wireReminder($('form', el));

  $('form', el).onsubmit = async e => {
    e.preventDefault();
    const f = formData(e.target);
    const end = f.end_date && f.end_date > f.date ? f.end_date : null;
    const row = {
      title: f.title, date: f.date, end_date: end, time: f.time || null, note: f.note || null, emoji,
      owner: owner || null, countdown: !!e.target.countdown.checked, yearly: !!e.target.yearly.checked,
      remind_days: readReminder(e.target),
    };
    try {
      if (ev) await q(sb.from('countdowns').update(row).eq('id', ev.id));
      else await q(sb.from('countdowns').insert(row));
      close(); toast('Saved ✨'); onSaved?.();
    } catch (err) { showError(err); }
  };
  const went = $('[data-went]', el);
  if (went) q(sb.from('moments').select('id').eq('event_id', ev.id).limit(1)).then(([mo]) => {
    went.innerHTML = mo
      ? '<button type="button" class="btn soft block">📸 Open our memory</button>'
      : '<button type="button" class="btn rose block">We went! Make it a memory 📸</button>';
    $('button', went).onclick = () => {
      close();
      if (mo) openMemory(mo.id);
      else editMoment(null, {
        preset: { title: ev.title, date: ev.date, end_date: ev.end_date || '', event_id: ev.id },
        onSaved: () => (root?.isConnected ? render(root) : onSaved?.()),
      });
    };
  }).catch(() => {});
  const ics = $('[data-ics]', el);
  if (ics) ics.onclick = () => downloadIcs(ev);
  const del = $('[data-del]', el);
  if (del) del.onclick = async () => {
    close();
    if (await ask('Delete this event?', ev.title, 'Delete', true)) {
      try { await q(sb.from('countdowns').delete().eq('id', ev.id)); onSaved?.(); } catch (err) { showError(err); }
    }
  };
}

// ── Reminder per event: a notification at 9:00, N days before (0 = on the day). Off = nobody gets one. ──
const REMIND_PICKS = [[0, 'On the day'], [1, '1 day before'], [2, '2 days before'], [7, '1 week before']];

function reminderField(ev) {
  const days = ev ? (ev.remind_days === undefined ? 1 : ev.remind_days) : 1; // new events: 1 day before
  const on = days !== null;
  const known = REMIND_PICKS.some(([n]) => n === days);
  return `<div class="remind">
    <label class="check"><input type="checkbox" name="remind" ${on ? 'checked' : ''}> 🔔 Remind us (notification at 9:00)</label>
    <div class="remind-when row" ${on ? '' : 'hidden'}>
      <select name="remind_pick" class="input">
        ${REMIND_PICKS.map(([n, label]) => `<option value="${n}" ${on && n === days ? 'selected' : ''}>${label}</option>`).join('')}
        <option value="custom" ${on && !known ? 'selected' : ''}>Custom…</option>
      </select>
      <label class="remind-custom row" ${on && !known ? '' : 'hidden'}>
        <input type="number" class="input" name="remind_custom" min="0" max="365" value="${on && !known ? days : 3}"><span>days before</span>
      </label>
    </div>
  </div>`;
}

function wireReminder(form) {
  const when = $('.remind-when', form), custom = $('.remind-custom', form);
  form.remind.onchange = () => { when.hidden = !form.remind.checked; };
  form.remind_pick.onchange = () => { custom.hidden = form.remind_pick.value !== 'custom'; };
}

function readReminder(form) {
  if (!form.remind.checked) return null;
  if (form.remind_pick.value !== 'custom') return Number(form.remind_pick.value);
  return Math.max(0, Math.min(365, Math.round(Number(form.remind_custom.value) || 0)));
}

/** Save one event as a .ics file: the phone offers to add it to its own calendar. */
function downloadIcs(ev) {
  const d = s => s.replaceAll('-', '');
  const txt = s => (s || '').replace(/\\/g, '\\\\').replace(/[,;]/g, m => `\\${m}`).replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Us Two//EN', 'BEGIN:VEVENT',
    `UID:${ev.id}@us-two`, `DTSTAMP:${stamp}`];
  if (ev.time) {
    const [hh, mm] = ev.time.split(':').map(Number);
    const endH = ev.end_date ? hh : Math.min(hh + 1, 23); // one hour long, unless it spans days
    lines.push(`DTSTART:${d(ev.date)}T${pad(hh)}${pad(mm)}00`, `DTEND:${d(ev.end_date || ev.date)}T${pad(endH)}${pad(endH === hh && !ev.end_date ? 59 : mm)}00`);
  } else {
    lines.push(`DTSTART;VALUE=DATE:${d(ev.date)}`, `DTEND;VALUE=DATE:${d(addDays(ev.end_date || ev.date, 1))}`);
  }
  if (ev.yearly) lines.push('RRULE:FREQ=YEARLY');
  lines.push(`SUMMARY:${txt(`${ev.emoji || ''} ${ev.title}`.trim())}`);
  if (ev.note) lines.push(`DESCRIPTION:${txt(ev.note)}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `${ev.title.replace(/[^\w\- ]+/g, '').trim() || 'event'}.ics` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export default { render };
