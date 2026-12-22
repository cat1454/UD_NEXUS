// Gửi Web Push (N12, T-085): đọc khóa VAPID từ môi trường và gửi một thông báo tới một thiết bị.
import { createECDH } from "node:crypto";

import { ConfigError, isPushServiceEndpoint, type PushMessage } from "@ud-nexus/core";
import { generateRequestDetails } from "web-push";

const REQUEST_TIMEOUT_MS = 5_000;
/** Thiết bị tắt mạng quá thời gian này thì bỏ: nhắc phiên hay hạn nộp cũ không còn ích. */
const MESSAGE_TTL_SECONDS = 24 * 60 * 60;
const TOO_MANY_REQUESTS = 429;
const SERVER_ERROR = 500;
const GONE_STATUSES: readonly number[] = [404, 410];

export interface VapidConfig {
  readonly publicKey: string;
  readonly privateKey: string;
  /** `mailto:` hoặc `https:` để dịch vụ push liên hệ khi có sự cố. */
  readonly subject: string;
}

export interface PushTarget {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly authSecret: string;
}

/**
 * - SENT: dịch vụ push đã nhận.
 * - GONE: đăng ký hết hiệu lực, cần xóa.
 * - REJECTED: bị từ chối hẳn (khóa sai, gói sai), gửi lại cũng không được.
 * - UNAVAILABLE: lỗi tạm thời, có thể thử lại.
 */
export type PushResult = "SENT" | "GONE" | "REJECTED" | "UNAVAILABLE";
export type PushSender = (target: PushTarget, message: PushMessage) => Promise<PushResult>;

/**
 * Đọc `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Bỏ trống cả ba thì tắt Web Push (trả
 * `undefined`) và người dùng nhận email; đặt thiếu hoặc sai thì dừng lúc khởi động.
 */
export function readVapidConfig(
  env: Readonly<Record<string, string | undefined>>,
): VapidConfig | undefined {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKey = env.VAPID_PRIVATE_KEY?.trim() ?? "";
  const subject = env.VAPID_SUBJECT?.trim() ?? "";
  if (publicKey === "" && privateKey === "" && subject === "") return undefined;
  if (publicKey === "" || privateKey === "" || subject === "") {
    throw new ConfigError(
      "Cấu hình Web Push thiếu biến.",
      "Đặt đủ VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT hoặc bỏ trống cả ba.",
    );
  }
  if (!isKeyPair(publicKey, privateKey)) {
    throw new ConfigError(
      "VAPID_PUBLIC_KEY và VAPID_PRIVATE_KEY không phải một cặp khóa.",
      "Sinh lại cả cặp bằng: pnpm --filter @ud-nexus/worker exec web-push generate-vapid-keys",
    );
  }
  if (!isValidSubject(subject)) {
    throw new ConfigError(
      "VAPID_SUBJECT không hợp lệ.",
      "Dùng địa chỉ mailto:... hoặc https://... để dịch vụ push liên hệ.",
    );
  }
  return { publicKey, privateKey, subject };
}

function isKeyPair(publicKey: string, privateKey: string): boolean {
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(Buffer.from(privateKey, "base64url"));
    return ecdh.getPublicKey("base64url") === publicKey;
  } catch {
    // Khóa riêng sai định dạng; không đưa lỗi gốc ra ngoài vì có thể nhắc tới khóa.
    return false;
  }
}

function isValidSubject(subject: string): boolean {
  if (!URL.canParse(subject)) return false;
  return ["mailto:", "https:"].includes(new URL(subject).protocol);
}

export function createWebPushSender(vapid: VapidConfig, fetchFn: typeof fetch = fetch): PushSender {
  return async (target, message) => {
    // Kiểm lại lúc gửi: CSDL có thể còn địa chỉ lưu từ danh sách máy chủ cũ.
    if (!isPushServiceEndpoint(target.endpoint)) return "REJECTED";
    let request: ReturnType<typeof generateRequestDetails>;
    try {
      request = generateRequestDetails(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.authSecret } },
        JSON.stringify(message),
        {
          vapidDetails: { ...vapid },
          TTL: MESSAGE_TTL_SECONDS,
          // Dịch vụ push giữ một bản cho mỗi topic khi thiết bị tắt mạng (tối đa 32 ký tự base64url).
          topic: message.tag.replaceAll("-", ""),
          urgency: "normal",
        },
      );
    } catch {
      // Khóa của thiết bị không mã hóa được (ví dụ điểm không nằm trên đường cong).
      return "REJECTED";
    }
    return post(request, fetchFn);
  };
}

async function post(
  request: ReturnType<typeof generateRequestDetails>,
  fetchFn: typeof fetch,
): Promise<PushResult> {
  // fetch tự tính Content-Length từ thân yêu cầu.
  const headers = Object.entries(request.headers)
    .filter(([name]) => name.toLowerCase() !== "content-length")
    .map(([name, value]): [string, string] => [name, String(value)]);
  try {
    const response = await fetchFn(request.endpoint, {
      method: request.method,
      headers,
      body: new Uint8Array(request.body),
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    await response.body?.cancel();
    return classify(response);
  } catch {
    // Lỗi mạng hoặc quá thời hạn. Lỗi gốc chứa endpoint nên không chuyển ra ngoài.
    return "UNAVAILABLE";
  }
}

function classify(response: Response): PushResult {
  if (response.ok) return "SENT";
  if (GONE_STATUSES.includes(response.status)) return "GONE";
  if (response.status === TOO_MANY_REQUESTS || response.status >= SERVER_ERROR) {
    return "UNAVAILABLE";
  }
  return "REJECTED";
}
