// Mô hình dữ liệu, cấu trúc trường hồ sơ, trạng thái tự lưu và quy tắc trình bày cho SC-10 (T-074, T-089).
// Thuần TypeScript, không phụ thuộc React DOM để dễ kiểm thử đơn vị.
import {
  SUBMISSION_FILE_MAX_BYTES,
  SUBMISSION_MAX_FIELD_VALUE_LENGTH,
  normalizeDraftLinkUrl,
  type SubmissionFileScanStatus,
  type SubmissionLinkCheckStatus,
  type SubmissionStatus,
  type SubmissionVersionSource,
} from "@ud-nexus/core";

import type {
  ActiveFieldLockItem,
  PreflightCheckItem,
  SubmissionFileItem,
  SubmissionLinkItem,
} from "./api-client";

/** Giới hạn số lượng tệp tối đa mỗi hồ sơ theo contract hiện hành của API-37 (T-083). */
export const SUBMISSION_MAX_FILES_PER_SUBMISSION = 5;
export { SUBMISSION_FILE_MAX_BYTES };

const PDF_MIME = "application/pdf";
export const SUBMISSION_ALLOWED_FILE_ACCEPT = `.pdf,${PDF_MIME}`;
export const SUBMISSION_ALLOWED_FILE_FORMATS_LABEL = "PDF";

/** Thời gian debounce tự lưu sau lần gõ cuối (T-112: 2.5–3 giây). */
export const AUTOSAVE_DEBOUNCE_MS = 2600;

export interface EditorFieldDefinition {
  readonly key: string;
  readonly label: string;
  readonly hint: string;
  readonly placeholder: string;
  readonly multiline: boolean;
  readonly rows?: number;
  readonly maxLength: number;
  readonly section: "overview" | "detail";
}

export interface EditorLinkDefinition {
  readonly key: string;
  readonly label: string;
  readonly hint: string;
  readonly placeholder: string;
}

export const SUBMISSION_TEXT_FIELDS: readonly EditorFieldDefinition[] = [
  {
    key: "solutionTitle",
    label: "Tên đề tài / giải pháp",
    hint: "Ngắn gọn, thể hiện rõ bài toán và hướng giải quyết của đội.",
    placeholder: "Ví dụ: Hệ thống cảnh báo ngập cục bộ theo thời gian thực tại Đà Nẵng",
    multiline: false,
    maxLength: 200,
    section: "overview",
  },
  {
    key: "summary",
    label: "Tóm tắt hồ sơ",
    hint: "Khái quát mục tiêu, điểm mới và giá trị chính trong 3–5 câu để giám khảo nắm nhanh.",
    placeholder: "Trình bày tóm tắt đề tài, đối tượng hưởng lợi và kết quả dự kiến...",
    multiline: true,
    rows: 4,
    maxLength: 1500,
    section: "overview",
  },
  {
    key: "problemStatement",
    label: "Vấn đề & bối cảnh thực tế",
    hint: "Phân tích hiện trạng, nguyên nhân gốc và lý do bài toán cần được giải quyết lúc này.",
    placeholder: "Mô tả rõ thực trạng, số liệu dẫn chứng và phạm vi bài toán đội đang giải...",
    multiline: true,
    rows: 6,
    maxLength: SUBMISSION_MAX_FIELD_VALUE_LENGTH,
    section: "detail",
  },
  {
    key: "proposedSolution",
    label: "Giải pháp đề xuất & phương pháp thực hiện",
    hint: "Trình bày kiến trúc, phương pháp nghiên cứu hoặc sản phẩm thử nghiệm và điểm khác biệt.",
    placeholder:
      "Nêu rõ cách thức hoạt động, công nghệ/phương pháp áp dụng và minh chứng đã thử...",
    multiline: true,
    rows: 7,
    maxLength: SUBMISSION_MAX_FIELD_VALUE_LENGTH,
    section: "detail",
  },
  {
    key: "impactAndFeasibility",
    label: "Tác động, tính khả thi & kế hoạch triển khai",
    hint: "Đánh giá hiệu quả dự kiến, nguồn lực cần thiết, rủi ro chính và lộ trình thực tế.",
    placeholder: "Mô tả lộ trình triển khai, tiêu chí đo lường hiệu quả và khả năng mở rộng...",
    multiline: true,
    rows: 5,
    maxLength: SUBMISSION_MAX_FIELD_VALUE_LENGTH,
    section: "detail",
  },
];

