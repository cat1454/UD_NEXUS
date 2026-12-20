// Header bảo mật cho mọi phản hồi của Web (T-049, ADR-28). next.config.ts gắn qua `headers()`, nên áp
// dụng cả trang, Route Handler, tệp tĩnh và trang lỗi. Tệp này được next.config.ts nạp nên chỉ dùng
// import tương đối, không dùng alias `@/`.

export interface HeaderEntry {
  readonly key: string;
  readonly value: string;
}

export interface HeaderRule {
  readonly source: string;
  readonly headers: HeaderEntry[];
}

/** 2 năm, mức HSTS preload list khuyến nghị; không bật `preload` vì gỡ khỏi danh sách mất hàng tháng. */
const HSTS_MAX_AGE_SECONDS = 63_072_000;

/**
 * CSP cho trang. Script nội tuyến của Next (dữ liệu hydrate) cần `'unsafe-inline'` khi không dùng nonce;
 * dùng nonce buộc mọi trang render động (xem ADR-28). Dev cần thêm `'unsafe-eval'` cho React.
 */
function pageCsp(isDev: boolean, realtimeUrl?: string): string {
  let connect = "connect-src 'self'";
  if (realtimeUrl) {
    const url = new URL(realtimeUrl);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      (!/^[a-z0-9._-]+$/i.test(url.hostname) && !url.hostname.startsWith("[")) ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      throw new Error("NEXT_PUBLIC_REALTIME_URL phải là origin HTTP(S) của máy chủ Realtime.");
    }
    // Socket.IO chỉ dùng WebSocket. Không mở thêm quyền fetch đến origin khác.
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    connect += " " + url.origin;
  } else if (isDev) {
    connect += " ws://localhost:4001 ws://127.0.0.1:4001";
  }
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    connect,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Route Handler trả JSON hoặc chuyển hướng, không cần tải gì: chặn hết. */
const API_CSP = "default-src 'none'; frame-ancestors 'none'";

/** Đường dẫn API trừ /api/docs (Swagger UI tự đặt CSP riêng theo ADR-21). */
const API_SOURCE = "/api/:path((?!docs$).*)";
/** `/api` trơn: API_SOURCE cần ít nhất một đoạn sau `/api/`, còn PAGE_SOURCE loại trừ `/api`. */
const API_ROOT_SOURCE = "/api";
/** Mọi đường dẫn không thuộc /api. */
const PAGE_SOURCE = "/:path((?!api(?:/|$)).*)";

export function buildSecurityHeaders({
  isDev,
  realtimeUrl,
}: {
  readonly isDev: boolean;
  readonly realtimeUrl?: string | undefined;
}): HeaderRule[] {
  return [
    {
      source: "/:path*",
      headers: [
        {
          key: "Strict-Transport-Security",
          value: `max-age=${HSTS_MAX_AGE_SECONDS}; includeSubDomains`,
        },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        // Cho trình duyệt cũ không hiểu frame-ancestors.
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      ],
    },
    {
      source: PAGE_SOURCE,
      headers: [{ key: "Content-Security-Policy", value: pageCsp(isDev, realtimeUrl) }],
    },
    { source: API_SOURCE, headers: [{ key: "Content-Security-Policy", value: API_CSP }] },
    { source: API_ROOT_SOURCE, headers: [{ key: "Content-Security-Policy", value: API_CSP }] },
    // Next áp header chung trước Route Handler. URL nhận lời mời chứa token dùng một lần.
    {
      source: "/api/v1/invitations/:token/accept",
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    },
  ];
}
