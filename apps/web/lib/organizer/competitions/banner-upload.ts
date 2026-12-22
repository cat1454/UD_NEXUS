import { ApiError } from "@ud-nexus/core";

export const MAX_BANNER_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_MULTIPART_OVERHEAD_BYTES = 64 * 1024;

export type BannerImageMimeType = "image/png" | "image/jpeg" | "image/webp";
export type BannerImageExtension = "png" | "jpg" | "webp";

export interface ValidatedBannerImage {
  readonly bytes: Uint8Array;
  readonly contentType: BannerImageMimeType;
  readonly ext: BannerImageExtension;
}

const INVALID_BANNER_HINT = "Chỉ nhận ảnh PNG, JPEG hoặc WebP hợp lệ (tối đa 5 MiB).";

/** Xác định định dạng ảnh bìa dựa trên chữ ký byte đầu (magic bytes), chặn SVG/HTML giả mạo. */
export function detectBannerImageType(
  bytes: Uint8Array,
): { readonly contentType: BannerImageMimeType; readonly ext: BannerImageExtension } | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { contentType: "image/png", ext: "png" };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: "image/jpeg", ext: "jpg" };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return { contentType: "image/webp", ext: "webp" };
  }
  return null;
}

export async function readBannerImageMultipart(request: Request): Promise<ValidatedBannerImage> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\s*;\s*boundary=(?:"[^"]+"|[^;\s]+)(?:;|$)/i.test(contentType)) {
    throw new ApiError("INVALID_FILE_TYPE", {
      hint: "Gửi đúng multipart/form-data với một trường file.",
    });
  }

  const maxBodyBytes = MAX_BANNER_IMAGE_BYTES + MAX_MULTIPART_OVERHEAD_BYTES;
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBodyBytes) {
    void request.body?.cancel().catch(() => {});
    throw new ApiError("FILE_TOO_LARGE", { hint: "Ảnh bìa cuộc thi tối đa 5 MiB." });
  }
  if (request.body === null) {
    throw new ApiError("INVALID_FILE_TYPE", { hint: "Ảnh bìa không được để trống." });
  }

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
        throw new ApiError("FILE_TOO_LARGE", { hint: "Ảnh bìa cuộc thi tối đa 5 MiB." });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bodyBytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bodyBytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const headers = new Headers(request.headers);
  headers.delete("content-length");
  const parsedRequest = new Request(request.url, { method: "POST", headers, body: bodyBytes });
  let formData: FormData;
  try {
    formData = await parsedRequest.formData();
  } catch {
    throw new ApiError("INVALID_FILE_TYPE", { hint: "Thân multipart không hợp lệ." });
  }

  const entries = [...formData.entries()];
  if (entries.length !== 1 || entries[0]?.[0] !== "file" || !(entries[0][1] instanceof File)) {
    throw new ApiError("INVALID_FILE_TYPE", { hint: "Chỉ nhận đúng một trường file." });
  }
  const file = entries[0][1];
  if (file.size === 0) {
    throw new ApiError("INVALID_FILE_TYPE", { hint: "Ảnh bìa không được để trống." });
  }
  if (file.size > MAX_BANNER_IMAGE_BYTES) {
    throw new ApiError("FILE_TOO_LARGE", { hint: "Ảnh bìa cuộc thi tối đa 5 MiB." });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectBannerImageType(bytes);
  if (detected === null) {
    throw new ApiError("INVALID_FILE_TYPE", { hint: INVALID_BANNER_HINT });
  }

  return { bytes, contentType: detected.contentType, ext: detected.ext };
}
