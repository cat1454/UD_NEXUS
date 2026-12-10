// Bí danh trong phòng thảo luận (N03, 06-phien-ghep-doi-test-cases.md mục 1.3): "<con vật> <mảng>",
// ví dụ "Cú Công nghệ". Không chứa gì nhận ra được người thật; duy nhất trong phòng (UNIQUE room_id, alias).

import type { DropAxis } from "./matching";
import { normalizeSeed, tieKey } from "./tie-key";

export const DROP_AXIS_LABELS: Readonly<Record<DropAxis, string>> = {
  TECH_DATA: "Công nghệ",
  BUSINESS_MODEL: "Kinh doanh",
  PEOPLE_EXPERIENCE: "Con người",
  OPERATIONS_POLICY: "Vận hành",
};

/** Nhãn cho thành viên đội không tự đăng ký (không có mảng mạnh riêng). */
export const DROP_TEAMMATE_LABEL = "Đồng đội";

export const DROP_ALIAS_ANIMALS = [
  "Cú",
  "Sáo",
  "Cáo",
  "Hươu",
  "Sóc",
  "Rái cá",
  "Chim sẻ",
  "Hải âu",
  "Gấu trúc",
  "Mèo rừng",
  "Cá heo",
  "Khướu",
] as const;

export interface DropAliasSubject {
  /** Mảng mạnh của người tự đăng ký; `null` với thành viên đội không phải người đăng ký. */
  readonly axis: DropAxis | null;
}

/**
 * Cấp bí danh cho những người trong một phòng, theo đúng thứ tự `subjects`. Thứ tự con vật xáo theo
 * (hạt giống phiên, khóa phòng) nên cùng phiên cho cùng kết quả khi Worker chạy lại. Mỗi người một
 * con vật khác nhau, nên bí danh luôn khác nhau kể cả khi hai người cùng mảng.
 */
export function assignDropAliases(
  subjects: readonly DropAliasSubject[],
  seed: bigint | number,
  roomKey: string,
): string[] {
  if (subjects.length > DROP_ALIAS_ANIMALS.length) {
    throw new RangeError(
      `Phòng có ${subjects.length} người, vượt số bí danh (${DROP_ALIAS_ANIMALS.length}).`,
    );
  }
  const normalizedSeed = normalizeSeed(seed);
  const animals = [...DROP_ALIAS_ANIMALS].sort(
    (a, b) =>
      tieKey(normalizedSeed, `${roomKey}:${a}`) - tieKey(normalizedSeed, `${roomKey}:${b}`) ||
      a.localeCompare(b),
  );
  return subjects.map((subject, index) => {
    const label = subject.axis === null ? DROP_TEAMMATE_LABEL : DROP_AXIS_LABELS[subject.axis];
    return `${animals[index]} ${label}`;
  });
}
