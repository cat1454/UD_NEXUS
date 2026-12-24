// Quy tắc thuần kiểm tra liên kết bài nộp và phòng chống SSRF (N08, QT8, T-057).
// Không import node:*, Next.js hay Prisma để @ud-nexus/core chạy thuần và tái sử dụng cho Web (T-058) + Worker (T-088).
import { ApiError } from "../api/errors";

import {
  SUBMISSION_LINK_CHECK_STATUSES,
  SUBMISSION_LINK_URL_MAX_LENGTH,
  type SubmissionLinkCheckStatus,
} from "./constants";
import { classifyIpAddress, type IpAddressFamily } from "./ip-range";

export {
  SUBMISSION_LINK_CHECK_STATUSES,
  SUBMISSION_LINK_URL_MAX_LENGTH,
  type SubmissionLinkCheckStatus,
};

/** Danh sách tên miền mặc định theo QT8 / N08 (`drive.google.com`, `docs.google.com`, `figma.com`, `github.com`). */
export const DEFAULT_ALLOWED_LINK_HOSTS = [
  "drive.google.com",
  "docs.google.com",
  "figma.com",
  "www.figma.com",
  "github.com",
  "www.github.com",
] as const;

export const SUBMISSION_LINK_MAX_HOST_LENGTH = 255;
/** Giới hạn thời gian chờ theo QT8: 5 giây. */
export const SUBMISSION_LINK_TIMEOUT_MS = 5_000;
/** Giới hạn số bước chuyển hướng tối đa theo QT8: 3 bước. */
export const SUBMISSION_LINK_MAX_REDIRECTS = 3;
/** Giới hạn dung lượng đọc phản hồi tối đa theo QT8: 1 MB. */
export const SUBMISSION_LINK_MAX_BYTES = 1_048_576;

export type SubmissionLinkFailureReason =
  | "INSECURE_PROTOCOL"
  | "INVALID_URL"
  | "USERINFO_NOT_ALLOWED"
  | "PORT_NOT_ALLOWED"
  | "IP_HOST_NOT_ALLOWED"
  | "DOMAIN_NOT_ALLOWED"
  | "REDIRECT_DOMAIN_NOT_ALLOWED"
  | "TOO_MANY_REDIRECTS"
  | "REDIRECT_LOOP"
  | "INVALID_REDIRECT"
  | "SSRF_IP_BLOCKED"
  | "DNS_NOT_FOUND"
  | "DNS_TIMEOUT"
  | "REQUEST_TIMEOUT"
  | "NETWORK_ERROR"
  | "TLS_ERROR"
  | "GOOGLE_LOGIN_REQUIRED"
  | "GOOGLE_ACCESS_DENIED"
  | "LOGIN_REQUIRED"
  | "HTTP_ACCESS_DENIED"
  | "HTTP_ACCESS_UNCONFIRMED"
  | "BOT_PROTECTION_BLOCKED"
  | "HTTP_NOT_FOUND"
  | "UPSTREAM_RATE_LIMITED"
  | "HTTP_SERVER_ERROR"
  | "HTTP_CLIENT_ERROR"
  | "RESPONSE_TRUNCATED";

export interface ValidateLinkUrlOptions {
  /** Danh sách tên miền thay thế danh sách mặc định (dùng khi kiểm thử hoặc cấu hình riêng). */
  readonly allowedHosts?: readonly string[];
  /** Danh sách tên miền bổ sung thêm vào `DEFAULT_ALLOWED_LINK_HOSTS`. */
  readonly additionalAllowedHosts?: readonly string[];
}

export type SubmissionLinkUrlValidationResult =
  | {
      readonly ok: true;
      readonly normalizedUrl: string;
      readonly host: string;
    }
  | {
      readonly ok: false;
      readonly checkStatus: "BLOCKED_DOMAIN";
      readonly failureReason: SubmissionLinkFailureReason;
      readonly host: string;
    };

export interface DnsResolvedAddress {
  readonly address: string;
  readonly family?: IpAddressFamily;
}

export interface LinkTransportRequest {
  readonly url: string;
  readonly host: string;
  readonly pinnedIp: string;
  readonly family: IpAddressFamily;
  readonly timeoutMs: number;
  readonly maxBytes: number;
  readonly signal: AbortSignal;
}

export interface LinkTransportResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly bodyText: string;
  readonly truncated: boolean;
}

