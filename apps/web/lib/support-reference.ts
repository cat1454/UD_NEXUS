/** Từ mức này là lỗi hệ thống: người dùng không tự sửa được nên cần mã để báo cho nhóm. */
const SERVER_ERROR_STATUS = 500;

const textOf = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

/**
 * Mã tham chiếu (`correlationId`) để hiện kèm thông báo lỗi. Chỉ trả mã cho lỗi hệ thống (HTTP 5xx); lỗi
 * người dùng tự xử lý được (nhập sai, thao tác quá nhanh, hết hạn…) trả `undefined` để màn hình gọn
 * (T-507). Máy chủ vẫn ghi mã của mọi lỗi trong nhật ký.
 *
 * `status` mặc định lấy từ `statusCode` trong thân lỗi; `header` là `X-Correlation-Id` dự phòng khi thân
 * không có mã.
 */
export function supportReference(
  body: unknown,
  status?: number,
  header?: string | null,
): string | undefined {
  const record =
    typeof body === "object" && body !== null ? (body as Record<string, unknown>) : undefined;
  const statusCode = status ?? record?.statusCode;
  if (typeof statusCode !== "number" || statusCode < SERVER_ERROR_STATUS) return undefined;
  return textOf(record?.correlationId) ?? textOf(header);
}