/** Tên trường cho người đọc bài; bài cũ có trường lạ thì hiện khóa đã bỏ gạch dưới. */
export function submissionFieldLabel(key: string): string {
  return (
    [...SUBMISSION_TEXT_FIELDS, ...SUBMISSION_LINK_FIELDS].find((field) => field.key === key)
      ?.label ?? key.replaceAll("_", " ")
  );
}

/** Xếp nội dung bài theo thứ tự của biểu mẫu nộp, trường lạ đứng cuối. */
export function submissionFieldEntries(
  fields: Readonly<Record<string, string>>,
): readonly (readonly [string, string])[] {
  const order = SUBMISSION_TEXT_FIELDS.map((field) => field.key);
  const rank = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  return Object.entries(fields).toSorted(([a], [b]) => rank(a) - rank(b));
}

export const SUBMISSION_LINK_FIELDS: readonly EditorLinkDefinition[] = [
  {
    key: "slideUrl",
    label: "Đường dẫn bản trình bày (Slide / Báo cáo)",
    hint: "Dùng đường dẫn https:// ở chế độ công khai để giám khảo mở xem trực tiếp.",
    placeholder: "https://drive.google.com/file/d/...",
  },
  {
    key: "repoUrl",
    label: "Đường dẫn mã nguồn / nguyên mẫu",
    hint: "Ví dụ kho GitHub công khai, nguyên mẫu Figma hoặc trang giới thiệu sản phẩm.",
    placeholder: "https://github.com/...",
  },
  {
    key: "demoUrl",
    label: "Đường dẫn video / tài liệu minh họa bổ sung",
    hint: "Tùy chọn: video chạy thử, bộ dữ liệu mẫu hoặc phụ lục nghiên cứu.",
    placeholder: "https://docs.google.com/document/d/...",
  },
];

const KNOWN_TEXT_FIELD_KEYS = new Set(SUBMISSION_TEXT_FIELDS.map((item) => item.key));
const KNOWN_LINK_FIELD_KEYS = new Set(SUBMISSION_LINK_FIELDS.map((item) => item.key));

export interface DraftEditorContent {
  readonly fields: Record<string, string>;
  readonly linkValues: Record<string, string>;
}

/** Chuyển dữ liệu `fields` + `links` từ API về trạng thái ô nhập, bảo toàn mọi khóa phụ ngoài cấu hình mặc định. */
export function buildDraftContentFromServer(
  serverFields: Readonly<Record<string, string>>,
  serverLinks: readonly SubmissionLinkItem[],
): DraftEditorContent {
  const fields: Record<string, string> = {};
  for (const def of SUBMISSION_TEXT_FIELDS) {
    fields[def.key] = serverFields[def.key] ?? "";
  }
  for (const [key, value] of Object.entries(serverFields)) {
    if (!KNOWN_TEXT_FIELD_KEYS.has(key)) {
      fields[key] = value;
    }
  }

  const linkValues: Record<string, string> = {};
  for (const def of SUBMISSION_LINK_FIELDS) {
    linkValues[def.key] = "";
  }
  for (const link of serverLinks) {
    linkValues[link.fieldKey] = link.url;
  }

  return { fields, linkValues };
}

export function listExtraFieldKeys(fields: Readonly<Record<string, string>>): string[] {
  return Object.keys(fields)
    .filter((key) => !KNOWN_TEXT_FIELD_KEYS.has(key))
    .sort((a, b) => a.localeCompare(b));
}

