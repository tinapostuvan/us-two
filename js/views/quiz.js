import { sb, state, q, nameOf } from '../supa.js';
import { $, $$, esc, icon, openSheet, ask, toast, showError } from '../ui.js';

let root, tab = 'guess';

async function render(el) {
  root = el;
  const me = state.user.id;
  const partner = state.partner;
  const [questions, answers] = await Promise.all([
    q(sb.from('quiz_questions').select('*').order('created_at')),
    q(sb.from('quiz_answers').select('*')),
  ]);
  const answerOf = (qid, who) => answers.find(a => a.question_id === qid && a.answerer === who);
  const scoreOf = who => questions.filter(x => x.author !== who && answerOf(x.id, who)?.chosen_index === x.correct_index).length;
  const answeredBy = who => questions.filter(x => x.author !== who && answerOf(x.id, who)).length;

  const theirs = questions.filter(x => x.author !== me);
  const mine = questions.filter(x => x.author === me);
  const open = theirs.filter(x => !answerOf(x.id, me));
  const done = theirs.filter(x => answerOf(x.id, me)).reverse();

  el.innerHTML = `
    <div class="page">
      <div class="page-head"><div class="row"><a class="icon-btn" href="#/more">${icon.back}</a><h1>How well do you <em>know me?</em></h1></div></div>

      <div class="card score">
        <div><div class="pts">${scoreOf(me)}</div><div class="who">${esc(state.me.name)} · ${answeredBy(me)} answered</div></div>
        <div class="vs">vs</div>
        <div><div class="pts">${partner ? scoreOf(partner.id) : '–'}</div><div class="who">${partner ? `${esc(partner.name)} · ${answeredBy(partner.id)} answered` : 'Waiting…'}</div></div>
      </div>

      <div class="seg" style="margin:16px 0">
        <button data-tab="guess" class="${tab === 'guess' ? 'on' : ''}">Guess${open.length ? ` · ${open.length} new` : ''}</button>
        <button data-tab="mine" class="${tab === 'mine' ? 'on' : ''}">My questions · ${mine.length}</button>
      </div>

      ${tab === 'guess' ? `
        ${open.length ? questionCard(open[0], null, true) : `<div class="empty"><span class="big">💭</span>${
          theirs.length ? `All caught up! Wait for ${esc(partner?.name || 'them')} to write more.` : `${esc(partner?.name || 'Your partner')} hasn't written any questions yet.`}</div>`}
        ${done.length ? `<div class="section-title"><span>Answered</span></div><div class="list">${done.map(x => questionCard(x, answerOf(x.id, me).chosen_index)).join('')}</div>` : ''}
      ` : `
        ${mine.length ? `<div class="list">${mine.slice().reverse().map(x => myCard(x, partner && answerOf(x.id, partner.id))).join('')}</div>`
          : `<div class="empty"><span class="big">✍️</span>Write questions about yourself.<br>${esc(partner?.name || 'They')} will try to guess the answers!</div>`}
      `}
    </div>
    <button class="fab" aria-label="New question">+</button>`;

  $$('[data-tab]', el).forEach(b => b.onclick = () => { tab = b.dataset.tab; render(root); });
  $('.fab', el).onclick = () => create();
  $$('[data-pick]', el).forEach(b => b.onclick = async () => {
    const [qid, idx] = b.dataset.pick.split(':');
    const question = questions.find(x => x.id === qid);
    try {
      await q(sb.from('quiz_answers').insert({ question_id: qid, chosen_index: Number(idx) }));
      toast(Number(idx) === question.correct_index ? 'Correct! 🎉' : `Not quite… ${nameOf(question.author)} will tease you 😄`);
      render(root);
    } catch (err) { showError(err); }
  });
  $$('[data-delq]', el).forEach(b => b.onclick = async () => {
    if (!await ask('Delete this question?', '', 'Delete', true)) return;
    try { await q(sb.from('quiz_questions').delete().eq('id', b.dataset.delq)); render(root); } catch (err) { showError(err); }
  });
}

function questionCard(x, chosen, active = false) {
  return `
    <div class="card">
      <div class="small muted">${esc(nameOf(x.author))} asks</div>
      <div style="font-weight:600;font-size:17px;margin-top:2px">${esc(x.question)}</div>
      <div class="opts">${x.options.map((o, i) => {
        if (active) return `<button class="opt" data-pick="${x.id}:${i}">${esc(o)}</button>`;
        const cls = i === x.correct_index ? 'right' : i === chosen ? 'wrong' : '';
        return `<div class="opt ${cls} ${i === chosen ? 'picked' : ''}">${esc(o)}${i === x.correct_index ? ' ✓' : ''}</div>`;
      }).join('')}</div>
    </div>`;
}

function myCard(x, answer) {
  const status = !answer ? '<span class="chip">Not answered yet</span>'
    : answer.chosen_index === x.correct_index ? `<span class="chip ok">${esc(state.partner.name)} got it right ♥</span>`
    : `<span class="chip rose">${esc(state.partner.name)} guessed “${esc(x.options[answer.chosen_index])}”</span>`;
  return `
    <div class="card">
      <div class="row"><div class="grow" style="font-weight:600">${esc(x.question)}</div><button class="link" data-delq="${x.id}">Delete</button></div>
      <div class="small muted" style="margin:4px 0 8px">Answer: <b style="color:var(--ink)">${esc(x.options[x.correct_index])}</b></div>
      ${status}
    </div>`;
}

const PROMPTS = ['What is my comfort food?', 'Where would I go on a dream holiday?', 'What was I most scared of as a kid?',
  'Which song always makes me dance?', 'What is my love language?', 'What did I first notice about you?'];

function create() {
  let correct = 0;
  const { el, close } = openSheet(`
    <h2>A question about you</h2>
    <form class="form">
      <label class="field"><span>Question</span><input name="question" required maxlength="140" placeholder="${esc(PROMPTS[Math.floor(Math.random() * PROMPTS.length)])}"></label>
      <div class="field"><span>Answers: tap the circle next to the right one</span>
        <div class="list" data-opts>
          ${[0, 1, 2, 3].map(i => `
            <div class="row">
              <button type="button" class="icon-btn" data-c="${i}" style="width:34px;height:34px;flex:none;box-shadow:none;border:1.5px solid var(--line)"></button>
              <input class="input" name="o${i}" maxlength="80" placeholder="${i < 2 ? 'Answer' : 'Answer (optional)'} ${i + 1}" ${i < 2 ? 'required' : ''}>
            </div>`).join('')}
        </div>
      </div>
      <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn rose">Add question</button></div>
    </form>`);
  const mark = () => $$('[data-c]', el).forEach(b => {
    const on = Number(b.dataset.c) === correct;
    b.style.background = on ? 'var(--ok)' : '#fff';
    b.style.borderColor = on ? 'var(--ok)' : 'var(--line)';
    b.innerHTML = on ? '<span style="color:#fff;font-weight:700">✓</span>' : '';
  });
  $$('[data-c]', el).forEach(b => b.onclick = () => { correct = Number(b.dataset.c); mark(); });
  mark();
  $('form', el).onsubmit = async e => {
    e.preventDefault();
    const form = e.target;
    const raw = [0, 1, 2, 3].map(i => form[`o${i}`].value.trim());
    if (!raw[correct]) return toast('Tap the circle next to the right answer');
    const options = raw.filter(Boolean);
    const correct_index = options.indexOf(raw[correct]);
    try {
      await q(sb.from('quiz_questions').insert({ question: form.question.value.trim(), options, correct_index }));
      close(); tab = 'mine'; toast('Question added 💭'); render(root);
    } catch (err) { showError(err); }
  };
}

export default { render };
