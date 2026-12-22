// Bí danh theo bài trên Bảng tin (N05, T-103, #370): "<cảnh vật> <sắc thái>", ví dụ "Mây Sáng".
// Không chứa gì nhận ra được người thật và không có mã kỹ thuật (design-system.md §11).
// Duy nhất trong một bài (UNIQUE post_id, alias); phía app truyền bí danh đã dùng của bài vào.

export const FEED_ALIAS_NOUNS = [
  "Mây",
  "Gió",
  "Sông",
  "Núi",
  "Biển",
  "Trăng",
  "Sao",
  "Nắng",
  "Mưa",
  "Lá",
  "Hoa",
  "Suối",
  "Đồi",
  "Cát",
  "Sóng",
  "Rừng",
  "Sương",
  "Hồ",
  "Tre",
  "Mầm",
] as const;

export const FEED_ALIAS_TRAITS = [
  "Sáng",
  "Biển",
  "Xanh",
  "Mới",
  "Nhẹ",
  "Ấm",
  "Trong",
  "Bạc",
  "Hồng",
  "Mát",
  "Lặng",
  "Xa",
  "Sớm",
  "Thu",
  "Xuân",
  "Hạ",
  "Vàng",
  "Tím",
  "Non",
  "Đêm",
] as const;

/** Mọi bí danh gốc theo thứ tự cố định, bỏ cặp lặp từ như "Biển Biển". */
export const FEED_ALIAS_POOL: readonly string[] = FEED_ALIAS_NOUNS.flatMap((noun) =>
  FEED_ALIAS_TRAITS.filter((trait) => trait !== noun).map((trait) => `${noun} ${trait}`),
);

/** Trả về số nguyên ngẫu nhiên trong [0, size). Phía app dùng `crypto.randomInt`. */
export type RandomIndex = (size: number) => number;

/**
 * Chọn một bí danh chưa có trong `taken`. Bốc ngẫu nhiên một bí danh gốc; nếu đã dùng thì dò tiếp
 * theo vòng tới bí danh trống đầu tiên. Khi cả kho đã dùng hết (bài rất đông người), thêm số thứ tự
 * vào sau bí danh vừa bốc: "Mây Sáng 2", "Mây Sáng 3"…
 */
export function pickFeedAlias(taken: ReadonlySet<string>, randomIndex: RandomIndex): string {
  const size = FEED_ALIAS_POOL.length;
  const start = randomIndex(size);
  if (!Number.isInteger(start) || start < 0 || start >= size) {
    throw new RangeError(`randomIndex trả ${start}, ngoài khoảng [0, ${size}).`);
  }
  for (let step = 0; step < size; step += 1) {
    const candidate = FEED_ALIAS_POOL[(start + step) % size]!;
    if (!taken.has(candidate)) return candidate;
  }
  const base = FEED_ALIAS_POOL[start]!;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${base} ${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}