export function listExtraLinkKeys(linkValues: Readonly<Record<string, string>>): string[] {
  return Object.keys(linkValues)
    .filter((key) => !KNOWN_LINK_FIELD_KEYS.has(key))
    .sort((a, b) => a.localeCompare(b));
}

export function validateLinkValues(
  linkValues: Readonly<Record<string, string>>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const [key, rawValue] of Object.entries(linkValues)) {
    const trimmed = rawValue.trim();
    if (trimmed === "") continue;
    if (normalizeDraftLinkUrl(trimmed) === null) {
      errors[key] = "Đường dẫn phải bắt đầu bằng https:// và có tên miền hợp lệ.";
    }
  }
  return errors;
}

export function serializeDraftForApi(content: DraftEditorContent): {
  readonly fields: Record<string, string>;
  readonly links: { readonly fieldKey: string; readonly url: string }[];
  readonly linkErrors: Record<string, string>;
} {
  const linkErrors = validateLinkValues(content.linkValues);

  const fields: Record<string, string> = {};
  for (const key of Object.keys(content.fields).sort()) {
    const value = content.fields[key] ?? "";
    if (value !== "" || KNOWN_TEXT_FIELD_KEYS.has(key)) {
      fields[key] = value;
    }
  }

  const links: { fieldKey: string; url: string }[] = [];
  for (const key of Object.keys(content.linkValues).sort()) {
    const raw = (content.linkValues[key] ?? "").trim();
    if (raw === "") continue;
    const normalized = normalizeDraftLinkUrl(raw);
    if (normalized !== null) {
      links.push({ fieldKey: key, url: normalized.url });
    }
  }

  return { fields, links, linkErrors };
}

export function areDraftContentsEqual(a: DraftEditorContent, b: DraftEditorContent): boolean {
  const fieldKeys = new Set([...Object.keys(a.fields), ...Object.keys(b.fields)]);
  for (const key of fieldKeys) {
    if ((a.fields[key] ?? "") !== (b.fields[key] ?? "")) {
      return false;
    }
  }

  const linkKeys = new Set([...Object.keys(a.linkValues), ...Object.keys(b.linkValues)]);
  for (const key of linkKeys) {
    if ((a.linkValues[key] ?? "").trim() !== (b.linkValues[key] ?? "").trim()) {
      return false;
    }
  }
  return true;
}

export type SaveUiState =
  | { readonly phase: "idle" }
  | { readonly phase: "dirty" }
  | { readonly phase: "saving"; readonly mode: "AUTOSAVE" | "MANUAL" }
  | { readonly phase: "saved"; readonly savedAtIso: string; readonly version: number }
  | { readonly phase: "rate_limited"; readonly retryAfterSeconds: number }
  | { readonly phase: "offline" }
  | {
      readonly phase: "conflict";
      readonly currentVersion: number;
      readonly recoveryVersion: number;
    }
  | { readonly phase: "version_limit_reached"; readonly message: string; readonly hint: string }
  | { readonly phase: "payload_too_large"; readonly message: string }
  | { readonly phase: "error"; readonly message: string; readonly hint: string };

export const VERSION_SOURCE_LABELS: Record<
  SubmissionVersionSource,
  { readonly label: string; readonly tone: "info" | "success" | "warning" | "muted" }
> = {
  AUTOSAVE: { label: "Tự lưu", tone: "muted" },
  MANUAL: { label: "Lưu thủ công", tone: "info" },
  LOCAL_RECOVERY: { label: "Bản khôi phục", tone: "warning" },
  OFFICIAL: { label: "Đã nộp chính thức", tone: "success" },
  LINK_FIX: { label: "Sửa đường dẫn", tone: "warning" },
  DROP_TAKEAWAY: { label: "Từ Phiên ghép đội", tone: "info" },
};

