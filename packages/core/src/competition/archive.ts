// Giai đoạn và năm tổ chức của cuộc thi trên Cổng thông tin (G01, T-421).
const VIETNAM_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

export const COMPETITION_PHASES = ["ONGOING", "PAST"] as const;
export type CompetitionPhase = (typeof COMPETITION_PHASES)[number];

/** Cuộc thi thành "đã tổ chức" từ khi công bố kết quả; DRAFT không thuộc giai đoạn nào. */
export const COMPETITION_PHASE_STATUSES = {
  ONGOING: ["PUBLISHED", "JUDGING", "RESULTS_STAGED"],
  PAST: ["RESULTS_PUBLISHED", "ARCHIVED"],
} as const satisfies Record<CompetitionPhase, readonly string[]>;

/** Khoảng [start, end) của một năm theo giờ Việt Nam. */
export function vietnamYearRange(year: number): { readonly start: Date; readonly end: Date } {
  const startOf = (value: number) => new Date(Date.UTC(value, 0, 1) - VIETNAM_UTC_OFFSET_MS);
  return { start: startOf(year), end: startOf(year + 1) };
}

/** Năm tổ chức theo ngày mở vòng 1, giờ Việt Nam. */
export function vietnamYearOf(opensAt: Date): number {
  return new Date(opensAt.getTime() + VIETNAM_UTC_OFFSET_MS).getUTCFullYear();
}
