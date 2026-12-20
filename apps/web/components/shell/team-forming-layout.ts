// Bố cục hình "9 trường ghép đội" ở hero của khách, tính theo cqi của khung vuông (1cqi = 1% cạnh).

export const SCHOOL_RING = [
  ["DUT", "#e8573c"],
  ["DUE", "#f08a24"],
  ["VKU", "#f4b23a"],
  ["UTE", "#9bc53d"],
  ["UED", "#1aa37a"],
  ["UFLS", "#1b9aaa"],
  ["SMP", "#4a4fd8"],
  ["VNUK", "#7b4bd8"],
  ["UDCK", "#d64593"],
] as const;

export const RING_RADIUS = 42;
export const MIN_GROUP = 1;
export const MAX_GROUP = 5;
/** Nhóm đầu tiên cố định để bản dựng trên máy chủ và lần vẽ đầu trên trình duyệt giống nhau. */
export const FIRST_GROUP: readonly number[] = [0, 3, 6];

export type Point = readonly [x: number, y: number];

const round = (n: number) => Math.round(n * 10) / 10;

/** Chỗ của trường thứ `index` trên vòng, bắt đầu từ đỉnh, đi theo chiều kim đồng hồ. */
export function ringPoint(index: number): Point {
  const angle = ((index * 40 - 90) * Math.PI) / 180;
  return [round(50 + RING_RADIUS * Math.cos(angle)), round(50 + RING_RADIUS * Math.sin(angle))];
}

/** Chỗ của các trường vừa ghép: một hàng cong nhẹ ở giữa vòng, ngay trên thẻ đội. */
export function groupPoints(size: number): Point[] {
  const gap = 14;
  return Array.from({ length: size }, (_, i) => {
    const offset = i - (size - 1) / 2;
    return [round(50 + offset * gap), round(38 + Math.abs(offset) * 2.5)] as const;
  });
}

/** Vị trí từng trường: trường trong nhóm vào giữa theo thứ tự trên vòng, còn lại ở chỗ cũ. */
export function layout(group: readonly number[]): Point[] {
  const ordered = [...group].sort((a, b) => a - b);
  const slots = groupPoints(ordered.length);
  return SCHOOL_RING.map((_, index) => {
    const at = ordered.indexOf(index);
    return at === -1 ? ringPoint(index) : slots[at]!;
  });
}

/**
 * Chọn ngẫu nhiên 1 đến 5 trường, khác nhóm trước. `random` trả số trong [0, 1) như Math.random,
 * truyền vào để kiểm thử được.
 */
export function pickGroup(
  previous: readonly number[],
  random: () => number = Math.random,
): number[] {
  const key = (g: readonly number[]) => [...g].sort((a, b) => a - b).join(",");
  for (let attempt = 0; attempt < 8; attempt++) {
    const size = MIN_GROUP + Math.floor(random() * (MAX_GROUP - MIN_GROUP + 1));
    const pool = SCHOOL_RING.map((_, i) => i);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
    const group = pool.slice(0, size).sort((a, b) => a - b);
    if (key(group) !== key(previous)) return group;
  }
  return [...previous];
}

/** Tên thẻ đội theo số trường trong nhóm. */
export function groupTitle(size: number): string {
  return size === 1 ? "Đội cùng trường" : "Đội liên trường";
}