export const LINK_CHECK_STATUS_LABELS: Record<
  SubmissionLinkCheckStatus,
  { readonly label: string; readonly tone: "muted" | "success" | "warning" | "danger" }
> = {
  PENDING: { label: "Chưa kiểm tra công khai", tone: "muted" },
  PUBLIC_OK: { label: "Công khai hợp lệ", tone: "success" },
  PRIVATE: { label: "Đang hạn chế quyền xem", tone: "danger" },
  BLOCKED_DOMAIN: { label: "Tên miền chưa được phép", tone: "danger" },
  UNREACHABLE: { label: "Không truy cập được", tone: "warning" },
};

export interface FileScanStatusPresentation {
  readonly label: string;
  readonly description: string;
  readonly tone: "muted" | "success" | "warning" | "danger";
  readonly icon: "clock" | "check" | "alert" | "x";
}

export const FILE_SCAN_STATUS_LABELS: Record<SubmissionFileScanStatus, FileScanStatusPresentation> =
  {
    PENDING: {
      label: "Đang chờ kiểm tra an toàn",
      description:
        "Hệ thống chưa kiểm tra xong tệp này. Chưa thể tải xuống hoặc nộp chính thức cho tới khi tệp đạt trạng thái An toàn.",
      tone: "warning",
      icon: "clock",
    },
    CLEAN: {
      label: "An toàn",
      description: "Tệp đã được kiểm tra an toàn và có thể tải xuống.",
      tone: "success",
      icon: "check",
    },
    INFECTED: {
      label: "Không an toàn",
      description:
        "Tệp bị chặn vì không đạt kiểm tra an toàn. Không thể tải xuống hoặc nộp chính thức; hãy xóa và thay bằng tệp PDF khác.",
      tone: "danger",
      icon: "x",
    },
  };

export function describeFileScanStatus(status: string): FileScanStatusPresentation {
  if (status === "PENDING" || status === "CLEAN" || status === "INFECTED") {
    return FILE_SCAN_STATUS_LABELS[status];
  }
  return {
    label: "Lỗi kiểm tra an toàn",
    description: "Chưa biết kết quả kiểm tra an toàn. Chưa thể tải xuống cho tới khi có kết quả.",
    tone: "danger",
    icon: "alert",
  };
}

export type ClientFileValidationErrorReason = "LIMIT" | "EMPTY" | "SIZE" | "TYPE" | "NAME";

export type ClientFileValidationResult =
  | { readonly valid: true }
  | {
      readonly valid: false;
      readonly reason: ClientFileValidationErrorReason;
      readonly message: string;
      readonly hint: string;
    };

/**
 * Kiểm tra nhanh phía trình duyệt để cải thiện UX trước khi gọi API-37.
 * Máy chủ vẫn là nguồn xác thực cuối cùng (kiểm chữ ký, cấu trúc PDF và giới hạn lưu trữ).
 */
