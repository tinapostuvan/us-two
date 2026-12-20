// Reminders: notifications the day before an event, sent by the Supabase function "daily-reminders".
// This file turns them on or off for this phone. The public key below is meant to be public;
// its private partner lives only in Supabase (Edge Functions > Secrets).
import { sb } from './supa.js';

export const VAPID_PUBLIC = 'BI2tPx60ZAFT94NGVAYtDl4gOgB0ohBLD_i1wtXKVK66hQ3Ldc_6ukOD_Z72bQG2iDkY3NxcnAKKS8PAQszhLGk';
export const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const toBytes = b64 => {
  const raw = atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
};

/** Is this phone getting reminders right now? */
export async function remindersOn() {
  if (!pushSupported || Notification.permission !== 'granted') return false;
  const reg = await navigator.serviceWorker.ready;
  return !!(await reg.pushManager.getSubscription());
}

export async function turnOn() {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications are blocked for this app. Allow them in the phone settings, then try again.');
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription()
    || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(VAPID_PUBLIC) });
  const { endpoint, keys } = sub.toJSON();
  const { error } = await sb.from('push_subscriptions').upsert({ endpoint, p256dh: keys.p256dh, auth: keys.auth });
  if (error) throw error;
}

export async function turnOff() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe();
}

/** Ask Supabase to send a test notification to my phones. Returns how many got it. */
export async function sendTest() {
  const { data, error } = await sb.functions.invoke('daily-reminders', { body: { test: true } });
  if (error) throw error;
  return data?.sent ?? 0;
}
