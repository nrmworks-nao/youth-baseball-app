const CACHE_NAME = "yb-hub-v1";
const OFFLINE_URL = "/offline.html";

// インストール時にオフラインページをキャッシュ
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.add(OFFLINE_URL))
  );
  self.skipWaiting();
});

// アクティベート時に古いキャッシュを削除
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// フェッチ時にネットワーク優先、失敗時はオフラインページ
self.addEventListener("fetch", (event) => {
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).catch(() =>
        caches.match(OFFLINE_URL).then((response) => response)
      )
    );
  }
});

// ============================================================
// Web Push 通知
// ============================================================

// 通知タップ時の遷移先。同一オリジンのパスのみ許可し、それ以外はホームへ
function resolveNotificationUrl(url) {
  if (typeof url !== "string" || url === "") return "/home";
  try {
    const parsed = new URL(url, self.location.origin);
    return parsed.origin === self.location.origin ? parsed.href : "/home";
  } catch {
    return "/home";
  }
}

// プッシュ受信: サーバー（/api/push/send）からの JSON ペイロードを通知として表示する
self.addEventListener("push", (event) => {
  if (!event.data) return;

  let data = {};
  try {
    data = event.data.json();
  } catch {
    data = { body: event.data.text() };
  }

  const title = data.title || "通知";
  const options = {
    body: data.body || "",
    icon: "/icons/icon-192x192.png",
    badge: "/icons/icon-192x192.png",
    data: {
      url: resolveNotificationUrl(data.url),
    },
    // 同じ tag の通知は上書きする（同じ連絡・イベントの更新が積み上がらないようにする）
    tag: data.tag || "default",
    renotify: true,
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// 通知タップ時: 開いているタブがあればそこで遷移してフォーカス、なければ新しいタブを開く
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = resolveNotificationUrl(event.notification.data && event.notification.data.url);

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (windowClients) => {
        const target = windowClients.find((client) =>
          client.url.startsWith(self.location.origin)
        );
        if (target) {
          try {
            const focused = await target.focus();
            if (focused && "navigate" in focused) {
              await focused.navigate(url);
            }
            return;
          } catch {
            // このワーカーの管理外のタブなど navigate できない場合は新しいタブで開く
          }
        }
        return self.clients.openWindow(url);
      })
  );
});
