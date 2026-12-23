import type ExcelJS from "exceljs";

/** Trả tệp Excel tải về; không cho trình duyệt hay proxy lưu lại. */
export async function excelResponse(
  workbook: ExcelJS.Workbook,
  filename: string,
): Promise<Response> {
  const bytes = await workbook.xlsx.writeBuffer();
  return new Response(new Uint8Array(bytes), {
    headers: {
      "cache-control": "private, no-store",
      "content-disposition": `attachment; filename="${filename}"`,
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "x-content-type-options": "nosniff",
    },
  });
}