export function validateSubmissionFileForUpload(
  file: Pick<File, "name" | "size" | "type">,
  currentFileCount: number,
  maxFiles = SUBMISSION_MAX_FILES_PER_SUBMISSION,
  maxBytes = SUBMISSION_FILE_MAX_BYTES,
): ClientFileValidationResult {
  if (currentFileCount >= maxFiles) {
    return {
      valid: false,
      reason: "LIMIT",
      message: `Hồ sơ đã đạt giới hạn tối đa ${maxFiles} tệp đính kèm.`,
      hint: "Xóa bớt tệp chưa nằm trong bản nộp chính thức trước khi tải tệp mới.",
    };
  }

  const baseName = file.name.split(/[\\/]/).at(-1)?.trim() ?? "";
  if (!baseName || [...baseName].length > 255) {
    return {
      valid: false,
      reason: "NAME",
      message: "Tên tệp không hợp lệ hoặc vượt quá 255 ký tự.",
      hint: "Đổi tên tệp ngắn gọn hơn rồi chọn tải lên lại.",
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      reason: "EMPTY",
      message: "Tệp được chọn đang rỗng (0 byte).",
      hint: "Kiểm tra lại nội dung tệp rồi chọn một tệp hợp lệ để tải lên.",
    };
  }

  if (file.size > maxBytes) {
    return {
      valid: false,
      reason: "SIZE",
      message: `Dung lượng tệp (${formatFileSize(file.size)}) vượt quá giới hạn ${formatFileSize(maxBytes)}.`,
      hint: `Nén hoặc tách nhỏ tệp sao cho không vượt quá ${formatFileSize(maxBytes)} mỗi tệp.`,
    };
  }

  const dotIndex = baseName.lastIndexOf(".");
  const ext = dotIndex > 0 ? baseName.slice(dotIndex + 1).toLowerCase() : "";
  if (ext !== "pdf") {
    return {
      valid: false,
      reason: "TYPE",
      message: `Tệp "${baseName}" không phải PDF.`,
      hint: "Xuất tài liệu sang PDF, hoặc dùng đường dẫn Google Drive cho slide, ảnh và video.",
    };
  }

  const declaredMime = (file.type ?? "").trim().toLowerCase();
  if (declaredMime && declaredMime !== PDF_MIME && declaredMime !== "application/octet-stream") {
    return {
      valid: false,
      reason: "TYPE",
      message: `Loại tệp khai báo (${file.type}) không khớp với phần mở rộng .${ext}.`,
      hint: `Kiểm tra lại tệp nguồn và chỉ tải lên định dạng ${SUBMISSION_ALLOWED_FILE_FORMATS_LABEL}.`,
    };
  }

  return { valid: true };
}

export function formatFileTypeLabel(mimeType: string, originalName: string): string {
  const normalizedMime = mimeType.trim().toLowerCase();
  if (normalizedMime === "application/pdf") return "PDF";
  if (
    normalizedMime === "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  ) {
    return "PPTX";
  }
  if (normalizedMime === "image/png") return "PNG";
  if (normalizedMime === "image/jpeg") return "JPEG";

  const ext = originalName.includes(".")
    ? originalName.slice(originalName.lastIndexOf(".") + 1)
    : "";
  const upperExt = ext.trim().toUpperCase();
  if (upperExt === "JPG") return "JPEG";
  return upperExt || "Tệp";
}

export function getFileActionState(
  file: Pick<SubmissionFileItem, "scanStatus">,
  editable: boolean,
): {
  readonly canDownload: boolean;
  readonly downloadReason: string | null;
  readonly canDelete: boolean;
  readonly deleteReason: string | null;
} {
  const canDownload = file.scanStatus === "CLEAN";
  const downloadReason = canDownload
    ? null
    : file.scanStatus === "PENDING"
      ? "Chưa thể tải xuống khi tệp đang chờ kiểm tra an toàn."
      : file.scanStatus === "INFECTED"
        ? "Tệp bị chặn tải xuống vì không đạt kiểm tra an toàn."
        : "Không thể tải xuống do trạng thái kiểm tra an toàn chưa hợp lệ.";

  const canDelete = editable;
  const deleteReason = editable ? null : "Không thể xóa tệp khi hồ sơ đang bị khóa chỉnh sửa.";

  return { canDownload, downloadReason, canDelete, deleteReason };
}

export function findNonCleanFiles(files: readonly SubmissionFileItem[]): SubmissionFileItem[] {
  return files.filter((file) => file.scanStatus !== "CLEAN");
}

export function hasPendingFiles(files: readonly SubmissionFileItem[]): boolean {
  return files.some((file) => file.scanStatus === "PENDING");
}

export function buildFilesSignature(files: readonly SubmissionFileItem[]): string {
  return [...files]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((file) => `${file.id}:${file.scanStatus}`)
    .join("|");
}

/**
 * Sắp xếp mục kiểm tra tiền nộp theo mức độ ưu tiên:
 * 1) Chưa đạt mức chặn nộp (`BLOCKING` & `!ok`)
 * 2) Cảnh báo (`WARNING` & `!ok`)
 * 3) Đã đạt (`ok`)
 */
