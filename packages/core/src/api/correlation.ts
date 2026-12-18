// Mã tương quan (Tab 2 mục 2.1, N13): mọi request nhận hoặc sinh X-Correlation-Id, trả lại trong
// header response và trường correlationId của lỗi.

export const CORRELATION_ID_HEADER = "x-correlation-id";

// Chỉ giữ mã do client/Reverse Proxy gửi khi an toàn để ghi log và trả lại trong header:
// không dấu cách, không xuống dòng (chống chèn log), độ dài giới hạn.
const SAFE_CORRELATION_ID = /^[A-Za-z0-9._:-]{8,128}$/;

/** Mã tương quan an toàn để ghi log: dùng khi nhận lại mã từ hàng đợi, Outbox hay socket. */
export function isSafeCorrelationId(value: unknown): value is string {
  return typeof value === "string" && SAFE_CORRELATION_ID.test(value);
}

export function resolveCorrelationId(
  incoming: string | null | undefined,
  generate: () => string = () => crypto.randomUUID(),
): string {
  const candidate = incoming?.trim();
  if (candidate !== undefined && SAFE_CORRELATION_ID.test(candidate)) return candidate;
  return generate();
}
