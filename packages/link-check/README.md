# `@ud-nexus/link-check`

Gói thực thi kiểm tra liên kết bài nộp phía máy chủ chống SSRF (`N08`, `QT8`, `T-057`), tách khỏi `@ud-nexus/core` để giữ `@ud-nexus/core` thuần túy (không `node:*`) nhưng vẫn dùng chung thống nhất cho `apps/web` (`T-058`) và `apps/worker` (`T-088`).

## Cách sử dụng ở T-058 (API preflight / nộp bài) & T-088 (Worker kiểm lại 24h)

```ts
import { toSubmissionLinkApiError } from "@ud-nexus/core";
import { verifySubmissionLinkWithNode } from "@ud-nexus/link-check";

const result = await verifySubmissionLinkWithNode(rawUrl, {
  // Tuỳ chọn: mở rộng tên miền được phép theo cấu hình
  // additionalAllowedHosts: parseAllowedLinkHosts(envValue),
});

if (!result.ok) {
  // Ánh xạ đúng mã lỗi API-34 / API-36 (LINK_DOMAIN_NOT_ALLOWED / LINK_NOT_PUBLIC)
  throw toSubmissionLinkApiError(result);
}
```

- `result.checkStatus`: khớp 4 trạng thái sau kiểm tra trong `submission_links.check_status` (`PUBLIC_OK`, `PRIVATE`, `BLOCKED_DOMAIN`, `UNREACHABLE`).
- `result.failureReason`: mã ngắn (`<= 30` ký tự, khớp `VARCHAR(100)`) phục vụ lưu `submission_links.failure_reason` và audit log an toàn (không chứa IP nội bộ hay stack trace).

## Cấu hình allowlist tên miền

- Mặc định (`DEFAULT_ALLOWED_LINK_HOSTS`): `drive.google.com`, `docs.google.com`, `figma.com`, `www.figma.com`, `github.com`, `www.github.com`.
- Dùng `parseAllowedLinkHosts(raw)` kết hợp `additionalAllowedHosts` hoặc `allowedHosts` khi cần mở rộng. Wildcard (`*.domain`), `localhost`/`*.local`/`*.internal`, IP literal, userinfo và cổng khác `443` vẫn luôn bị từ chối trước khi kiểm tra allowlist.

## Chính sách timeout, chuyển hướng & bảo mật TLS

- **Timeout tổng 5 giây (`5_000 ms`)**: dùng chung một `deadlineMs` cho toàn bộ chuỗi phân giải DNS, kết nối TCP, bắt tay TLS, tối đa `3` bước chuyển hướng và đọc phần thân phản hồi.
- **Giới hạn dung lượng (`1_048_576` bytes / 1 MB)**: cắt luồng sớm khi vượt ngưỡng; với phản hồi HTML từ Google Drive/Docs, nếu bị cắt trước khi có `<head>`/`<title>` sẽ không được xem là `PUBLIC_OK`.
- **DNS pinning & TLS**: mỗi hop tái kiểm tra URL và tất cả IP DNS, ghim đúng IP đã duyệt vào socket `lookup` (tắt pooling `agent: false` và `autoSelectFamily: false`), giữ nguyên xác thực chứng chỉ TLS (`rejectUnauthorized: true`) + SNI `servername`. Tùy chọn `tlsOptions` / `isAllowedIp` bị cấm khi `NODE_ENV=production`.
