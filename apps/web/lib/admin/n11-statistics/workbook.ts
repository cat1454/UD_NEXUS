import ExcelJS from "exceljs";

import { safeExcelText } from "@/lib/exports/report-workbook";

import { interSchoolMatrix } from "./matrix";
import type { AdminN11Report } from "./endpoints";

const NO_DATA = "—";

/** Ma trận, tỷ lệ theo trường và chỉ số; cùng số liệu với API-129. */
export function createInterSchoolWorkbook(report: AdminN11Report): ExcelJS.Workbook {
  const { metrics, period } = report;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "UD_NEXUS";

  const matrix = workbook.addWorksheet("Ma trận liên trường");
  matrix.columns = [{ width: 44 }, ...report.universities.map(() => ({ width: 12 }))];
  matrix.addRow(["MA TRẬN ĐỘI LIÊN TRƯỜNG"]).font = { bold: true, size: 14 };
  matrix.addRow(["Từ", period.from ?? "Từ đầu"]);
  matrix.addRow(["Đến", period.to ?? "Đến nay"]);
  matrix.addRow([]);
  matrix.addRow(["Trường", ...report.universities.map(({ code }) => safeExcelText(code))]).font = {
    bold: true,
  };
  for (const { university, cells } of interSchoolMatrix(report)) {
    matrix.addRow([
      safeExcelText(`${university.code} · ${university.name}`),
      ...cells.map((count) => count ?? NO_DATA),
    ]);
  }

  const rates = workbook.addWorksheet("Tỷ lệ theo trường");
  rates.columns = [{ width: 44 }, { width: 18 }, { width: 14 }, { width: 22 }];
  rates.addRow(["Trường", "Đội liên trường", "Tổng số đội", "Tỷ lệ liên trường"]).font = {
    bold: true,
  };
  for (const row of metrics.interSchoolRateByUniversity) {
    rates.addRow([
      safeExcelText(row.universityName),
      row.numerator,
      row.denominator,
      row.value ?? NO_DATA,
    ]);
  }
  rates.getColumn(4).numFmt = "0.0%";

  const summary = workbook.addWorksheet("Chỉ số");
  summary.columns = [{ width: 44 }, { width: 14 }, { width: 14 }, { width: 14 }];
  summary.addRow(["Chỉ số", "Tử số", "Mẫu số", "Giá trị"]).font = { bold: true };
  const { dropToTeamRate, firstSubmitValidRate, reportsPer1000Messages, setupDuration } = metrics;
  for (const [label, ratio] of [
    ["Phiên ghép đội lập được đội", dropToTeamRate],
    ["Hồ sơ hợp lệ ngay lần nộp đầu", firstSubmitValidRate],
  ] as const) {
    summary
      .addRow([label, ratio.numerator, ratio.denominator, ratio.value ?? NO_DATA])
      .getCell(4).numFmt = "0.0%";
  }
  summary
    .addRow([
      "Báo cáo trên 1.000 tin nhắn",
      reportsPer1000Messages.reportCount,
      reportsPer1000Messages.messageCount,
      reportsPer1000Messages.value ?? NO_DATA,
    ])
    .getCell(4).numFmt = "0.00";
  summary
    .addRow([
      "Thời gian chuẩn bị cuộc thi trung bình (giờ)",
      NO_DATA,
      setupDuration.sampleSize,
      setupDuration.meanHours ?? NO_DATA,
    ])
    .getCell(4).numFmt = "0.0";
  return workbook;
}
