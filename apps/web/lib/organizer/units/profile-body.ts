// Thân của API-77, API-78: JSON khi minh chứng là đường dẫn, multipart khi gửi kèm tệp minh chứng. Tệp đi
// cùng hồ sơ trong một lượt gửi, nên không có lúc hồ sơ chờ duyệt mà thiếu minh chứng.
import { randomUUID } from "node:crypto";

import { ApiError, UNIT_EVIDENCE_MAX_BYTES } from "@ud-nexus/core";

import { DEFAULT_MAX_JSON_BODY_BYTES, readJsonBody } from "@/lib/api/route";
import { detectBannerImageType } from "@/lib/organizer/competitions/banner-upload";
import { cleanFileName, readMultipartForm } from "@/lib/submissions/file-input";
import { assertSafePdf } from "@/lib/uploads/safe-pdf";

export const PROFILE_FIELD = "profile";
export const EVIDENCE_FIELD = "evidence";
const PDF_SIGNATURE = "%PDF-";
const INVALID_EVIDENCE_HINT = "Chỉ nhận PDF hoặc ảnh PNG, JPEG, WebP (tối đa 10 MB).";

export async function readUnitProfileBody(request: Request) {
  if (!/^multipart\/form-data\s*;/i.test(request.headers.get("content-type") ?? "")) {
    return (
      (await readJsonBody(request, DEFAULT_MAX_JSON_BODY_BYTES)) ?? { value: undefined, size: 0 }
    );
  }
  const { form, size } = await readMultipartForm(request, UNIT_EVIDENCE_MAX_BYTES);
  const profile = form.getAll(PROFILE_FIELD);
  const evidence = form.getAll(EVIDENCE_FIELD);
  const isKnownShape =
    profile.length === 1 && evidence.length <= 1 && [...form.keys()].length === 1 + evidence.length;
  if (!isKnownShape || typeof profile[0] !== "string") throw invalidForm();
  const value = parseProfile(profile[0]);
  return { value: evidence.length === 0 ? value : { ...value, evidenceFile: evidence[0] }, size };
}

function parseProfile(text: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw invalidForm();
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalidForm();
  return value as Record<string, unknown>;
}

const invalidForm = () =>
  new ApiError("VALIDATION_ERROR", {
    hint: "Gửi multipart/form-data với trường profile (JSON) và trường evidence (tệp).",
  });

/** Xác định định dạng theo nội dung tệp, không tin phần mở rộng hay MIME do trình duyệt gửi. */
export async function readEvidenceFile(file: File) {
  const name = cleanFileName(file.name);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isPdf = new TextDecoder("latin1").decode(bytes.subarray(0, 5)) === PDF_SIGNATURE;
  const type = isPdf
    ? { contentType: "application/pdf", ext: "pdf" }
    : detectBannerImageType(bytes);
  if (type === null) throw new ApiError("INVALID_FILE_TYPE", { hint: INVALID_EVIDENCE_HINT });
  if (isPdf) await assertSafePdf(bytes);
  const key = `organizer-units/evidence/${randomUUID()}.${type.ext}`;
  return { key, name, bytes, contentType: type.contentType };
}
