import { ApiError } from "@ud-nexus/core";

export const MAX_RULES_PDF_BYTES = 20 * 1024 * 1024;
const MAX_MULTIPART_OVERHEAD_BYTES = 64 * 1024;

export async function readRulesPdfMultipart(request: Request): Promise<Uint8Array> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\s*;\s*boundary=(?:"[^"]+"|[^;\s]+)(?:;|$)/i.test(contentType)) {
    throw invalidFile("Gửi đúng multipart/form-data với một trường file.");
  }

  const maxBodyBytes = MAX_RULES_PDF_BYTES + MAX_MULTIPART_OVERHEAD_BYTES;
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBodyBytes) {
    void request.body?.cancel().catch(() => {});
    throw new ApiError("FILE_TOO_LARGE");
  }
  if (request.body === null) throw invalidFile("Tệp PDF không được để trống.");

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBodyBytes) {
        void reader.cancel().catch(() => {});
        throw new ApiError("FILE_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const headers = new Headers(request.headers);
  headers.delete("content-length");
  const parsedRequest = new Request(request.url, { method: "POST", headers, body: bytes });
  let formData: FormData;
  try {
    formData = await parsedRequest.formData();
  } catch {
    throw invalidFile("Thân multipart không hợp lệ hoặc thiếu boundary.");
  }

  const entries = [...formData.entries()];
  if (entries.length !== 1 || entries[0]?.[0] !== "file" || !(entries[0][1] instanceof File)) {
    throw invalidFile("Chỉ nhận đúng một trường file.");
  }
  const file = entries[0][1];
  if (file.size === 0) throw invalidFile("Tệp PDF không được để trống.");
  if (file.size > MAX_RULES_PDF_BYTES) throw new ApiError("FILE_TOO_LARGE");
  if (file.type.toLowerCase() !== "application/pdf" || !file.name.toLowerCase().endsWith(".pdf")) {
    throw invalidFile("Chỉ nhận tệp có MIME application/pdf và phần mở rộng .pdf.");
  }

  const pdfBytes = new Uint8Array(await file.arrayBuffer());
  if (
    pdfBytes.length < 5 ||
    pdfBytes[0] !== 0x25 ||
    pdfBytes[1] !== 0x50 ||
    pdfBytes[2] !== 0x44 ||
    pdfBytes[3] !== 0x46 ||
    pdfBytes[4] !== 0x2d
  ) {
    throw invalidFile("Nội dung tệp không có chữ ký PDF hợp lệ.");
  }
  return pdfBytes;
}

function invalidFile(hint: string): ApiError {
  return new ApiError("INVALID_FILE_TYPE", { hint });
}
