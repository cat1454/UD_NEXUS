// Service worker chỉ phục vụ Web Push (N12, T-130).
// Cố ý không có trình xử lý "fetch" và không dùng Cache Storage: trang có dữ liệu đăng nhập luôn tải từ
// máy chủ, không để lại bản sao trên thiết bị dùng chung.

const DEFAULT_TITLE = "UD_NEXUS";
const DEFAULT_PATH = "/notifications";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

/** Chỉ mở đường dẫn trong ứng dụng, dù nội dung push có gì. */
function internalUrl(path) {
  const fallback = new URL(DEFAULT_PATH, self.location.origin);
  if (typeof path !== "string" || !path.startsWith("/")) return fallback.href;
  try {
    const url = new URL(path, self.location.origin);
    return url.origin === self.location.origin ? url.href : fallback.href;
  } catch {
    return fallback.href;
  }
}

function readMessage(data) {
  try {
    const value = data?.json();
    return typeof value === "object" && value !== null ? value : {};
  } catch {
    return {};
  }
}

// Trình duyệt bắt buộc mỗi lượt push phải hiện một thông báo, nên dữ liệu hỏng vẫn hiện thông báo chung.
self.addEventListener("push", (event) => {
  const message = readMessage(event.data);
  const title = typeof message.title === "string" ? message.title : DEFAULT_TITLE;
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof message.body === "string" ? message.body : undefined,
      // Cùng sự kiện thì thay thông báo cũ (PushMessage.tag trong packages/core).
      tag: typeof message.tag === "string" ? message.tag : undefined,
      icon: "/icons/icon-192.png",
      lang: "vi",
      data: { url: internalUrl(message.linkPath) },
    }),
  );
});

async function openUrl(url) {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const opened = windows.find((client) => client.url === url);
  if (opened) return opened.focus();
  // Mở cửa sổ mới thay vì chuyển trang đang mở, để không làm mất biểu mẫu đang điền.
  return self.clients.openWindow(url);
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openUrl(event.notification.data.url));
});
