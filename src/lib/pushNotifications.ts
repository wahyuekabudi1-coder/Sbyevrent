/**
 * Optional Web Push Notification Architecture for Surabaya EV Rent
 *
 * Security & Consent Rules:
 * - NEVER requests Notification permission automatically on page load.
 * - NEVER simulates fake push notifications when a real VAPID server key is not configured.
 * - Activates only when an administrator configures VITE_VAPID_PUBLIC_KEY and a customer explicitly opts in.
 */

export type PushPermissionState = NotificationPermission | 'unsupported';

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getVapidPublicKey(): string {
  const key = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) || '';
  return key.trim();
}

export function isPushConfigured(): boolean {
  return isPushSupported() && getVapidPublicKey().length > 20;
}

export function getPushPermissionState(): PushPermissionState {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export async function subscribeUserToPush(): Promise<
  | { ok: true; subscription: PushSubscriptionJSON }
  | { ok: false; reason: 'unsupported' | 'unconfigured' | 'denied' | 'error'; message: string }
> {
  if (!isPushSupported()) {
    return {
      ok: false,
      reason: 'unsupported',
      message: 'Browser atau perangkat ini belum mendukung Web Push Notification.',
    };
  }

  const vapidKey = getVapidPublicKey();
  if (!vapidKey) {
    return {
      ok: false,
      reason: 'unconfigured',
      message: 'Layanan Web Push belum diaktifkan pada server.',
    };
  }

  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return {
        ok: false,
        reason: 'denied',
        message: 'Izin notifikasi tidak diberikan oleh pengguna.',
      };
    }

    const registration = await navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    const subscription =
      existing ||
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      }));

    return { ok: true, subscription: subscription.toJSON() };
  } catch (err: any) {
    return {
      ok: false,
      reason: 'error',
      message: err?.message || 'Gagal mendaftarkan perangkat untuk notifikasi push.',
    };
  }
}

export async function unsubscribeUserFromPush(): Promise<boolean> {
  try {
    const existing = await getExistingPushSubscription();
    if (!existing) return true;
    return await existing.unsubscribe();
  } catch {
    return false;
  }
}
