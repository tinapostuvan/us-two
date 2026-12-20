import { esc, icon } from '../ui.js';
import { state } from '../supa.js';

const CHORES = ['🧽 Dishes', '🛒 Groceries', '🧺 Laundry', '🪴 Water the plants', '🗑️ Take out the bins', '🛏️ Change the sheets', '🧹 Vacuum', '🍳 Cook dinner'];

// One big see-through X of caution tape behind the pretend list, a bit to the right (design #2253, in yellow)
const tapeX = () => [-30, 30].map((deg, n) =>
  `<div class="tape" style="--deg:${deg}deg;animation-delay:${n * 0.12}s"><span>${'WORK IN PROGRESS ♥ '.repeat(12)}</span></div>`).join('');

async function render(el) {
  el.innerHTML = `
    <div class="page wip">
      <div class="page-head"><a class="icon-btn" href="#/more">${icon.back}</a></div>
      <div class="soon note">
        <i class="washi" style="top:-11px;left:-20px;--r:-28deg"></i><i class="washi" style="top:-9px;right:-22px;--r:24deg"></i>
        <div class="house">🏡</div>
        <h2>In the works for when we <em>live together</em></h2>
        <p>One day this is where our chores and shopping lists will live.${state.partner ? ` Until then, ${esc(state.partner.name)} gets a break from the dishes 😉` : ''}</p>
        <div class="heart-divider">♥ ♥ ♥</div>
      </div>
      <div class="ghost-wrap" aria-hidden="true">
        <div class="tape-x">${tapeX()}</div>
        <div class="ghost-list">${CHORES.map(t => `<div class="ghost-row"><span class="box"></span>${t}</div>`).join('')}</div>
      </div>
    </div>`;
}

export default { render };
