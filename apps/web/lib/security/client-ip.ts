// Lấy IP thật của người dùng để giới hạn tần suất theo IP (Tab 2 "Giới hạn tần suất", T-049).
// Route Handler không thấy địa chỉ socket, chỉ thấy header. Vì vậy chỉ tin header do proxy của mình
// thêm vào, không tin phần tử đầu X-Forwarded-For mà client tự gửi.
import { BlockList, isIP } from "node:net";

import { ConfigError, readOrigin } from "@ud-nexus/core";

import { LOCAL_HOSTNAMES } from "@/lib/local-hostnames";

/** WEB_ORIGIN mặc định khi chưa đặt, giống lib/auth/config.ts. */
const DEV_WEB_ORIGIN = "http://localhost:3000";

/**
 * - `direct`: không có proxy (máy cá nhân, Compose cục bộ). Next tự đặt X-Forwarded-For bằng địa chỉ
 *   socket khi request chưa có header này; lấy phần tử cuối. Client tự gửi header thì giả được, nên
 *   chỉ cho phép khi WEB_ORIGIN là localhost.
 * - `cloudflare`: sau Cloudflare Tunnel (staging), đọc CF-Connecting-IP.
 * - `forwarded`: sau reverse proxy nội bộ (OpenResty của ĐHĐN), đi từ cuối X-Forwarded-For, bỏ các hop
 *   thuộc TRUSTED_PROXY_IPS, hop đầu tiên không tin cậy là IP người dùng.
 */
export type ClientIpSource =
  | { readonly kind: "direct" }
  | { readonly kind: "cloudflare" }
  | { readonly kind: "forwarded"; readonly trustedProxies: BlockList };

const IPV4_MAPPED_PREFIX = "::ffff:";

/** Đọc CLIENT_IP_SOURCE và TRUSTED_PROXY_IPS; giá trị sai thì dừng với hướng dẫn. */
export function readClientIpSource(
  env: Readonly<Record<string, string | undefined>>,
): ClientIpSource {
  const raw = env.CLIENT_IP_SOURCE?.trim().toLowerCase() ?? "";
  switch (raw) {
    case "":
    case "direct":
      assertDirectIsLocal(env);
      return { kind: "direct" };
    case "cloudflare":
      return { kind: "cloudflare" };
    case "forwarded":
      return { kind: "forwarded", trustedProxies: parseTrustedProxies(env.TRUSTED_PROXY_IPS) };
    default:
      throw new ConfigError(
        "CLIENT_IP_SOURCE không hợp lệ.",
        'Đặt CLIENT_IP_SOURCE là "direct", "cloudflare" hoặc "forwarded".',
      );
  }
}

/**
 * Ở `direct`, Next chỉ đặt X-Forwarded-For khi request chưa có, nên client tự gửi header là đổi được
 * IP dùng để đếm. Chỉ chấp nhận khi WEB_ORIGIN là localhost (Compose chỉ mở cổng trên 127.0.0.1);
 * web công khai phải khai báo proxy (`cloudflare` hoặc `forwarded`), giống giới hạn của đăng nhập giả lập.
 */
function assertDirectIsLocal(env: Readonly<Record<string, string | undefined>>): void {
  const webOrigin = readOrigin(env, "WEB_ORIGIN", DEV_WEB_ORIGIN);
  if (LOCAL_HOSTNAMES.has(new URL(webOrigin).hostname)) return;
  throw new ConfigError(
    "CLIENT_IP_SOURCE=direct chỉ dùng khi WEB_ORIGIN là localhost.",
    'Web công khai phải chạy sau proxy: đặt CLIENT_IP_SOURCE="cloudflare" (Cloudflare Tunnel) hoặc "forwarded" cùng TRUSTED_PROXY_IPS.',
  );
}

function parseTrustedProxies(raw: string | undefined): BlockList {
  const entries = (raw ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  if (entries.length === 0) {
    throw new ConfigError(
      "Thiếu TRUSTED_PROXY_IPS khi CLIENT_IP_SOURCE=forwarded.",
      'Đặt TRUSTED_PROXY_IPS là danh sách IP hoặc dải CIDR của proxy, cách nhau bằng dấu phẩy, ví dụ "10.0.0.5,172.16.0.0/12".',
    );
  }
  const list = new BlockList();
  for (const entry of entries) addTrustedEntry(list, entry);
  return list;
}

/** Độ dài prefix CIDR chỉ gồm chữ số; kiểm trước khi đổi sang số vì Number("") là 0 (thành /0). */
const CIDR_PREFIX = /^\d{1,3}$/;

function addTrustedEntry(list: BlockList, entry: string): void {
  const parts = entry.split("/");
  const [address = "", prefixText] = parts;
  const family = isIP(address);
  const maxPrefix = family === 4 ? 32 : 128;
  const isValidPrefix =
    prefixText === undefined || (CIDR_PREFIX.test(prefixText) && Number(prefixText) <= maxPrefix);
  const prefix = prefixText === undefined ? undefined : Number(prefixText);
  if (parts.length > 2 || family === 0 || !isValidPrefix) {
    throw new ConfigError(
      `TRUSTED_PROXY_IPS có mục không hợp lệ: "${entry}".`,
      "Mỗi mục là một IP (10.0.0.5) hoặc dải CIDR (172.16.0.0/12).",
    );
  }
  const type = family === 4 ? "ipv4" : "ipv6";
  if (prefix === undefined) list.addAddress(address, type);
  else list.addSubnet(address, prefix, type);
}

/** IP người dùng theo nguồn đã cấu hình; `null` khi header thiếu hoặc sai định dạng. */
export function resolveClientIp(headers: Headers, source: ClientIpSource): string | null {
  switch (source.kind) {
    case "cloudflare":
      return normalizeIp(headers.get("cf-connecting-ip"));
    case "direct":
      return normalizeIp(forwardedHops(headers).at(-1));
    case "forwarded":
      return firstUntrustedHop(forwardedHops(headers), source.trustedProxies);
  }
}

function forwardedHops(headers: Headers): string[] {
  return (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter((hop) => hop !== "");
}

function firstUntrustedHop(hops: readonly string[], trusted: BlockList): string | null {
  for (let index = hops.length - 1; index >= 0; index -= 1) {
    const address = normalizeIp(hops[index]);
    // Hop sai định dạng thì không biết ai đã ghi nó, dừng thay vì đọc tiếp phần client có thể giả.
    if (address === null) return null;
    if (!trusted.check(address, isIP(address) === 4 ? "ipv4" : "ipv6")) return address;
  }
  return null;
}

function normalizeIp(raw: string | null | undefined): string | null {
  const lower = raw?.trim().toLowerCase() ?? "";
  const unmapped = lower.startsWith(IPV4_MAPPED_PREFIX)
    ? lower.slice(IPV4_MAPPED_PREFIX.length)
    : lower;
  if (isIP(unmapped) !== 0) return unmapped;
  return isIP(lower) !== 0 ? lower : null;
}
