// Khóa phá hòa ổn định cho thuật toán ghép phòng (06-phien-ghep-doi-test-cases.md mục 1.2).
// Chỉ phụ thuộc (random_seed, registration.id), nên không đổi theo thứ tự mảng đầu vào.

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

/**
 * Chuẩn hóa `drop_sessions.random_seed` (BIGINT) về bigint.
 * Nhận số nguyên an toàn hoặc bigint trong miền int64; ngoài miền thì ném RangeError.
 */
export function normalizeSeed(seed: bigint | number): bigint {
  if (typeof seed === "number" && !Number.isSafeInteger(seed)) {
    throw new RangeError(`random_seed phải là số nguyên an toàn, nhận ${seed}`);
  }
  const value = BigInt(seed);
  if (value < INT64_MIN || value > INT64_MAX) {
    throw new RangeError(`random_seed nằm ngoài miền BIGINT: ${value}`);
  }
  return value;
}

/**
 * Băm cyrb53 (53 bit, xác định, không cần node:crypto) của chuỗi `seed:id`.
 * Không dùng cho bảo mật: chỉ để xáo thứ tự các đăng ký hòa điểm.
 */
export function tieKey(seed: bigint, registrationId: string): number {
  const input = `${seed}:${registrationId}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
