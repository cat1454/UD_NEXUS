// UUIDv7 (RFC 9562) để cấp messageId trước khi lưu. CONTRACT quy định khóa chính là UUIDv7; Prisma chỉ
// tự sinh lúc insert, còn Node 22 chưa có hàm sinh.
import { randomBytes } from "node:crypto";

const TIMESTAMP_BYTES = 6;
const UUID_BYTES = 16;

export function uuidV7(at: Date): string {
  const bytes = randomBytes(UUID_BYTES);
  bytes.writeUIntBE(at.getTime(), 0, TIMESTAMP_BYTES);
  bytes[6] = 0x70 | (bytes[6]! & 0x0f);
  bytes[8] = 0x80 | (bytes[8]! & 0x3f);
  const hex = bytes.toString("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}
