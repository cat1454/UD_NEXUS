import { ApiError } from "@ud-nexus/core";
import { inspectPdf, type PdfRejection } from "@ud-nexus/core/pdf";

const REJECTIONS: Readonly<Record<PdfRejection, { message: string; hint: string }>> = {
  ACTIVE_CONTENT: {
    message: "PDF có nội dung chạy được hoặc tệp đính kèm bên trong.",
    hint: "Mở tệp gốc, xuất lại sang PDF, bỏ biểu mẫu, đa phương tiện và tệp đính kèm rồi tải lại.",
  },
  ENCRYPTED: {
    message: "PDF đang đặt mật khẩu hoặc giới hạn quyền.",
    hint: "Xuất lại PDF không đặt mật khẩu rồi tải lại.",
  },
  UNREADABLE: {
    message: "Không đọc được cấu trúc của tệp PDF.",
    hint: "Mở tệp gốc, xuất lại sang PDF rồi tải lại.",
  },
};

/** Dùng chung cho tệp dự thi (API-37) và thể lệ (API-86). */
export async function assertSafePdf(bytes: Uint8Array): Promise<void> {
  const result = await inspectPdf(bytes);
  if (!result.ok) throw new ApiError("INVALID_FILE_TYPE", REJECTIONS[result.reason]);
}
