import ExcelJS from "exceljs";

import { safeExcelText } from "@/lib/exports/report-workbook";

import type { CompetitionStatisticsReport, StatisticsCounts, StatisticsGroupBy } from "./endpoints";

const GROUP_HEADERS: Readonly<Record<StatisticsGroupBy, string>> = {
  YEAR: "Năm",
  UNIT: "Đơn vị tổ chức",
  UNIVERSITY: "Trường tham gia",
};

const COUNT_HEADERS = [
  "Cuộc thi",
  "Đội",
  "Sinh viên",
  "Bài nộp",
  "Đội có nộp bài",
  "Tỷ lệ đội có nộp bài",
  "Giải",
];
const RATE_COLUMN = 7;

const countCells = (counts: StatisticsCounts) => [
  counts.competitions,
  counts.teams,
  counts.students,
  counts.submissions,
  counts.submittedTeams,
  counts.submissionRate ?? "—",
  counts.awards,
];

export function createStatisticsWorkbook(report: CompetitionStatisticsReport): ExcelJS.Workbook {
  const { filters, options, rows, total, scope } = report;
  const nameOf = (items: readonly { id: string; name: string }[], id: string | null) =>
    id === null
      ? "Tất cả"
      : safeExcelText(items.find((item) => item.id === id)?.name ?? "Không rõ");

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "UD_NEXUS";
  const sheet = workbook.addWorksheet("Thống kê cuộc thi");
  sheet.columns = [{ width: 44 }, ...COUNT_HEADERS.map(() => ({ width: 20 }))];
  sheet.addRow(["THỐNG KÊ CUỘC THI"]).font = { bold: true, size: 14 };
  sheet.addRow(["Phạm vi", scope === "SYSTEM" ? "Toàn hệ thống" : "Đơn vị của tôi"]);
  sheet.addRow(["Năm", filters.year ?? "Tất cả"]);
  sheet.addRow(["Đơn vị tổ chức", nameOf(options.units, filters.organizerUnitId)]);
  sheet.addRow(["Trường tham gia", nameOf(options.universities, filters.universityId)]);
  sheet.addRow([]);
  sheet.addRow([GROUP_HEADERS[filters.groupBy], ...COUNT_HEADERS]).font = { bold: true };
  for (const row of rows) sheet.addRow([safeExcelText(row.label), ...countCells(row)]);
  sheet.addRow(["Tổng (không trùng)", ...countCells(total)]).font = { bold: true };
  sheet.getColumn(RATE_COLUMN).numFmt = "0.0%";
  return workbook;
}
