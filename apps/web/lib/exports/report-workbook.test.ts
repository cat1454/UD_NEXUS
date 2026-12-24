import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

import { createCompetitionReportWorkbook, safeExcelText } from "./report-workbook";

describe("API-107 Excel workbook", () => {
  it.each(["=1+1", "+1+1", "-1+1", "@SUM(A1:A2)", "\t=1+1", "\r=1+1", "\n=1+1"])(
    "escapes untrusted text starting with %j",
    (value) => {
      expect(safeExcelText(value)).toBe(`'${value}`);
    },
  );

  it("keeps benign Vietnamese text unchanged", () => {
    expect(safeExcelText("Đại học Đà Nẵng")).toBe("Đại học Đà Nẵng");
  });

  it("writes escaped strings as text and retains report values in the XLSX", async () => {
    const workbook = createCompetitionReportWorkbook({
      competitionName: '=HYPERLINK("https://example.invalid")',
      roundName: "Vòng 1",
      criteria: ["+Tiêu chí", "Trình bày", "@Khả năng"],
      rows: [
        {
          teamName: "-Đội thử nghiệm",
          universities: ["\tĐại học A", "Đại học B"],
          isInterSchool: true,
          criterionAverages: [8.5, 9, 7.25],
          averageScore: 8.25,
          rank: 1,
          tieNeedsDecision: true,
        },
      ],
    });
    const bytes = await workbook.xlsx.writeBuffer();
    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.load(bytes);

    const overview = reopened.getWorksheet("Tổng quan")!;
    expect(overview.getCell("B2").value).toBe('\'=HYPERLINK("https://example.invalid")');
    expect(overview.getCell("B6").value).toBe(1);
    const details = reopened.getWorksheet("Chi tiết đội")!;
    expect(details.getRow(1).values).toEqual([
      undefined,
      "Tên đội",
      "Trường thành viên",
      "Liên trường",
      "'+Tiêu chí",
      "Trình bày",
      "'@Khả năng",
      "Điểm trung bình",
      "Hạng tạm",
      "Cần Ban tổ chức xếp thứ tự",
    ]);
    expect(details.getCell("A2").value).toBe("'-Đội thử nghiệm");
    expect(details.getCell("B2").value).toBe("'\tĐại học A, Đại học B");
    expect(details.getCell("D2").value).toBe(8.5);
    expect(details.getCell("F2").value).toBe(7.25);
    expect(details.getCell("G2").value).toBe(8.25);
    expect(details.getCell("H2").value).toBe(1);
    expect(details.getCell("A2").type).toBe(ExcelJS.ValueType.String);
  });
});