export function sortPreflightChecks(
  checks: readonly PreflightCheckItem[],
): readonly PreflightCheckItem[] {
  const rank = (item: PreflightCheckItem): number => {
    if (!item.ok && item.severity === "BLOCKING") return 0;
    if (!item.ok && item.severity === "WARNING") return 1;
    return 2;
  };
  return [...checks].sort((a, b) => rank(a) - rank(b));
}

export function resolvePreflightJumpTarget(
  checkKey: string,
  teamId: string,
): { readonly label: string; readonly href?: string; readonly sectionId?: string } | null {
  switch (checkKey) {
    case "TEAM_SIZE":
    case "INTER_SCHOOL":
    case "MEMBER_VERIFIED":
      return {
        label: "Mở Không gian đội",
        href: `/teams/${teamId}`,
      };
    case "LINK_PUBLIC":
      return {
        label: "Đến mục đường dẫn",
        sectionId: "section-submission-links",
      };
    case "FILE_FORMAT":
      return {
        label: "Đến mục tệp đính kèm",
        sectionId: "section-submission-files",
      };
    default:
      return null;
  }
}

export function getFieldDisplayLabel(fieldKey: string): string {
  const textField = SUBMISSION_TEXT_FIELDS.find((item) => item.key === fieldKey);
  if (textField !== undefined) return textField.label;
  const linkField = SUBMISSION_LINK_FIELDS.find((item) => item.key === fieldKey);
  if (linkField !== undefined) return linkField.label;
  return fieldKey;
}

export function isForeignLock(
  lock: ActiveFieldLockItem | undefined,
  currentUserId: string,
): lock is ActiveFieldLockItem {
  return lock !== undefined && lock.lockedByUserId !== currentUserId;
}

export function pruneExpiredLocks(
  locks: readonly ActiveFieldLockItem[],
  referenceNowMs: number,
): readonly ActiveFieldLockItem[] {
  return locks.filter((lock) => {
    const expiresMs = Date.parse(lock.expiresAt);
    return Number.isNaN(expiresMs) || expiresMs > referenceNowMs;
  });
}

export function resolveWorkspaceEditability(input: {
  readonly submissionStatus: SubmissionStatus;
  readonly teamStatus: string;
  readonly roundStatus?: string | null;
  readonly serverReportedDeadlinePassed: boolean;
}): { readonly editable: boolean; readonly reason: string | null } {
  if (input.teamStatus === "WITHDRAWN") {
    return {
      editable: false,
      reason: "Đội đã rút khỏi cuộc thi nên hồ sơ chỉ có thể xem ở chế độ chỉ đọc.",
    };
  }
  if (input.submissionStatus === "UNDER_REVIEW") {
    return {
      editable: false,
      reason: "Hồ sơ đã chuyển sang giai đoạn chấm nên không thể chỉnh sửa nội dung.",
    };
  }
  if (input.submissionStatus === "LINK_FIX_REQUIRED") {
    return {
      editable: false,
      reason:
        "Hồ sơ đang trong 24 giờ sửa đường dẫn lỗi. Không thể lưu hoặc khôi phục toàn bộ bản nháp ở giai đoạn này.",
    };
  }
  if (input.serverReportedDeadlinePassed) {
    return {
      editable: false,
      reason: "Đã quá hạn nộp bài theo giờ máy chủ nên hồ sơ chỉ ở chế độ chỉ đọc.",
    };
  }
  if (
    input.roundStatus !== undefined &&
    input.roundStatus !== null &&
    input.roundStatus !== "OPEN"
  ) {
    return {
      editable: false,
      reason: "Vòng thi hiện không ở trạng thái mở nhận hồ sơ.",
    };
  }
  return { editable: true, reason: null };
}

export function formatVietnamDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatVietnamTimeShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
