import { state } from '../supa.js';
import { esc, PEOPLE } from '../ui.js';

async function render(el) {
  el.innerHTML = `
    <div class="page">
      <div class="page-head"><div><h1>Just <em>us</em></h1><div class="sub">${esc(state.me.name)}${` & ${esc(state.partner?.name || PEOPLE.find(p => p.name !== state.me.name)?.name || '♥')}`}</div></div></div>
      <div class="card menu" style="padding:0">
        ${[
          ['watch', '🍿', 'Movie nights', 'Our watchlist'],
          ['coupons', '🎟️', 'Coupon book', 'Little gifts to redeem'],
          ['quiz', '💭', 'How well do you know me?', 'Write questions, guess answers'],
          ['chores', '🏡', 'Our home', 'Coming soon'],
          ['settings', '⚙️', 'Settings', 'Your name, colour, sign out'],
        ].map(([r, ic, t, s]) => `
          <a href="#/${r}"><span class="ic">${ic}</span><span class="grow"><b>${t}</b><br><span class="small muted">${s}</span></span><span class="chev">›</span></a>`).join('')}
      </div>
      <div class="heart-divider">♥ ♥ ♥</div>
    </div>`;
}

export default { render };
