// Us Two: reminders the day before an event.
// Runs in Supabase (Edge Function "daily-reminders"). A schedule calls it every hour; at 9:00 Slovenian time
// it sends a notification to both phones for every calendar event whose reminder is due today (each event's
// remind_days: 0 = on the day, 1 = the day before, ...; null = no reminder; the anniversary: the day before),
// and writes the day into reminder_log so nothing is ever sent twice.
// The app can also call it with { test: true } to send a test notification to the signed-in person.
//
// Secret it needs (Supabase > Edge Functions > Secrets): VAPID_PRIVATE_KEY.
// SUPABASE_URL and the service key are provided by Supabase automatically and never leave it.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const VAPID_PUBLIC = 'BI2tPx60ZAFT94NGVAYtDl4gOgB0ohBLD_i1wtXKVK66hQ3Ldc_6ukOD_Z72bQG2iDkY3NxcnAKKS8PAQszhLGk';
const APP_URL = 'https://tinapostuvan.github.io/us-two/';
const TZ = 'Europe/Ljubljana';
const SEND_HOUR = 9;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function serviceKey() {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default; } catch { return undefined; }
}

/** Today's date and hour in Slovenia, whatever the server's clock says. */
function localNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map(p => [p.type, p.value]));
  return { y: +parts.year, m: +parts.month, d: +parts.day, hour: +parts.hour };
}
const pad = (n: number) => String(n).padStart(2, '0');
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
/** Does a yearly date (e.g. a birthday) fall on this day? 29 Feb counts on 28 Feb in other years. */
function sameDayOfYear(date: string, day: string) {
  const md = date.slice(5), dmd = day.slice(5);
  return md === dmd || (md === '02-29' && dmd === '02-28' && !isLeap(+day.slice(0, 4)));
}
const ordinal = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!privateKey) return reply({ error: 'VAPID_PRIVATE_KEY secret is missing' }, 500);
  webpush.setVapidDetails(APP_URL, VAPID_PUBLIC, privateKey);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey()!, { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({}));

  async function send(subs: any[], msg: Record<string, string>) {
    let ok = 0;
    for (const s of subs) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg));
        ok++;
      } catch (e: any) {
        // The phone turned notifications off or the app was removed: forget that address.
        if (e?.statusCode === 404 || e?.statusCode === 410) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
      }
    }
    return ok;
  }

  // Test notification, only for the signed-in person who asked for it.
  if (body.test) {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
    const { data } = await db.auth.getUser(token);
    if (!data?.user) return reply({ error: 'not signed in' }, 401);
    const { data: subs } = await db.from('push_subscriptions').select('*').eq('user_id', data.user.id);
    const sent = await send(subs || [], { title: 'Us Two ♥', body: 'Reminders are on. See you the day before your next plan!', url: './#/calendar', tag: 'test' });
    return reply({ sent });
  }

  // Daily run: only at 9:00 Slovenian time, and only once per day.
  const now = localNow();
  if (now.hour !== SEND_HOUR) return reply({ skipped: `it's ${now.hour}:00 in Slovenia` });
  const dayPlus = (n: number) => {
    const t = new Date(Date.UTC(now.y, now.m - 1, now.d + n));
    return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
  };
  const today = dayPlus(0);
  const { error: dup } = await db.from('reminder_log').insert({ day: today });
  if (dup) return reply({ skipped: `already sent today (${today})` });

  const [{ data: events }, { data: settings }, { data: subs }] = await Promise.all([
    db.from('countdowns').select('id,title,emoji,date,end_date,time,yearly,remind_days'),
    db.from('settings').select('together_since').eq('id', 1).maybeSingle(),
    db.from('push_subscriptions').select('*'),
  ]);
  if (!subs?.length) return reply({ sent: 0, note: 'no phones have reminders on' });

  // Each event says how many days before it wants a reminder (remind_days; null = none).
  const inDays = (n: number) => n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === 7 ? 'In a week' : `In ${n} days`;
  const messages: Record<string, string>[] = [];
  for (const ev of events || []) {
    if (ev.remind_days === null || ev.remind_days === undefined) continue;
    const target = dayPlus(ev.remind_days);
    if (!(ev.yearly ? sameDayOfYear(ev.date, target) : ev.date === target)) continue;
    const until = ev.end_date && !ev.yearly ? `, until ${+ev.end_date.slice(8)}.${+ev.end_date.slice(5, 7)}.` : '';
    const at = ev.time ? ` at ${ev.time}` : '';
    messages.push({ title: `${ev.emoji || '✨'} ${ev.title}`, body: `${inDays(ev.remind_days)}${at}${until} ♥`, url: './#/calendar', tag: `ev-${ev.id}` });
  }
  // The anniversary isn't a stored event: always remind the day before.
  const since = settings?.together_since;
  const tomorrow = dayPlus(1);
  if (since && sameDayOfYear(since, tomorrow)) {
    const years = +tomorrow.slice(0, 4) - +since.slice(0, 4);
    if (years > 0) messages.push({ title: `🥂 Our ${ordinal(years)} anniversary`, body: 'Tomorrow! ♥', url: './#/home', tag: 'anniversary' });
  }

  let sent = 0;
  for (const m of messages) sent += await send(subs, m);
  return reply({ day: today, reminders: messages.length, sent });
});
