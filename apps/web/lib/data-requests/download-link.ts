// Đường dẫn tải tệp xuất dữ liệu (API-14, T-045). Kho đối tượng chỉ mở trong mạng nội bộ nên không đưa
// presigned URL của S3 cho trình duyệt; Web ký đường dẫn của chính mình và kiểm lại khi tải. Khóa ký là
// khóa tệp trong kho: có 256 bit ngẫu nhiên, không trả ra API và mất hiệu lực ngay khi tệp bị xóa.
import { createHmac, timingSafeEqual } from "node:crypto";

const MS_PER_SECOND = 1_000;

function sign(fileKey: string, requestId: string, expires: number): string {
  return createHmac("sha256", fileKey).update(`${requestId}:${expires}`).digest("base64url");
}

export function createDownloadUrl(requestId: string, fileKey: string, expiresAt: Date): string {
  const expires = Math.floor(expiresAt.getTime() / MS_PER_SECOND);
  const query = new URLSearchParams({
    download: "true",
    expires: String(expires),
    signature: sign(fileKey, requestId, expires),
  });
  return `/api/v1/me/data-requests/${requestId}?${query.toString()}`;
}

export function isDownloadLinkValid(
  link: { readonly expires?: number | undefined; readonly signature?: string | undefined },
  requestId: string,
  fileKey: string,
  now: Date,
): boolean {
  if (link.expires === undefined || link.signature === undefined) return false;
  if (link.expires * MS_PER_SECOND <= now.getTime()) return false;
  const expected = Buffer.from(sign(fileKey, requestId, link.expires));
  const actual = Buffer.from(link.signature);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