export interface LinkCheckTransport {
  resolveDns(hostname: string, signal: AbortSignal): Promise<readonly DnsResolvedAddress[]>;
  request(input: LinkTransportRequest): Promise<LinkTransportResponse>;
}

/** Mã lỗi an toàn do lớp transport ném ra để không làm lộ thông tin mạng nội bộ. */
export class LinkCheckTransportError extends Error {
  readonly reason:
    | "DNS_NOT_FOUND"
    | "DNS_TIMEOUT"
    | "REQUEST_TIMEOUT"
    | "TLS_ERROR"
    | "SSRF_IP_BLOCKED"
    | "NETWORK_ERROR";

  constructor(
    reason:
      | "DNS_NOT_FOUND"
      | "DNS_TIMEOUT"
      | "REQUEST_TIMEOUT"
      | "TLS_ERROR"
      | "SSRF_IP_BLOCKED"
      | "NETWORK_ERROR",
    message: string,
  ) {
    super(message);
    this.name = "LinkCheckTransportError";
    this.reason = reason;
  }
}

export interface VerifySubmissionLinkOptions extends ValidateLinkUrlOptions {
  readonly timeoutMs?: number;
  readonly maxRedirects?: number;
  readonly maxBytes?: number;
  readonly now?: () => Date;
}

export interface SubmissionLinkVerificationResult {
  readonly ok: boolean;
  readonly checkStatus: Exclude<SubmissionLinkCheckStatus, "PENDING">;
  readonly failureReason: SubmissionLinkFailureReason | null;
  readonly normalizedUrl: string | null;
  readonly host: string;
  readonly finalUrl: string | null;
  readonly redirectCount: number;
  readonly checkedAt: Date;
}

const ENCODED_CONTROL_CHARS_RE = /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i;

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}
const WHITESPACE_RE = /\s/;
const NUMERIC_OR_HEX_IPV4_RE = /^(?:0x[0-9a-f]+|0[0-7]*|\d+)$/i;
const OBFUSCATED_IPV4_PARTS_RE = /^(?:(?:0x[0-9a-f]+|\d+)\.){1,3}(?:0x[0-9a-f]+|\d+)$/i;

function isIpLikeHostname(hostname: string): boolean {
  if (hostname.startsWith("[") || hostname.endsWith("]") || hostname.includes(":")) return true;
  if (classifyIpAddress(hostname).family !== null) return true;
  if (NUMERIC_OR_HEX_IPV4_RE.test(hostname) || OBFUSCATED_IPV4_PARTS_RE.test(hostname)) return true;
  return false;
}

function normalizeAllowedHostEntry(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (
    trimmed === "" ||
    trimmed.includes("*") ||
    trimmed.includes("/") ||
    trimmed.includes(":") ||
    trimmed.includes("@") ||
    trimmed.includes("\\") ||
    trimmed.endsWith(".") ||
    /[\s?#%]/.test(trimmed)
  ) {
    return null;
  }
  try {
    const parsed = new URL(`https://${trimmed}`);
    if (parsed.pathname !== "/" || parsed.search !== "" || parsed.hash !== "") return null;
    const canonical = parsed.hostname.toLowerCase();
    if (
      canonical === "" ||
      canonical.length > SUBMISSION_LINK_MAX_HOST_LENGTH ||
      canonical.endsWith(".") ||
      canonical === "localhost" ||
      canonical.endsWith(".localhost") ||
      canonical.endsWith(".local") ||
      canonical.endsWith(".internal") ||
      isIpLikeHostname(canonical)
    ) {
      return null;
    }
    return canonical;
  } catch {
    return null;
  }
}

/** Chuẩn hóa danh sách domain từ chuỗi cấu hình phân tách bằng dấu phẩy. */
export function parseAllowedLinkHosts(raw: string | undefined): string[] {
  if (raw === undefined || raw.trim() === "") return [];
  const hosts: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(",")) {
    const normalized = normalizeAllowedHostEntry(part);
    if (normalized !== null && !seen.has(normalized)) {
      seen.add(normalized);
      hosts.push(normalized);
    }
  }
  return hosts;
}

/** Gộp danh sách domain mặc định với cấu hình bổ sung từ người gọi. */
export function resolveAllowedLinkHosts(options: ValidateLinkUrlOptions = {}): ReadonlySet<string> {
  const base = options.allowedHosts ?? DEFAULT_ALLOWED_LINK_HOSTS;
  const combined = [...base, ...(options.additionalAllowedHosts ?? [])];
  const result = new Set<string>();
  for (const entry of combined) {
    const normalized = normalizeAllowedHostEntry(entry);
    if (normalized !== null) result.add(normalized);
  }
  return result;
}

