/** Object thường, không phải mảng hay null; dùng khi đọc JSON chưa rõ kiểu. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
