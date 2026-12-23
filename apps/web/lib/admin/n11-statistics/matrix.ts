import type { AdminN11Report } from "./endpoints";

type University = AdminN11Report["universities"][number];

export interface MatrixRow {
  readonly university: University;
  /** Số đội có thành viên của cả hai trường; `null` ở đường chéo. */
  readonly cells: readonly (number | null)[];
}

const pairKey = (first: string, second: string) => [first, second].sort().join("|");

/** Trải danh sách cặp trường của API-129 thành ma trận đối xứng, dùng cho màn hình và Excel. */
export function interSchoolMatrix({
  universities,
  pairs,
}: Pick<AdminN11Report, "universities" | "pairs">): readonly MatrixRow[] {
  const counts = new Map(
    pairs.map(({ universityIds: [first, second], teamCount }) => [
      pairKey(first, second),
      teamCount,
    ]),
  );
  return universities.map((university) => ({
    university,
    cells: universities.map(({ universityId }) =>
      universityId === university.universityId
        ? null
        : (counts.get(pairKey(university.universityId, universityId)) ?? 0),
    ),
  }));
}
