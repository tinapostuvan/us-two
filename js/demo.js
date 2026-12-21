// Demo mode: a pretend database kept in this browser, used until Supabase is set up in config.js.
const ME = 'u-me', HIM = 'u-him';
const uid = () => crypto.randomUUID();
const db = JSON.parse(localStorage.getItem('us-two-demo') || 'null') || {
  profiles: [{ id: HIM, name: 'Luka', color: '#12B5CB', created_at: '2026-01-01' }],
  settings: [{ id: 1, together_since: null }],
  countdowns: [], places: [], moments: [], coupons: [
    { id: uid(), title: 'Breakfast in bed', description: 'Coffee included', emoji: '🥞', from_user: HIM, to_user: ME, status: 'available', created_at: '2026-01-02' }],
  watchlist: [], quiz_questions: [
    { id: uid(), author: HIM, question: 'What is my favourite food?', options: ['Pizza', 'Sushi', 'Burek'], correct_index: 2, created_at: '2026-01-01' }],
  quiz_answers: [],
};
const save = () => localStorage.setItem('us-two-demo', JSON.stringify(db));
const him = db.profiles.find(p => p.id === HIM);
if (him?.name === 'Him') { him.name = 'Luka'; him.color = '#12B5CB'; save(); }
const defaults = {
  countdowns: () => ({ emoji: '✨', created_by: ME, countdown: true, yearly: false, owner: null, remind_days: 1 }), places: () => ({ wishers: [], status: 'wish', created_by: ME }),
  moments: () => ({ photos: [], created_by: ME }), coupons: () => ({ emoji: '🎟️', from_user: ME, status: 'available' }),
  watchlist: () => ({ kind: 'movie', status: 'to_watch', added_by: ME }), quiz_questions: () => ({ author: ME }),
  quiz_answers: () => ({ answerer: ME }),
};

class Query {
  constructor(t) { this.t = t; this.filters = []; this.orders = []; this.op = 'select'; }
  select() { this.wantRows = true; return this; }
  eq(k, v) { this.filters.push(r => r[k] === v); return this; }
  lte(k, v) { this.filters.push(r => r[k] <= v); return this; }
  not(k, op, v) { this.filters.push(r => (op === 'is' && v === null ? r[k] != null : r[k] !== v)); return this; }
  order(k, o = {}) { this.orders.push([k, o.ascending !== false]); return this; }
  limit(n) { this.lim = n; return this; }
  maybeSingle() { this.single1 = 'maybe'; return this; }
  single() { this.single1 = 'one'; return this; }
  insert(row) { this.op = 'insert'; this.row = row; return this; }
  upsert(row) { this.op = 'upsert'; this.row = row; return this; }
  update(row) { this.op = 'update'; this.row = row; return this; }
  delete() { this.op = 'delete'; return this; }
  run() {
    const tbl = db[this.t];
    const match = r => this.filters.every(f => f(r));
    let out;
    if (this.op === 'insert') {
      const rows = (Array.isArray(this.row) ? this.row : [this.row]).map(r => ({ id: uid(), created_at: new Date().toISOString(), ...(defaults[this.t]?.() || {}), ...r }));
      if (this.t === 'quiz_answers') rows.forEach(r => delete r.id);
      tbl.push(...rows); out = rows;
    } else if (this.op === 'upsert') {
      const key = 'id'; const ex = tbl.find(r => r[key] === this.row[key]);
      if (ex) Object.assign(ex, this.row); else tbl.push({ created_at: new Date().toISOString(), ...this.row });
      out = [this.row];
    } else if (this.op === 'update') {
      out = tbl.filter(match); out.forEach(r => Object.assign(r, this.row));
    } else if (this.op === 'delete') {
      out = tbl.filter(match); db[this.t] = tbl.filter(r => !match(r));
    } else {
      out = tbl.filter(match).map(r => ({ ...r }));
      for (const [k, asc] of [...this.orders].reverse()) out.sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (asc ? 1 : -1));
      if (this.lim) out = out.slice(0, this.lim);
    }
    save();
    out = JSON.parse(JSON.stringify(out));
    if (this.single1) return { data: out[0] ?? null, error: this.single1 === 'one' && !out[0] ? { message: 'no row' } : null };
    return { data: out, error: null };
  }
  then(res, rej) { return Promise.resolve().then(() => this.run()).then(res, rej); }
}

export function createClient() {
  const user = { id: ME, email: 'demo@us-two.local' };
  let signedIn = true;
  const listeners = [];
  if (!db.profiles.find(p => p.id === ME)) db.profiles.push({ id: ME, name: '', color: '#E0567A', created_at: '2026-01-03' });
  return {
    auth: {
      getSession: async () => ({ data: { session: signedIn ? { user } : null } }),
      onAuthStateChange: fn => listeners.push(fn),
      signInWithPassword: async () => {
        signedIn = true; listeners.forEach(f => f('SIGNED_IN', { user })); return { error: null };
      },
      updateUser: async () => ({ data: { user }, error: null }),
      signOut: async () => { signedIn = false; listeners.forEach(f => f('SIGNED_OUT', null)); },
    },
    from: t => new Query(t),
    channel: () => ({ on() { return this; }, subscribe() { return this; }, unsubscribe() {} }),
    storage: { from: () => ({
      upload: async (path, blob) => { window.__blobs = window.__blobs || {}; window.__blobs[path] = URL.createObjectURL(blob); return { data: {}, error: null }; },
      createSignedUrls: async paths => ({ data: paths.map(p => ({ path: p, signedUrl: window.__blobs?.[p] || 'icons/icon-512.png' })), error: null }),
      remove: async () => ({ data: [], error: null }),
    }) },
  };
}
