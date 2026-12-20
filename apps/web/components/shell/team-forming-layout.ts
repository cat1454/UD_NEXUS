// Bố cục hình "9 trường ghép đội" ở hero của khách, tính theo cqi của khung vuông (1cqi = 1% cạnh).
// Một đội là 1 đến 5 thành viên, mỗi người thuộc một trường; nhiều người có thể cùng một trường.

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
export const MIN_MEMBERS = 1;
export const MAX_MEMBERS = 5;
/** Đội đầu tiên cố định để bản dựng trên máy chủ và lần vẽ đầu trên trình duyệt giống nhau. */
export const FIRST_TEAM: readonly number[] = [0, 3, 6];
/** Tỉ lệ lượt mà cả đội cùng một trường (khi đội có từ hai người). */
export const SAME_SCHOOL_CHANCE = 0.3;

export type Point = readonly [x: number, y: number];

const round = (n: number) => Math.round(n * 10) / 10;

/** Một vòng quay của vòng trường, tính bằng mili giây (khớp với guest-hero.module.css). */
export const ORBIT_MS = 60_000;

/**
 * Chỗ của trường thứ `index` trên vòng, bắt đầu từ đỉnh, đi theo chiều kim đồng hồ. `turn` là góc vòng
 * đã quay (độ), để thành viên bay ra đúng từ chỗ trường đang đứng.
 */
export function ringPoint(index: number, turn = 0): Point {
  const angle = ((index * 40 - 90 + turn) * Math.PI) / 180;
  return [round(50 + RING_RADIUS * Math.cos(angle)), round(50 + RING_RADIUS * Math.sin(angle))];
}

/** Chỗ của các thành viên: một hàng cong nhẹ ở giữa vòng, ngay trên thẻ đội. */
export function memberPoints(size: number): Point[] {
  const gap = 14;
  return Array.from({ length: size }, (_, i) => {
    const offset = i - (size - 1) / 2;
    return [round(50 + offset * gap), round(38 + Math.abs(offset) * 2.5)] as const;
  });
}

const key = (team: readonly number[]) => [...team].sort((a, b) => a - b).join(",");

/**
 * Chọn ngẫu nhiên một đội 1 đến 5 người, mỗi người là chỉ số trường của mình, xếp theo thứ tự trên
 * vòng; khác đội trước. `random` trả số trong [0, 1) như Math.random, truyền vào để kiểm thử được.
 */
/** Góc vòng đã quay (độ) khi hoạt ảnh quay đã chạy `elapsed` mili giây. */
export function orbitTurn(elapsed: number): number {
  return Number.isFinite(elapsed) ? ((elapsed % ORBIT_MS) / ORBIT_MS) * 360 : 0;
}

export function pickTeam(
  previous: readonly number[],
  random: () => number = Math.random,
): number[] {
  const school = () => Math.floor(random() * SCHOOL_RING.length);
  for (let attempt = 0; attempt < 8; attempt++) {
    const size = MIN_MEMBERS + Math.floor(random() * (MAX_MEMBERS - MIN_MEMBERS + 1));
    const same = size > 1 && random() < SAME_SCHOOL_CHANCE;
    const first = school();
    const team = Array.from({ length: size }, (_, i) => (same || i === 0 ? first : school()));
    team.sort((a, b) => a - b);
    if (key(team) !== key(previous)) return team;
  }
  return [...previous];
}

/** Các trường có trong đội, mỗi trường một lần, theo thứ tự trên vòng. */
export function teamSchools(team: readonly number[]): number[] {
  return [...new Set(team)].sort((a, b) => a - b);
}

/** Tên thẻ đội và dòng trạng thái theo thành viên. Một người: đội đang tìm thêm thành viên. */
export function describeTeam(team: readonly number[]): { title: string; status: string } {
  const schools = teamSchools(team).length;
  return {
    title: schools === 1 ? "Đội cùng trường" : "Đội liên trường",
    status:
      team.length === 1
        ? "Đang tìm thêm thành viên"
        : `${team.length} thành viên · ${schools} trường`,
  };
}
