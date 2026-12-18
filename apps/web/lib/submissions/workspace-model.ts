// Mô hình dữ liệu, cấu trúc trường hồ sơ, trạng thái tự lưu và quy tắc trình bày cho SC-10 (T-074).
// Thuần TypeScript, không phụ thuộc React DOM để dễ kiểm thử đơn vị.
import {
  SUBMISSION_MAX_FIELD_VALUE_LENGTH,
  normalizeDraftLinkUrl,
  type SubmissionLinkCheckStatus,
  type SubmissionStatus,
  type SubmissionVersionSource,
} from "@ud-nexus/core";

import type { ActiveFieldLockItem, PreflightCheckItem, SubmissionLinkItem } from "./api-client";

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

export const FILE_SCAN_STATUS_LABELS: Record<
  "PENDING" | "CLEAN" | "INFECTED",
  { readonly label: string; readonly tone: "muted" | "success" | "danger" }
> = {
  PENDING: { label: "Đang quét an toàn", tone: "muted" },
  CLEAN: { label: "An toàn", tone: "success" },
  INFECTED: { label: "Không an toàn", tone: "danger" },
};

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
