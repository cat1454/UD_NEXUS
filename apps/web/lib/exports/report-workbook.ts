import ExcelJS from "exceljs";

export interface CompetitionReportRow {
  readonly teamName: string;
  readonly universities: readonly string[];
  readonly isInterSchool: boolean;
  readonly criterionAverages: readonly number[];
  readonly averageScore: number;
  readonly rank: number;
  readonly tieNeedsDecision: boolean;
}

export interface CompetitionReportData {
  readonly competitionName: string;
  readonly roundName: string;
  readonly criteria: readonly string[];
  readonly rows: readonly CompetitionReportRow[];
}

export function safeExcelText(value: string): string {
  return /^[=+\-@\t\r\n]/u.test(value) ? `'${value}` : value;
}

export function createCompetitionReportWorkbook(data: CompetitionReportData) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "UD_NEXUS";

  const interSchoolCount = data.rows.filter((row) => row.isInterSchool).length;
  const overview = workbook.addWorksheet("Tổng quan");
  overview.columns = [{ width: 34 }, { width: 54 }];
  overview.addRow(["BÁO CÁO CẤP TRƯỜNG"]);
  overview.addRow(["Cuộc thi", safeExcelText(data.competitionName)]);
  overview.addRow(["Vòng thi", safeExcelText(data.roundName)]);
  overview.addRow(["Số đội đủ điều kiện xếp hạng", data.rows.length]);
  overview.addRow(["Số đội liên trường", interSchoolCount]);
  overview.addRow(["Tỷ lệ đội liên trường", interSchoolCount / data.rows.length]);
  overview.getCell("B6").numFmt = "0.00%";
  overview.getRow(1).font = { bold: true, size: 14 };
  overview.getColumn(1).font = { bold: true };

  const details = workbook.addWorksheet("Chi tiết đội");
  details.views = [{ state: "frozen", ySplit: 1 }];
  const headers = [
    "Tên đội",
    "Trường thành viên",
    "Liên trường",
    ...data.criteria.map(safeExcelText),
    "Điểm trung bình",
    "Hạng tạm",
    "Cần Ban tổ chức xếp thứ tự",
  ];
  details.addRow(headers);
  details.getRow(1).font = { bold: true };
  details.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: headers.length },
  };
  details.columns = [
    { width: 30 },
    { width: 42 },
    { width: 14 },
    ...data.criteria.map(() => ({ width: 16, style: { numFmt: "0.00" } })),
    { width: 18, style: { numFmt: "0.00" } },
    { width: 12 },
    { width: 22 },
  ];
  for (const row of data.rows) {
    details.addRow([
      safeExcelText(row.teamName),
      // The source query already deduplicates university IDs. Do not deduplicate by display name:
      // distinct universities may legally share the same name.
      safeExcelText(row.universities.join(", ")),
      row.isInterSchool ? "Có" : "Không",
      ...row.criterionAverages,
      row.averageScore,
      row.rank,
      row.tieNeedsDecision ? "Có" : "Không",
    ]);
  }

  return workbook;
}
