/**
 * Web Push 購読のクライアント側ヘルパー
 *
 * - 購読（PushSubscription）はブラウザごとに 1 つ。/api/push/subscribe に登録して
 *   push_subscriptions（user_id / team_id / endpoint / 鍵）に upsert する。
 * - VAPID 公開鍵は NEXT_PUBLIC_VAPID_PUBLIC_KEY。未設定の環境ではプッシュ通知を無効にする。
 * - iOS Safari はホーム画面に追加した PWA でのみ Notification / PushManager が使える。
 *   非対応環境では isPushSupported() が false になり、各関数は何もしない。
 */

import { callApi } from "@/lib/supabase/api-client";

/** この環境で Web Push が使えるか（Service Worker・PushManager・Notification が揃っている） */
export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** 通知の許可状態（非対応環境では null） */
export function getPushPermission(): NotificationPermission | null {
  return isPushSupported() ? Notification.permission : null;
}

/** VAPID 公開鍵（URL-safe Base64）を applicationServerKey 用のバイト列に変換する（Web Push の定番ヘルパー） */
export function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const output = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; i++) {
    output[i] = rawData.charCodeAt(i);
  }
  return output;
}

/** 登録済みの Service Worker を取得する（未登録なら登録してから待つ） */
async function getServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  if (!existing) {
    await navigator.serviceWorker.register("/sw.js");
  }
  return navigator.serviceWorker.ready;
}

/** 購読情報をサーバー（push_subscriptions）に登録する。チーム切替時は同じ endpoint を現在のチームに付け替える */
async function registerSubscription(subscription: PushSubscription, teamId: string): Promise<void> {
  const json = subscription.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!json.endpoint || !p256dh || !auth) return;
  await callApi(
    "/api/push/subscribe",
    "POST",
    { endpoint: json.endpoint, keys: { p256dh, auth }, teamId },
    "プッシュ通知の登録に失敗しました"
  );
}

/**
 * プッシュ通知を購読し、サーバーに登録する（通知の許可は取得済みであること）
 * @returns 登録できたら true。VAPID 公開鍵が未設定なら false
 */
export async function subscribePush(
  registration: ServiceWorkerRegistration,
  teamId: string
): Promise<boolean> {
  const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!vapidKey) return false;

  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    }));
  await registerSubscription(subscription, teamId);
  return true;
}

/**
 * 通知が許可済みの端末で、購読をサーバーと同期する（未許可・非対応なら何もしない）
 * ログイン後の画面表示時とチーム切替時に呼び、購読の team_id を現在のチームに合わせる
 */
export async function syncPushSubscription(teamId: string): Promise<void> {
  if (!isPushSupported() || Notification.permission !== "granted") return;
  const registration = await getServiceWorkerRegistration();
  await subscribePush(registration, teamId);
}

/**
 * 通知の許可をユーザーに求め、許可されたら購読してサーバーに登録する
 * @returns ユーザーの選択結果（非対応環境では "denied"）
 */
export async function requestPushPermission(teamId: string): Promise<NotificationPermission> {
  if (!isPushSupported()) return "denied";
  const permission = await Notification.requestPermission();
  if (permission === "granted") {
    const registration = await getServiceWorkerRegistration();
    await subscribePush(registration, teamId);
  }
  return permission;
}

/** この端末の購読を解除し、サーバーからも削除する */
export async function unsubscribePush(): Promise<void> {
  if (!isPushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();
  await callApi(
    "/api/push/unsubscribe",
    "POST",
    { endpoint },
    "プッシュ通知の解除に失敗しました"
  );
}