/**
 * Kiểm tra cú pháp URL, giao thức HTTPS, userinfo, cổng, chống IP literal/giả mạo hostname
 * và đối chiếu danh sách tên miền cho phép theo QT8.
 */
export function validateSubmissionLinkUrl(
  rawUrl: string,
  options: ValidateLinkUrlOptions = {},
): SubmissionLinkUrlValidationResult {
  if (typeof rawUrl !== "string") {
    return { ok: false, checkStatus: "BLOCKED_DOMAIN", failureReason: "INVALID_URL", host: "" };
  }
  if (hasControlChar(rawUrl) || ENCODED_CONTROL_CHARS_RE.test(rawUrl)) {
    return { ok: false, checkStatus: "BLOCKED_DOMAIN", failureReason: "INVALID_URL", host: "" };
  }

  const trimmed = rawUrl.trim();
  if (
    trimmed === "" ||
    trimmed.length > SUBMISSION_LINK_URL_MAX_LENGTH ||
    WHITESPACE_RE.test(trimmed)
  ) {
    return { ok: false, checkStatus: "BLOCKED_DOMAIN", failureReason: "INVALID_URL", host: "" };
  }

  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):(\/\/)?(.*)$/.exec(trimmed);
  if (!schemeMatch) {
    return { ok: false, checkStatus: "BLOCKED_DOMAIN", failureReason: "INVALID_URL", host: "" };
  }
  const rawScheme = (schemeMatch[1] ?? "").toLowerCase();
  const hasDoubleSlash = schemeMatch[2] === "//";
  const restAfterScheme = schemeMatch[3] ?? "";

  if (rawScheme !== "https") {
    return {
      ok: false,
      checkStatus: "BLOCKED_DOMAIN",
      failureReason: "INSECURE_PROTOCOL",
      host: "",
    };
  }
  if (!hasDoubleSlash) {
    return { ok: false, checkStatus: "BLOCKED_DOMAIN", failureReason: "INVALID_URL", host: "" };
  }

  const authorityEndIdx = restAfterScheme.search(/[/?#]/);
  const rawAuthority =
    authorityEndIdx === -1 ? restAfterScheme : restAfterScheme.slice(0, authorityEndIdx);
  if (rawAuthority === "" || rawAuthority.includes("\\") || rawAuthority.includes("%")) {
    return { ok: false, checkStatus: "BLOCKED_DOMAIN", failureReason: "INVALID_URL", host: "" };
  }
  if (rawAuthority.includes("@")) {
    return {
      ok: false,
      checkStatus: "BLOCKED_DOMAIN",
      failureReason: "USERINFO_NOT_ALLOWED",
      host: "",
    };
  }

  // Từ chối dấu chấm kết thúc FQDN (`drive.google.com.`) hoặc nhãn trống (`..`).
  const hostPortSplit = rawAuthority.startsWith("[")
    ? rawAuthority
    : (rawAuthority.split(":")[0] ?? "");
  if (
    hostPortSplit.endsWith(".") ||
    hostPortSplit.startsWith(".") ||
    hostPortSplit.includes("..")
  ) {
    return { ok: false, checkStatus: "BLOCKED_DOMAIN", failureReason: "INVALID_URL", host: "" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, checkStatus: "BLOCKED_DOMAIN", failureReason: "INVALID_URL", host: "" };
  }

  if (parsed.protocol !== "https:") {
    return {
      ok: false,
      checkStatus: "BLOCKED_DOMAIN",
      failureReason: "INSECURE_PROTOCOL",
      host: "",
    };
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return {
      ok: false,
      checkStatus: "BLOCKED_DOMAIN",
      failureReason: "USERINFO_NOT_ALLOWED",
      host: parsed.hostname.toLowerCase().slice(0, SUBMISSION_LINK_MAX_HOST_LENGTH),
    };
  }
  if (parsed.port !== "" && parsed.port !== "443") {
    return {
      ok: false,
      checkStatus: "BLOCKED_DOMAIN",
      failureReason: "PORT_NOT_ALLOWED",
      host: parsed.hostname.toLowerCase().slice(0, SUBMISSION_LINK_MAX_HOST_LENGTH),
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "" ||
    host.length > SUBMISSION_LINK_MAX_HOST_LENGTH ||
    host.endsWith(".") ||
    host.includes("_")
  ) {
    return {
      ok: false,
      checkStatus: "BLOCKED_DOMAIN",
      failureReason: "INVALID_URL",
      host: host.slice(0, SUBMISSION_LINK_MAX_HOST_LENGTH),
    };
  }

  if (isIpLikeHostname(host)) {
    return {
      ok: false,
      checkStatus: "BLOCKED_DOMAIN",
      failureReason: "IP_HOST_NOT_ALLOWED",
      host,
    };
  }

  const allowedHosts = resolveAllowedLinkHosts(options);
  if (!allowedHosts.has(host)) {
    return {
      ok: false,
      checkStatus: "BLOCKED_DOMAIN",
      failureReason: "DOMAIN_NOT_ALLOWED",
      host,
    };
  }

  const normalizedUrl = parsed.toString();
  if (!normalizedUrl.startsWith("https://")) {
    return { ok: false, checkStatus: "BLOCKED_DOMAIN", failureReason: "INVALID_URL", host };
  }

  return { ok: true, normalizedUrl, host };
}

function isGoogleDocumentHost(host: string): boolean {
  return host === "drive.google.com" || host === "docs.google.com";
}

function isFigmaHost(host: string): boolean {
  return host === "figma.com" || host === "www.figma.com";
}

function isGoogleSignInRedirect(sourceHost: string, locationUrl: URL): boolean {
  if (!isGoogleDocumentHost(sourceHost)) return false;
  if (locationUrl.protocol !== "https:") return false;
  if (locationUrl.username !== "" || locationUrl.password !== "") return false;
  if (locationUrl.port !== "" && locationUrl.port !== "443") return false;
  return locationUrl.hostname.toLowerCase() === "accounts.google.com";
}

function isPlatformLoginUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  const path = url.pathname.toLowerCase();
  if (host === "github.com" || host === "www.github.com") {
    return path === "/login" || path.startsWith("/login/");
  }
  if (isFigmaHost(host)) {
    return path === "/login" || path.startsWith("/login/");
  }
  return false;
}

const NON_STRUCTURAL_HTML_RE =
  /<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi;
const HTML_TITLE_RE = /<title[^>]*>([\s\S]*?)<\/title>/i;

const GOOGLE_PRIVATE_EXACT_TITLES = new Set<string>([
  "sign in - google accounts",
  "đăng nhập - tài khoản google",
  "google drive - access denied",
  "google docs - access denied",
  "you need access",
  "request access",
  "bạn cần có quyền truy cập",
  "yêu cầu quyền truy cập",
]);

const GOOGLE_PRIVATE_STRUCTURAL_PATTERNS: readonly RegExp[] = [
  /<[a-z][a-z0-9-]*\b[^>]*\bid=["']identifierid["'][^>]*>/i,
  /<form\b[^>]*\baction=["']https:\/\/accounts\.google\.com\/[^"']*["'][^>]*>/i,
  /<form\b[^>]*\baction=["'][^"']*\/(?:serviceloginauth|v3\/signin\/identifier)(?:[?#/"']|$)[^>]*>/i,
  /<form\b[^>]*\baction=["'][^"']*\/requestaccess(?:[?#/"']|$)[^>]*>/i,
  /<[a-z][a-z0-9-]*\b[^>]*\bid=["']request-access-button["'][^>]*>/i,
  /<[a-z][a-z0-9-]*\b[^>]*\bclass=["'][^"']*\brequest-access-button\b[^"']*["'][^>]*>/i,
];

const FIGMA_REQUEST_PERMISSIONS_META_RE =
  /<meta\b(?=[^>]*\bname=["']entrypoint_variant["'])(?=[^>]*\bcontent=["']request_permissions["'])[^>]*>/i;

function stripNonStructuralHtml(html: string): string {
  return html.replace(NON_STRUCTURAL_HTML_RE, " ");
}

function extractNormalizedHtmlTitle(html: string): string {
  const titleMatch = HTML_TITLE_RE.exec(html);
  return (titleMatch?.[1] ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

function isHtmlLikeContentType(contentTypeHeader: string | undefined): boolean {
  const contentType = (contentTypeHeader ?? "").toLowerCase();
  return (
    contentType === "" ||
    contentType.includes("text/html") ||
    contentType.includes("application/xhtml")
  );
}

/**
 * Nhận diện trang đăng nhập hoặc yêu cầu quyền truy cập của Google Drive / Docs
 * dựa trên tiêu đề chính xác và dấu hiệu cấu trúc DOM (form action, element ID) thay vì dò substring toàn văn bản (QT8).
 */
export function isGoogleDrivePrivateResponse(
  host: string,
  response: Pick<LinkTransportResponse, "status" | "headers" | "bodyText">,
): boolean {
  if (!isGoogleDocumentHost(host)) return false;
  if (response.status === 401 || response.status === 403) return true;
  if (response.status < 200 || response.status >= 300) return false;

  if (!isHtmlLikeContentType(response.headers["content-type"])) {
    return false;
  }

  const structuralHtml = stripNonStructuralHtml(response.bodyText);
  const title = extractNormalizedHtmlTitle(structuralHtml);
  if (title !== "" && GOOGLE_PRIVATE_EXACT_TITLES.has(title)) {
    return true;
  }

  return GOOGLE_PRIVATE_STRUCTURAL_PATTERNS.some((pattern) => pattern.test(structuralHtml));
}

/** Nhận diện phản hồi chặn bot / thử thách WAF (CloudFront, AWS WAF, Cloudflare) để không kết luận nhầm là `PRIVATE`. */
export function isBotProtectionResponse(
  response: Pick<LinkTransportResponse, "status" | "headers" | "bodyText">,
): boolean {
  const server = (response.headers["server"] ?? "").toLowerCase();
  const cfMitigated = (response.headers["cf-mitigated"] ?? "").toLowerCase();
  const wafAction = response.headers["x-amzn-waf-action"];
  if (cfMitigated === "challenge" || wafAction !== undefined) {
    return true;
  }

  const lowerBody = response.bodyText.toLowerCase();
  if (
    response.status === 403 &&
    (server === "cloudfront" || lowerBody.includes("generated by cloudfront")) &&
    (lowerBody.includes("the request could not be satisfied") ||
      lowerBody.includes("request blocked"))
  ) {
    return true;
  }

  if (
    (response.status === 202 || response.status === 403 || response.status === 405) &&
    (lowerBody.includes("awswafcookiedomainlist") ||
      lowerBody.includes("challenge.awswaf.com") ||
      (lowerBody.includes("<title>human verification</title>") && lowerBody.includes("waf")))
  ) {
    return true;
  }

  if (
    (response.status === 403 || response.status === 503) &&
    lowerBody.includes("cloudflare") &&
    (lowerBody.includes("cf-chl-") || lowerBody.includes("<title>just a moment...</title>"))
  ) {
    return true;
  }

  return false;
}

/**
 * Nhận diện phản hồi Figma thực sự yêu cầu quyền truy cập (`401`, hoặc HTML có meta `entrypoint_variant="request_permissions"`),
 * tách biệt với các phản hồi 403/405 do WAF hoặc CloudFront chặn bot.
 */
export function isFigmaPrivateResponse(
  host: string,
  response: Pick<LinkTransportResponse, "status" | "headers" | "bodyText">,
): boolean {
  if (!isFigmaHost(host)) return false;
  if (response.status === 401) return true;
  if (response.status !== 403 && (response.status < 200 || response.status >= 300)) {
    return false;
  }
  if (!isHtmlLikeContentType(response.headers["content-type"])) {
    return false;
  }
  const structuralHtml = stripNonStructuralHtml(response.bodyText);
  return FIGMA_REQUEST_PERMISSIONS_META_RE.test(structuralHtml);
}

function classifyHttpResponse(
  host: string,
  response: LinkTransportResponse,
): {
  readonly ok: boolean;
  readonly checkStatus: "PUBLIC_OK" | "PRIVATE" | "UNREACHABLE";
  readonly failureReason: SubmissionLinkFailureReason | null;
} {
  if (isGoogleDrivePrivateResponse(host, response)) {
    return {
      ok: false,
      checkStatus: "PRIVATE",
      failureReason:
        response.status === 401 || response.status === 403
          ? "GOOGLE_ACCESS_DENIED"
          : "GOOGLE_LOGIN_REQUIRED",
    };
  }
  if (
    response.truncated &&
    isGoogleDocumentHost(host) &&
    response.status >= 200 &&
    response.status < 300 &&
    isHtmlLikeContentType(response.headers["content-type"]) &&
    !HTML_TITLE_RE.test(response.bodyText) &&
    !/<\/head>/i.test(response.bodyText)
  ) {
    // Phản hồi HTML Google Drive/Docs bị cắt trước cả phần <head>/<title>: không coi là PUBLIC_OK.
    return { ok: false, checkStatus: "UNREACHABLE", failureReason: "RESPONSE_TRUNCATED" };
  }
  if (isBotProtectionResponse(response)) {
    return { ok: false, checkStatus: "UNREACHABLE", failureReason: "BOT_PROTECTION_BLOCKED" };
  }
  if (isFigmaHost(host)) {
    if (isFigmaPrivateResponse(host, response)) {
      return { ok: false, checkStatus: "PRIVATE", failureReason: "HTTP_ACCESS_DENIED" };
    }
    if (response.status === 403) {
      // Figma 403 không có dấu hiệu request_permissions (ví dụ proxy/WAF chặn): không kết luận PRIVATE thiếu căn cứ.
      return { ok: false, checkStatus: "UNREACHABLE", failureReason: "HTTP_ACCESS_UNCONFIRMED" };
    }
  }
  if (response.status === 401 || response.status === 403) {
    return { ok: false, checkStatus: "PRIVATE", failureReason: "HTTP_ACCESS_DENIED" };
  }
  if (response.status === 404 || response.status === 410) {
    return { ok: false, checkStatus: "UNREACHABLE", failureReason: "HTTP_NOT_FOUND" };
  }
  if (response.status === 429) {
    return { ok: false, checkStatus: "UNREACHABLE", failureReason: "UPSTREAM_RATE_LIMITED" };
  }
  if (response.status >= 500 || response.status < 200) {
    return { ok: false, checkStatus: "UNREACHABLE", failureReason: "HTTP_SERVER_ERROR" };
  }
  if (response.status >= 400) {
    return { ok: false, checkStatus: "UNREACHABLE", failureReason: "HTTP_CLIENT_ERROR" };
  }
  return { ok: true, checkStatus: "PUBLIC_OK", failureReason: null };
}

function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

function resolveDnsSafely(addresses: readonly DnsResolvedAddress[]):
  | { readonly ok: true; readonly address: string; readonly family: IpAddressFamily }
  | {
      readonly ok: false;
      readonly checkStatus: "BLOCKED_DOMAIN" | "UNREACHABLE";
      readonly failureReason: SubmissionLinkFailureReason;
    } {
  if (addresses.length === 0) {
    return { ok: false, checkStatus: "UNREACHABLE", failureReason: "DNS_NOT_FOUND" };
  }

  let selected: { readonly address: string; readonly family: IpAddressFamily } | null = null;
  for (const entry of addresses) {
    const classified = classifyIpAddress(entry.address);
    if (!classified.allowed) {
      // Nếu DNS trả nhiều bản ghi mà chỉ 1 bản ghi là IP nội bộ/cấm -> chặn toàn bộ hop (tránh round-robin bypass).
      return { ok: false, checkStatus: "BLOCKED_DOMAIN", failureReason: "SSRF_IP_BLOCKED" };
    }
    selected ??= { address: classified.canonical, family: classified.family };
  }

  if (selected === null) {
    return { ok: false, checkStatus: "UNREACHABLE", failureReason: "DNS_NOT_FOUND" };
  }
  return { ok: true, address: selected.address, family: selected.family };
}

function mapCaughtErrorToResult(error: unknown): {
  readonly checkStatus: "BLOCKED_DOMAIN" | "UNREACHABLE";
  readonly failureReason: SubmissionLinkFailureReason;
} {
  if (error instanceof LinkCheckTransportError) {
    if (error.reason === "SSRF_IP_BLOCKED") {
      return { checkStatus: "BLOCKED_DOMAIN", failureReason: "SSRF_IP_BLOCKED" };
    }
    return { checkStatus: "UNREACHABLE", failureReason: error.reason };
  }
  return { checkStatus: "UNREACHABLE", failureReason: "NETWORK_ERROR" };
}

/**
 * Kiểm tra đường dẫn tài liệu theo QT8 qua transport có ghim IP sau phân giải DNS ở từng hop:
 * - Chỉ HTTPS, thuộc danh sách tên miền cho phép (kể cả tại mỗi bước chuyển hướng, tối đa 3 bước).
 * - Chặn mọi IP nội bộ, loopback, link-local, CGNAT, ULA, multicast, IPv4-mapped IPv6 trên tất cả kết quả DNS.
 * - Ghim đúng IP đã kiểm tra vào `transport.request` để chống DNS Rebinding (TOCTOU).
 * - Giới hạn tổng thời gian chờ 5 giây và đọc tối đa 1 MB mỗi phản hồi.
 * - Phân biệt Google Drive đăng nhập/riêng tư là `PRIVATE`.
 */
export async function verifySubmissionLink(
  rawUrl: string,
  transport: LinkCheckTransport,
  options: VerifySubmissionLinkOptions = {},
): Promise<SubmissionLinkVerificationResult> {
  const nowFn = options.now ?? (() => new Date());
  const timeoutMs = options.timeoutMs ?? SUBMISSION_LINK_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? SUBMISSION_LINK_MAX_REDIRECTS;
  const maxBytes = options.maxBytes ?? SUBMISSION_LINK_MAX_BYTES;

  const initialValidation = validateSubmissionLinkUrl(rawUrl, options);
  if (!initialValidation.ok) {
    return {
      ok: false,
      checkStatus: initialValidation.checkStatus,
      failureReason: initialValidation.failureReason,
      normalizedUrl: null,
      host: initialValidation.host,
      finalUrl: null,
      redirectCount: 0,
      checkedAt: nowFn(),
    };
  }

  if (isPlatformLoginUrl(new URL(initialValidation.normalizedUrl))) {
    return {
      ok: false,
      checkStatus: "PRIVATE",
      failureReason: "LOGIN_REQUIRED",
      normalizedUrl: initialValidation.normalizedUrl,
      host: initialValidation.host,
      finalUrl: initialValidation.normalizedUrl,
      redirectCount: 0,
      checkedAt: nowFn(),
    };
  }

  const deadlineMs = nowFn().getTime() + timeoutMs;
  const visitedUrls = new Set<string>([initialValidation.normalizedUrl]);
  let currentUrl = initialValidation.normalizedUrl;
  let currentHost = initialValidation.host;
  let redirectCount = 0;

  for (;;) {
    const remainingMs = deadlineMs - nowFn().getTime();
    if (remainingMs <= 0) {
      return {
        ok: false,
        checkStatus: "UNREACHABLE",
        failureReason: "REQUEST_TIMEOUT",
        normalizedUrl: initialValidation.normalizedUrl,
        host: initialValidation.host,
        finalUrl: currentUrl,
        redirectCount,
        checkedAt: nowFn(),
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        controller.abort(
          new LinkCheckTransportError("REQUEST_TIMEOUT", "Quá thời hạn kiểm tra đường dẫn."),
        ),
      remainingMs,
    );

    try {
      const addresses = await transport.resolveDns(currentHost, controller.signal);
      const dnsDecision = resolveDnsSafely(addresses);
      if (!dnsDecision.ok) {
        return {
          ok: false,
          checkStatus: dnsDecision.checkStatus,
          failureReason: dnsDecision.failureReason,
          normalizedUrl: initialValidation.normalizedUrl,
          host: initialValidation.host,
          finalUrl: currentUrl,
          redirectCount,
          checkedAt: nowFn(),
        };
      }

      const response = await transport.request({
        url: currentUrl,
        host: currentHost,
        pinnedIp: dnsDecision.address,
        family: dnsDecision.family,
        timeoutMs: Math.max(1, deadlineMs - nowFn().getTime()),
        maxBytes,
        signal: controller.signal,
      });

      if (!isRedirectStatus(response.status)) {
        const verdict = classifyHttpResponse(currentHost, response);
        return {
          ok: verdict.ok,
          checkStatus: verdict.checkStatus,
          failureReason: verdict.failureReason,
          normalizedUrl: initialValidation.normalizedUrl,
          host: initialValidation.host,
          finalUrl: currentUrl,
          redirectCount,
          checkedAt: nowFn(),
        };
      }

      const rawLocation = response.headers.location?.trim() ?? "";
      if (rawLocation === "") {
        return {
          ok: false,
          checkStatus: "UNREACHABLE",
          failureReason: "INVALID_REDIRECT",
          normalizedUrl: initialValidation.normalizedUrl,
          host: initialValidation.host,
          finalUrl: currentUrl,
          redirectCount,
          checkedAt: nowFn(),
        };
      }
      if (
        hasControlChar(rawLocation) ||
        ENCODED_CONTROL_CHARS_RE.test(rawLocation) ||
        /^[^?#]*\\/.test(rawLocation)
      ) {
        return {
          ok: false,
          checkStatus: "BLOCKED_DOMAIN",
          failureReason: "INVALID_REDIRECT",
          normalizedUrl: initialValidation.normalizedUrl,
          host: initialValidation.host,
          finalUrl: currentUrl,
          redirectCount,
          checkedAt: nowFn(),
        };
      }

      let resolvedLocation: URL;
      try {
        resolvedLocation = new URL(rawLocation, currentUrl);
      } catch {
        return {
          ok: false,
          checkStatus: "UNREACHABLE",
          failureReason: "INVALID_REDIRECT",
          normalizedUrl: initialValidation.normalizedUrl,
          host: initialValidation.host,
          finalUrl: currentUrl,
          redirectCount,
          checkedAt: nowFn(),
        };
      }

      if (isGoogleSignInRedirect(currentHost, resolvedLocation)) {
        return {
          ok: false,
          checkStatus: "PRIVATE",
          failureReason: "GOOGLE_LOGIN_REQUIRED",
          normalizedUrl: initialValidation.normalizedUrl,
          host: initialValidation.host,
          finalUrl: currentUrl,
          redirectCount,
          checkedAt: nowFn(),
        };
      }

      if (isPlatformLoginUrl(resolvedLocation)) {
        return {
          ok: false,
          checkStatus: "PRIVATE",
          failureReason: "LOGIN_REQUIRED",
          normalizedUrl: initialValidation.normalizedUrl,
          host: initialValidation.host,
          finalUrl: currentUrl,
          redirectCount,
          checkedAt: nowFn(),
        };
      }

      if (redirectCount >= maxRedirects) {
        return {
          ok: false,
          checkStatus: "UNREACHABLE",
          failureReason: "TOO_MANY_REDIRECTS",
          normalizedUrl: initialValidation.normalizedUrl,
          host: initialValidation.host,
          finalUrl: currentUrl,
          redirectCount,
          checkedAt: nowFn(),
        };
      }

      // Chuyển URL đích sang validateSubmissionLinkUrl (nhưng kiểm tra thêm Location gốc với raw protocol).
      const candidateLocation = resolvedLocation.toString();
      const nextValidation = validateSubmissionLinkUrl(candidateLocation, options);
      if (!nextValidation.ok) {
        const failureReason =
          nextValidation.failureReason === "DOMAIN_NOT_ALLOWED"
            ? "REDIRECT_DOMAIN_NOT_ALLOWED"
            : nextValidation.failureReason;
        return {
          ok: false,
          checkStatus: "BLOCKED_DOMAIN",
          failureReason,
          normalizedUrl: initialValidation.normalizedUrl,
          host: initialValidation.host,
          finalUrl: currentUrl,
          redirectCount,
          checkedAt: nowFn(),
        };
      }

      if (visitedUrls.has(nextValidation.normalizedUrl)) {
        return {
          ok: false,
          checkStatus: "UNREACHABLE",
          failureReason: "REDIRECT_LOOP",
          normalizedUrl: initialValidation.normalizedUrl,
          host: initialValidation.host,
          finalUrl: currentUrl,
          redirectCount,
          checkedAt: nowFn(),
        };
      }

      visitedUrls.add(nextValidation.normalizedUrl);
      currentUrl = nextValidation.normalizedUrl;
      currentHost = nextValidation.host;
      redirectCount += 1;
    } catch (error) {
      const mapped = mapCaughtErrorToResult(error);
      return {
        ok: false,
        checkStatus: mapped.checkStatus,
        failureReason: mapped.failureReason,
        normalizedUrl: initialValidation.normalizedUrl,
        host: initialValidation.host,
        finalUrl: currentUrl,
        redirectCount,
        checkedAt: nowFn(),
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Ánh xạ kết quả kiểm tra liên kết thất bại sang mã lỗi chuẩn của `ERROR_CATALOG` (API-34, API-36). */
export function toSubmissionLinkApiError(result: SubmissionLinkVerificationResult): ApiError {
  if (result.checkStatus === "BLOCKED_DOMAIN") {
    return new ApiError("LINK_DOMAIN_NOT_ALLOWED", {
      details: { checkStatus: result.checkStatus, reason: result.failureReason },
    });
  }
  if (result.checkStatus === "UNREACHABLE") {
    return new ApiError("LINK_NOT_PUBLIC", {
      message: "Không thể truy cập công khai đường dẫn tài liệu.",
      hint: "Kiểm tra lại đường dẫn, đảm bảo tài liệu tồn tại ở chế độ công khai rồi thử lại.",
      details: { checkStatus: result.checkStatus, reason: result.failureReason },
    });
  }
  return new ApiError("LINK_NOT_PUBLIC", {
    details: { checkStatus: result.checkStatus, reason: result.failureReason },
  });
}
