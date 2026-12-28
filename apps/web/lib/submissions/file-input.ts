import { createHash } from "node:crypto";
import { text } from "node:stream/consumers";

import {
  ApiError,
  ConfigError,
  SUBMISSION_FILE_MAX_BYTES,
  detectSubmissionFileType,
} from "@ud-nexus/core";
import { fromBufferPromise } from "yauzl";

import { assertSafePdf } from "@/lib/uploads/safe-pdf";

const MULTIPART_OVERHEAD = 64 * 1024;
const PDF_MIME = "application/pdf";
const PDF_ONLY_MESSAGE = "Tệp dự thi chỉ nhận PDF.";
const PDF_ONLY_HINT =
  "Xuất tài liệu sang PDF, hoặc dùng đường dẫn Google Drive cho slide, ảnh và video.";
const CONTENT_TYPES_ENTRY = "[Content_Types].xml";
const PPTX_MAIN_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml";

/** Đọc multipart có chặn dung lượng ngay khi nhận, dùng chung cho mọi API nhận một tệp. */
export async function readMultipartForm(request: Request, maxFileBytes = fileSizeLimit()) {
  const contentType = request.headers.get("content-type");
  if (!contentType || !/^multipart\/form-data\s*;/i.test(contentType) || !request.body) {
    throw new ApiError("VALIDATION_ERROR", {
      hint: "Gửi multipart/form-data với một trường file.",
    });
  }

  const limit = maxFileBytes + MULTIPART_OVERHEAD;
  if (Number(request.headers.get("content-length")) > limit) {
    void request.body.cancel().catch(() => {});
    throw new ApiError("FILE_TOO_LARGE");
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        throw new ApiError("FILE_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  let form: FormData;
  try {
    form = await new Response(new Blob(chunks), {
      headers: { "Content-Type": contentType },
    }).formData();
  } catch {
    throw new ApiError("VALIDATION_ERROR", { hint: "Kiểm tra lại cấu trúc multipart của tệp." });
  }
  return { form, size };
}

export async function readFileForm(request: Request) {
  const { form, size } = await readMultipartForm(request);
  const entries = [...form.entries()];
  const value = entries.length === 1 && entries[0]?.[0] === "file" ? { file: entries[0][1] } : {};
  return { value, size };
}

/** Tệp dự thi (API-37): chỉ nhận PDF không có nội dung chạy được. */
export async function readSubmissionPdf(file: File) {
  const upload = await readSubmissionFile(file, PDF_ONLY_HINT);
  if (upload.mimeType !== PDF_MIME) {
    throw new ApiError("INVALID_FILE_TYPE", { message: PDF_ONLY_MESSAGE, hint: PDF_ONLY_HINT });
  }
  await assertSafePdf(upload.bytes);
  return upload;
}

/** Bỏ đường dẫn và ký tự điều khiển khỏi tên tệp do trình duyệt gửi. */
export function cleanFileName(rawName: string): string {
  const name =
    rawName
      .split(/[\\/]/)
      .at(-1)
      ?.replace(/[\p{Cc}\p{Cf}]/gu, "")
      .trim() ?? "";
  if (!name || [...name].length > 255) {
    throw new ApiError("VALIDATION_ERROR", { hint: "Đặt tên tệp ngắn hơn hoặc bằng 255 ký tự." });
  }
  return name;
}

export async function readSubmissionFile(file: File, invalidTypeHint?: string) {
  const invalidType = () =>
    new ApiError("INVALID_FILE_TYPE", invalidTypeHint ? { hint: invalidTypeHint } : undefined);
  if (file.size > fileSizeLimit()) throw new ApiError("FILE_TOO_LARGE");
  if (file.size === 0) throw invalidType();

  const originalName = cleanFileName(file.name);
  const bytes = Buffer.from(await file.arrayBuffer());
  const mimeType = detectSubmissionFileType(originalName, file.type, bytes);
  if (
    !mimeType ||
    (originalName.toLowerCase().endsWith(".pptx") && !(await isPresentation(bytes)))
  ) {
    throw invalidType();
  }
  return {
    bytes,
    mimeType,
    originalName,
    sizeBytes: BigInt(bytes.length),
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

function fileSizeLimit() {
  const raw = process.env.SUBMISSION_FILE_MAX_BYTES?.trim();
  if (!raw) return SUBMISSION_FILE_MAX_BYTES;
  const limit = Number(raw);
  if (!/^\d+$/.test(raw) || limit < 1 || limit > SUBMISSION_FILE_MAX_BYTES) {
    throw new ConfigError(
      "SUBMISSION_FILE_MAX_BYTES không hợp lệ.",
      `Đặt giá trị từ 1 đến ${SUBMISSION_FILE_MAX_BYTES} byte.`,
    );
  }
  return limit;
}

async function isPresentation(bytes: Buffer) {
  try {
    const zip = await fromBufferPromise(bytes, { lazyEntries: true, autoClose: false });
    try {
      let mainPart = false;
      let declaredPart = false;
      for await (const entry of zip.eachEntry()) {
        if (entry.fileName === "ppt/presentation.xml" && entry.uncompressedSize > 0)
          mainPart = true;
        if (entry.fileName !== CONTENT_TYPES_ENTRY) continue;
        // Bound uncompressed metadata. Presentation contents are never inflated here.
        if (entry.uncompressedSize > 256 * 1024) return false;
        const xml = await text(await zip.openReadStreamPromise(entry));
        declaredPart = (xml.match(/<(?:[\w-]+:)?Override\b[^>]*>/g) ?? []).some(
          (tag) =>
            /\bPartName\s*=\s*(['"])\/ppt\/presentation\.xml\1/.test(tag) &&
            tag.includes(PPTX_MAIN_TYPE),
        );
        if (!declaredPart) return false;
      }
      return mainPart && declaredPart;
    } finally {
      zip.close();
    }
  } catch {
    return false;
  }
}
