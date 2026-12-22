import { afterEach, describe, expect, it, vi } from "vitest";

import {
  decodePublicKey,
  disablePushBeforeLogout,
  enablePush,
  resolvePushState,
  syncPush,
  usesPublicKey,
} from "./client";

const KEY = "AQID-_8"; // 01 02 03 fb ff
const bytes = (key: string) => decodePublicKey(key).buffer;

function fakeSubscription(key = KEY) {
  return {
    endpoint: "https://fcm.googleapis.com/fcm/send/x",
    options: { applicationServerKey: bytes(key) },
    toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/x" }),
    unsubscribe: vi.fn(() => Promise.resolve(true)),
  };
}

function stubBrowser(options: {
  permission?: NotificationPermission;
  existing?: ReturnType<typeof fakeSubscription>;
}) {
  const created = fakeSubscription();
  const pushManager = {
    getSubscription: () => Promise.resolve(options.existing ?? null),
    subscribe: vi.fn(() => Promise.resolve(created)),
  };
  const register = vi.fn(() => Promise.resolve());
  const permission = options.permission ?? "granted";
  const notification = { permission, requestPermission: () => Promise.resolve(permission) };
  vi.stubGlobal("window", { PushManager: class {}, Notification: notification });
  vi.stubGlobal("Notification", notification);
  vi.stubGlobal("navigator", {
    userAgent: "Chrome",
    maxTouchPoints: 0,
    serviceWorker: {
      register,
      ready: Promise.resolve({ pushManager }),
      getRegistration: () => Promise.resolve({ pushManager }),
    },
  });
  return { created, pushManager, register };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("resolvePushState", () => {
  const env = { hasPush: true, isIos: false, permission: "granted" as const };

  it("iOS mở trong tab cần cài trước, trình duyệt khác thì không hỗ trợ", () => {
    expect(resolvePushState({ ...env, hasPush: false, isIos: true }, false)).toBe(
      "install-required",
    );
    expect(resolvePushState({ ...env, hasPush: false }, false)).toBe("unsupported");
  });

  it("theo quyền và đăng ký hiện có", () => {
    expect(resolvePushState({ ...env, permission: "denied" }, true)).toBe("denied");
    expect(resolvePushState(env, true)).toBe("on");
    expect(resolvePushState(env, false)).toBe("off");
  });
});

describe("khóa VAPID", () => {
  it("giải mã base64url", () => {
    expect([...decodePublicKey(KEY)]).toEqual([1, 2, 3, 0xfb, 0xff]);
  });

  it("nhận ra đăng ký dùng khóa cũ", () => {
    const subscription = fakeSubscription() as unknown as PushSubscription;
    expect(usesPublicKey(subscription, KEY)).toBe(true);
    expect(usesPublicKey(subscription, "AQIDBAU")).toBe(false);
  });
});

describe("enablePush", () => {
  it("đăng ký service worker, đăng ký push rồi gửi lên máy chủ", async () => {
    const { created, register } = stubBrowser({});
    const send = vi.fn(() => Promise.resolve());

    expect(await enablePush(KEY, send)).toBe("on");
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/", updateViaCache: "none" });
    expect(send).toHaveBeenCalledWith("POST", created.toJSON());
  });

  it("bị từ chối quyền thì không đăng ký gì", async () => {
    const { register } = stubBrowser({ permission: "denied" });

    expect(await enablePush(KEY, vi.fn())).toBe("denied");
    expect(register).not.toHaveBeenCalled();
  });

  it("đăng ký theo khóa cũ thì hủy trước khi đăng ký lại", async () => {
    const existing = fakeSubscription("AQIDBAU");
    const { pushManager } = stubBrowser({ existing });

    await enablePush(KEY, () => Promise.resolve());

    expect(existing.unsubscribe).toHaveBeenCalledOnce();
    expect(pushManager.subscribe).toHaveBeenCalledOnce();
  });

  it("máy chủ không lưu được thì hủy đăng ký ở trình duyệt", async () => {
    const { created } = stubBrowser({});

    await expect(enablePush(KEY, () => Promise.reject(new Error("409")))).rejects.toThrow("409");
    expect(created.unsubscribe).toHaveBeenCalledOnce();
  });
});

describe("syncPush", () => {
  it("đang đăng ký thì gửi lại lên máy chủ; khóa cũ coi như chưa bật", async () => {
    stubBrowser({ existing: fakeSubscription() });
    const send = vi.fn(() => Promise.resolve());

    expect(await syncPush(KEY, send)).toBe("on");
    expect(send).toHaveBeenCalledOnce();
    expect(await syncPush("AQIDBAU", send)).toBe("off");
    expect(send).toHaveBeenCalledOnce();
  });
});

describe("disablePushBeforeLogout", () => {
  it("hủy ở trình duyệt và xóa trên máy chủ", async () => {
    const existing = fakeSubscription();
    stubBrowser({ existing });
    const fetchFn = vi.fn((..._args: Parameters<typeof fetch>) =>
      Promise.resolve(new Response(null, { status: 204 })),
    );
    vi.stubGlobal("fetch", fetchFn);

    await disablePushBeforeLogout("csrf");

    expect(existing.unsubscribe).toHaveBeenCalledOnce();
    expect(fetchFn.mock.calls[0]?.[1]).toMatchObject({
      method: "DELETE",
      body: JSON.stringify({ endpoint: existing.endpoint }),
    });
  });

  it("lỗi hoặc treo không chặn đăng xuất", async () => {
    stubBrowser({ existing: fakeSubscription() });
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("mất mạng")));
    await expect(disablePushBeforeLogout("csrf")).resolves.toBeUndefined();

    vi.useFakeTimers();
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    const pending = disablePushBeforeLogout("csrf");
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(pending).resolves.toBeUndefined();
  });

  it("trình duyệt không có Web Push thì bỏ qua", async () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { userAgent: "x", maxTouchPoints: 0 });
    await expect(disablePushBeforeLogout("csrf")).resolves.toBeUndefined();
  });
});
