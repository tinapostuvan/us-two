import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const configured = !SUPABASE_URL.includes('YOUR-PROJECT') && !SUPABASE_ANON_KEY.includes('YOUR-');

// Until Supabase is set up, run in demo mode on a pretend database kept in this browser.
export const demo = !configured;
export const sb = configured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } })
  : (await import('./demo.js')).createClient();

// Who is signed in, and who the other person is.
export const state = { user: null, me: null, partner: null, profiles: {} };

/** Run a Supabase query and return its data, or throw its error. */
export async function q(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export async function loadProfiles() {
  const rows = await q(sb.from('profiles').select('*').order('created_at'));
  state.profiles = Object.fromEntries(rows.map(p => [p.id, p]));
  state.me = state.profiles[state.user.id] || null;
  state.partner = rows.find(p => p.id !== state.user.id) || null;
  return rows;
}

export const nameOf = id => state.profiles[id]?.name || 'Someone';
export const colorOf = id => state.profiles[id]?.color || '#B9AFB2';

// ───────── Photos ─────────

/** Shrink a photo before upload so it loads fast and the free storage lasts. */
async function compress(file, max = 1600, quality = 0.82) {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', quality));
    return blob ? { blob, ext: 'jpg', type: 'image/jpeg' } : null;
  } catch {
    return null; // the browser can't decode it: upload the original
  }
}

export async function uploadPhoto(file) {
  const small = await compress(file);
  const ext = small?.ext || (file.name.split('.').pop() || 'jpg').toLowerCase();
  const path = `${new Date().getFullYear()}/${crypto.randomUUID()}.${ext}`;
  await q(sb.storage.from('photos').upload(path, small?.blob || file, {
    contentType: small?.type || file.type || 'image/jpeg',
    cacheControl: '31536000',
  }));
  return path;
}

const urlCache = new Map(); // path -> { url, expires }

/** Photos are private, so we ask for temporary links to show them. */
export async function photoUrls(paths) {
  const now = Date.now();
  const missing = paths.filter(p => !(urlCache.get(p)?.expires > now + 60_000));
  if (missing.length) {
    const rows = await q(sb.storage.from('photos').createSignedUrls(missing, 60 * 60 * 6));
    rows.forEach(r => r.signedUrl && urlCache.set(r.path, { url: r.signedUrl, expires: now + 60 * 60 * 6 * 1000 }));
  }
  return paths.map(p => urlCache.get(p)?.url || '');
}

export async function removePhotos(paths) {
  if (paths.length) await sb.storage.from('photos').remove(paths);
}
