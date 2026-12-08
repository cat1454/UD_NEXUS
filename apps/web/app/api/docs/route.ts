import { createHash } from "node:crypto";

import { CORRELATION_ID_HEADER, resolveCorrelationId } from "@ud-nexus/core";

// Swagger UI tại /api/docs (Tab 2 mục 2.1). Tài nguyên lấy từ jsDelivr với phiên bản ghim và
// Subresource Integrity: trình duyệt từ chối tệp nếu nội dung khác mã băm (ADR-21).
// Khi nâng phiên bản: tải tệp từ tarball npm, tính lại `openssl dgst -sha384 -binary <tệp> | openssl base64 -A`.
const SWAGGER_UI_VERSION = "5.36.0";
const CDN_ORIGIN = "https://cdn.jsdelivr.net";
const CDN_BASE = `${CDN_ORIGIN}/npm/swagger-ui-dist@${SWAGGER_UI_VERSION}`;
const CSS_INTEGRITY = "sha384-z/AtSaOHGn5MJ5auAHXUypohywlIWLBZo1jeGmhdpVIbCnFhxAH92cwdV41oyINc";
const BUNDLE_INTEGRITY =
  "sha384-fUpRgC19yPykTqzdrUbdAg8NTiu16NEKf9U12J+IJWCg8/1mEI8f2+PEIz60Wyd+";

const INIT_SCRIPT = `window.ui = SwaggerUIBundle({ url: "/api/v1/openapi.json", dom_id: "#swagger-ui", deepLinking: true });`;
const INIT_SCRIPT_HASH = createHash("sha256").update(INIT_SCRIPT).digest("base64");

// Nguồn CDN giới hạn tới thư mục của phiên bản đã ghim (có dấu / cuối), không mở cả origin jsDelivr.
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  `script-src ${CDN_BASE}/ 'sha256-${INIT_SCRIPT_HASH}'`,
  // Swagger UI gắn style nội tuyến khi dựng giao diện.
  `style-src ${CDN_BASE}/ 'unsafe-inline'`,
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

const HTML = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>UD_NEXUS API · Swagger UI</title>
<link rel="stylesheet" href="${CDN_BASE}/swagger-ui.css" integrity="${CSS_INTEGRITY}" crossorigin="anonymous">
</head>
<body>
<main id="swagger-ui"></main>
<script src="${CDN_BASE}/swagger-ui-bundle.js" integrity="${BUNDLE_INTEGRITY}" crossorigin="anonymous"></script>
<script>${INIT_SCRIPT}</script>
</body>
</html>
`;

export function GET(request: Request): Response {
  return new Response(HTML, {
    headers: {
      [CORRELATION_ID_HEADER]: resolveCorrelationId(request.headers.get(CORRELATION_ID_HEADER)),
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": CONTENT_SECURITY_POLICY,
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}
