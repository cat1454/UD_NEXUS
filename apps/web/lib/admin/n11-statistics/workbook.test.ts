import { describe, expect, it } from "vitest";

import type { AdminN11Report } from "./endpoints";
import { interSchoolMatrix } from "./matrix";
import { createInterSchoolWorkbook } from "./workbook";

const [A, B, C] = ["a", "b", "c"] as const;
const REPORT: AdminN11Report = {
  period: { from: null, to: null },
  universities: [
    { universityId: A, code: "DUT", name: "=Bách khoa" },
    { universityId: B, code: "DUE", name: "Kinh tế" },
    { universityId: C, code: "VKU", name: "Việt Hàn" },
  ],
  pairs: [
    { universityIds: [C, A], teamCount: 4 },
    { universityIds: [A, B], teamCount: 1 },
  ],
  metrics: {
    dropToTeamRate: { numerator: 1, denominator: 2, value: 0.5 },
    interSchoolRateByUniversity: [
      { universityId: A, universityName: "=Bách khoa", numerator: 5, denominator: 8, value: 0.625 },
    ],
    firstSubmitValidRate: { numerator: 0, denominator: 0, value: null },
    reportsPer1000Messages: { reportCount: 2, messageCount: 500, value: 4 },
    setupDuration: {
      meanHours: 24.5,
      sampleSize: 3,
      draftCount: 0,
      publishedAuditMissingCount: 0,
    },
  },
  dataQuality: {
    firstSubmitLegacyUnknown: 0,
    firstSubmitUnobservable: 0,
    dropTeamsExcludedMissingSource: 0,
  },
};

describe("ma trận liên trường (T-129)", () => {
  it("đối xứng, đường chéo trống, cặp không có đội là 0", () => {
    expect(interSchoolMatrix(REPORT).map((row) => row.cells)).toEqual([
      [null, 1, 4],
      [1, null, 0],
      [4, 0, null],
    ]);
  });

  it("Excel cùng số liệu với màn hình và không có ô công thức", () => {
    const workbook = createInterSchoolWorkbook(REPORT);
    const matrix = workbook.getWorksheet("Ma trận liên trường")!;
    const cells = (row: number) => (matrix.getRow(row).values as unknown[]).slice(1);
    expect(cells(5)).toEqual(["Trường", "DUT", "DUE", "VKU"]);
    expect(cells(6)).toEqual(["DUT · =Bách khoa", "—", 1, 4]);
    expect(cells(8)).toEqual(["VKU · Việt Hàn", 4, 0, "—"]);

    const rates = workbook.getWorksheet("Tỷ lệ theo trường")!.getRow(2);
    expect((rates.values as unknown[]).slice(1)).toEqual(["'=Bách khoa", 5, 8, 0.625]);
    const summary = workbook.getWorksheet("Chỉ số")!;
    expect(summary.getRow(3).getCell(4).value).toBe("—");
    expect(summary.getRow(4).getCell(4).value).toBe(4);
  });
});
