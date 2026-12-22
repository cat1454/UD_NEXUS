// Đăng ký và hủy Web Push phía trình duyệt (N12, T-130), gọi API-76. Không chứa giao diện.
const SERVICE_WORKER_URL = "/sw.js";
export const PUSH_SUBSCRIPTIONS_URL = "/api/v1/me/push-subscriptions";

/**
 * - `off`: chưa đăng ký trên thiết bị này.
 * - `on`: thiết bị đang đăng ký.
 * - `denied`: người dùng đã chặn thông báo trong trình duyệt.
 * - `install-required`: iOS/iPadOS mở bằng tab trình duyệt, phải cài lên màn hình chính trước.
 * - `unsupported`: trình duyệt không có Web Push.
 */
export type PushState = "off" | "on" | "denied" | "install-required" | "unsupported";

export interface PushEnvironment {
  readonly hasPush: boolean;
  readonly isIos: boolean;
  readonly permission: NotificationPermission;
}

export function readPushEnvironment(): PushEnvironment {
  // iPadOS tự nhận là máy Mac nhưng có màn hình cảm ứng.
  const isIos =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
  const hasPush =
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  return { hasPush, isIos, permission: hasPush ? Notification.permission : "default" };
}

export function resolvePushState(env: PushEnvironment, isSubscribed: boolean): PushState {
  // iOS chỉ có PushManager khi trang mở từ biểu tượng đã cài.
  if (!env.hasPush) return env.isIos ? "install-required" : "unsupported";
  if (env.permission === "denied") return "denied";
  return isSubscribed && env.permission === "granted" ? "on" : "off";
}

/** Khóa VAPID (base64url) sang dạng `applicationServerKey`. */
export function decodePublicKey(publicKey: string): Uint8Array<ArrayBuffer> {
  const base64 = publicKey.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

/** Đăng ký cũ có thể gắn với khóa VAPID trước đó; dịch vụ push sẽ từ chối nên phải đăng ký lại. */
export function usesPublicKey(subscription: PushSubscription, publicKey: string): boolean {
  const current = subscription.options.applicationServerKey;
  if (!current) return false;
  const expected = decodePublicKey(publicKey);
  const actual = new Uint8Array(current);
  return actual.length === expected.length && actual.every((byte, i) => byte === expected[i]);
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!readPushEnvironment().hasPush) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

type SendToApi = (method: "POST" | "DELETE", body: unknown) => Promise<void>;

/** Trạng thái của thiết bị. Đang đăng ký thì gửi lại lên máy chủ, vì máy chủ có thể đã bỏ dòng cũ. */
export async function syncPush(publicKey: string, send: SendToApi): Promise<PushState> {
  const env = readPushEnvironment();
  const subscription = await currentSubscription();
  const isSubscribed = subscription !== null && usesPublicKey(subscription, publicKey);
  const state = resolvePushState(env, isSubscribed);
  if (state === "on" && subscription) await send("POST", subscription.toJSON());
  return state;
}

/** Gọi trực tiếp trong sự kiện bấm nút: iOS chỉ cho hỏi quyền từ thao tác của người dùng. */
export async function enablePush(publicKey: string, send: SendToApi): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";

  await navigator.serviceWorker.register(SERVICE_WORKER_URL, {
    scope: "/",
    updateViaCache: "none",
  });
  const { pushManager } = await navigator.serviceWorker.ready;
  const existing = await pushManager.getSubscription();
  if (existing && !usesPublicKey(existing, publicKey)) await existing.unsubscribe();
  const subscription = await pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: decodePublicKey(publicKey),
  });
  try {
    await send("POST", subscription.toJSON());
  } catch (error) {
    // Máy chủ chưa lưu thì bỏ cả ở trình duyệt, để nút không báo nhầm là đang bật.
    await subscription.unsubscribe();
    throw error;
  }
  return "on";
}

/** Hủy ở trình duyệt trước: dù API lỗi thì thiết bị cũng ngừng nhận, Worker sẽ dọn dòng còn lại. */
export async function disablePush(send: SendToApi): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await subscription.unsubscribe();
  await send("DELETE", { endpoint: subscription.endpoint });
}

const LOGOUT_TIMEOUT_MS = 2_000;

/**
 * Gọi trước khi đăng xuất, để thiết bị dùng chung không tiếp tục nhận thông báo của tài khoản cũ.
 * Lỗi hoặc chậm không chặn việc đăng xuất.
 */
export async function disablePushBeforeLogout(csrfToken: string | null): Promise<void> {
  const send: SendToApi = async (method, body) => {
    if (csrfToken === null) return;
    await fetch(PUSH_SUBSCRIPTIONS_URL, {
      method,
      headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
      body: JSON.stringify(body),
    });
  };
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, LOGOUT_TIMEOUT_MS));
  await Promise.race([disablePush(send).catch(() => undefined), timeout]);
}
