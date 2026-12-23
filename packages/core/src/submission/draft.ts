// Quy tắc thuần cho soạn hồ sơ đa vòng, tự lưu, khóa trường và lịch sử phiên bản (U07, QT7, D14, T-055).
// Không import Next.js, Prisma hoặc node:* để @ud-nexus/core an toàn trên cả trình duyệt và server.
import {
  SUBMISSION_LINK_CHECK_STATUSES,
  SUBMISSION_LINK_URL_MAX_LENGTH,
  SUBMISSION_STATUSES,
  type SubmissionLinkCheckStatus,
  type SubmissionStatus,
} from "./constants";

export {
  SUBMISSION_LINK_CHECK_STATUSES,
  SUBMISSION_LINK_URL_MAX_LENGTH,
  SUBMISSION_STATUSES,
  type SubmissionLinkCheckStatus,
  type SubmissionStatus,
};

export const SUBMISSION_VERSION_SOURCES = [
  "AUTOSAVE",
  "MANUAL",
  "LOCAL_RECOVERY",
  "OFFICIAL",
  "LINK_FIX",
  "DROP_TAKEAWAY",
] as const;
export type SubmissionVersionSource = (typeof SUBMISSION_VERSION_SOURCES)[number];

export const DRAFT_WRITABLE_SOURCES = ["AUTOSAVE", "MANUAL"] as const;

/**
 * Số bản AUTOSAVE tối đa giữ cho mỗi bài nộp (M-3 của T-112, Phú quyết định 16/12/2026). Lưu bản thứ 201
 * thì xóa bản AUTOSAVE cũ nhất trong cùng giao dịch. Bản MANUAL, LOCAL_RECOVERY, OFFICIAL, LINK_FIX và
 * DROP_TAKEAWAY không bao giờ bị xóa; riêng MANUAL và LOCAL_RECOVERY có trần cứng chống bơm phình đĩa.
 */
export const AUTOSAVE_VERSION_CAP = 200;
export const MANUAL_VERSION_CAP = 200;
export const LOCAL_RECOVERY_VERSION_CAP = 50;
export type DraftWritableSource = (typeof DRAFT_WRITABLE_SOURCES)[number];

export const SUBMISSION_FILE_SCAN_STATUSES = ["PENDING", "CLEAN", "INFECTED"] as const;
export type SubmissionFileScanStatus = (typeof SUBMISSION_FILE_SCAN_STATUSES)[number];

export const SUBMISSION_FIELD_KEY_MAX_LENGTH = 50;
export const SUBMISSION_FIELD_KEY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,49}$/;
export const SUBMISSION_MAX_FIELDS = 100;
export const SUBMISSION_MAX_FIELD_VALUE_LENGTH = 20_000;
/** Tổng độ dài tối đa trên toàn bộ các trường nội dung của một lần lưu nháp (chống khuếch đại bộ nhớ/đĩa). */
export const SUBMISSION_MAX_TOTAL_FIELD_CHARS = 500_000;

export function canSaveDraftSize(
  current: Readonly<Record<string, string>>,
  next: Readonly<Record<string, string>>,
  bodyBytes = 0,
): boolean {
  const length = (fields: Readonly<Record<string, string>>) =>
    Object.values(fields).reduce((sum, value) => sum + value.length, 0);
  const size = length(next);
  if (bodyBytes > SUBMISSION_DRAFT_MAX_BODY_BYTES) {
    const previous = length(current);
    return previous > SUBMISSION_MAX_TOTAL_FIELD_CHARS && size < previous;
  }
  return size <= SUBMISSION_MAX_TOTAL_FIELD_CHARS || size < length(current);
}
/** Giới hạn kích thước thân JSON cho API-29 (đủ cho 500.000 ký tự UTF-8 tiếng Việt và phần thoát JSON). */
export const SUBMISSION_DRAFT_MAX_BODY_BYTES = 4 * 1024 * 1024;
/** Trần đọc cho bản cũ gồm 100 × 20.000 ký tự, tối đa 6 byte mỗi ký tự khi thoát JSON. */
export const SUBMISSION_LEGACY_DRAFT_MAX_BODY_BYTES = 13 * 1024 * 1024;
export const SUBMISSION_MAX_LINKS = 20;

/** Thời hạn khóa theo trường trên Redis theo QT7 / API-30: 60 giây, gia hạn mỗi 20 giây. */
export const SUBMISSION_FIELD_LOCK_TTL_SECONDS = 60;
export const SUBMISSION_FIELD_LOCK_HEARTBEAT_SECONDS = 20;

const FIELD_LOCK_PREFIX = "submission:field_lock";
const FIELD_LOCKS_INDEX_PREFIX = "submission:field_locks";

function normalizeSubmissionId(submissionId: string): string {
  return submissionId.trim().toLowerCase();
}

/** Khóa Redis giữ quyền chỉnh sửa một trường (`submission:field_lock:{submissionId}:{fieldKey}`). */
export function submissionFieldLockKey(submissionId: string, fieldKey: string): string {
  return `${FIELD_LOCK_PREFIX}:${normalizeSubmissionId(submissionId)}:${fieldKey}`;
}

/** Tiền tố khóa trường để script Lua quét theo chỉ mục của một bài nộp. */
export function submissionFieldLockKeyPrefix(submissionId: string): string {
  return `${FIELD_LOCK_PREFIX}:${normalizeSubmissionId(submissionId)}:`;
}

/** Khóa Redis SET lưu danh sách fieldKey có thể đang bị khóa của một bài nộp. */
export function submissionFieldLocksIndexKey(submissionId: string): string {
  return `${FIELD_LOCKS_INDEX_PREFIX}:${normalizeSubmissionId(submissionId)}`;
}

export interface DraftLinkSnapshot {
  readonly fieldKey: string;
  readonly url: string;
}

export interface DraftPayload {
  readonly fields: Record<string, string>;
  readonly links: readonly DraftLinkSnapshot[];
}

export interface NormalizedDraftLink {
  readonly url: string;
  readonly host: string;
}

function hasAsciiControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/**
 * Chuẩn hóa cú pháp URL HTTPS cho nháp (`submission_links` yêu cầu `url LIKE 'https://%'` và `host` ≤ 255).
 * Từ chối ký tự NUL (`\u0000`) và ký tự điều khiển ASCII để không gây lỗi UTF-8 22021 ở PostgreSQL.
 * Không thực hiện kiểm tra SSRF hay danh sách tên miền cho phép (thuộc T-057 / API-34).
 */
export function normalizeDraftLinkUrl(rawUrl: string): NormalizedDraftLink | null {
  if (hasAsciiControlChar(rawUrl)) return null;
  const trimmed = rawUrl.trim();
  if (trimmed === "" || trimmed.length > SUBMISSION_LINK_URL_MAX_LENGTH) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase();
  if (host === "" || host.length > 255) return null;

  // Chuẩn hóa tiền tố `https://` chữ thường để khớp ràng buộc phân biệt hoa thường `LIKE 'https://%'`.
  const normalizedUrl = trimmed.replace(/^https:\/\//i, "https://");
  if (!normalizedUrl.startsWith("https://")) return null;
  return { url: normalizedUrl, host };
}

/** Đóng gói nội dung nháp lưu vào `submission_versions.content` (JSONB object). */
export function buildDraftVersionContent(
  fields: Readonly<Record<string, string>>,
  links: readonly DraftLinkSnapshot[],
): { fields: Record<string, string>; links: { fieldKey: string; url: string }[] } {
  const cleanFields: Record<string, string> = {};
  for (const key of Object.keys(fields).sort()) {
    const value = fields[key];
    if (typeof value === "string") {
      cleanFields[key] = value;
    }
  }
  const cleanLinks = [...links]
    .sort((a, b) => a.fieldKey.localeCompare(b.fieldKey))
    .map((item) => ({ fieldKey: item.fieldKey, url: item.url }));

  return { fields: cleanFields, links: cleanLinks };
}

export interface DropTakeawayDraftInput {
  readonly prompt?: string | null;
  readonly pinnedPoints?: readonly string[];
}

const DROP_TAKEAWAY_PINNED_HEADER = "Ý đã ghim từ Phiên ghép đội:";

function sanitizeDraftText(value: string | null | undefined): string {
  if (typeof value !== "string") return "";
  return value.replaceAll("\u0000", "").trim();
}

function capDraftFieldValue(value: string): string {
  if (value.length <= SUBMISSION_MAX_FIELD_VALUE_LENGTH) return value;
  let end = SUBMISSION_MAX_FIELD_VALUE_LENGTH;
  const lastCode = value.charCodeAt(end - 1);
  // Lùi 1 đơn vị nếu ranh giới 20.000 cắt vào high surrogate (0xD800..0xDBFF) để tránh hỏng UTF-16/JSONB.
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1;
  }
  return value.slice(0, end);
}

/**
 * Dựng bộ trường bản nháp khởi đầu `DROP_TAKEAWAY` cho đội lập từ Phiên ghép đội (N04, QT5, QT11, T-099).
 * Chỉ dùng đề bài và các ý đã ghim đang hiển thị từ phòng nguồn đã xác minh; không dùng `projectSummary`,
 * Thẻ tổng kết riêng tư hay dữ liệu cá nhân của người dùng.
 */
export function buildDropTakeawayInitialFields(
  input: DropTakeawayDraftInput,
): Record<string, string> {
  const prompt = sanitizeDraftText(input.prompt);
  const pinnedList = (input.pinnedPoints ?? [])
    .map((item) => sanitizeDraftText(item))
    .filter((item) => item !== "");

  const fields: Record<string, string> = {};
  if (prompt !== "") {
    fields.problemStatement = capDraftFieldValue(prompt);
  }
  if (pinnedList.length > 0) {
    const formatted = [
      DROP_TAKEAWAY_PINNED_HEADER,
      ...pinnedList.map((body, idx) => `${idx + 1}. ${body}`),
    ].join("\n");
    fields.proposedSolution = capDraftFieldValue(formatted);
  }
  return fields;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseLinkSnapshotArray(raw: unknown): DraftLinkSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: DraftLinkSnapshot[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    const fieldKey = typeof item.fieldKey === "string" ? item.fieldKey : "";
    const url = typeof item.url === "string" ? item.url : "";
    if (!SUBMISSION_FIELD_KEY_PATTERN.test(fieldKey)) continue;
    if (seen.has(fieldKey)) continue;
    const normalized = normalizeDraftLinkUrl(url);
    if (normalized === null) continue;
    seen.add(fieldKey);
    result.push({ fieldKey, url: normalized.url });
  }
  return result.sort((a, b) => a.fieldKey.localeCompare(b.fieldKey));
}

/**
 * Đọc `fields` và `links` từ `submission_versions.content`, tương thích cả định dạng chuẩn `{ fields, links }`
 * lẫn bản ghi phẳng hoặc snapshot `OFFICIAL`/`LINK_FIX` (`linksSnapshot`) tạo từ task khác.
 */
export function extractDraftPayloadFromVersionContent(content: unknown): DraftPayload {
  if (!isPlainObject(content)) {
    return { fields: {}, links: [] };
  }

  const fields: Record<string, string> = {};
  if (isPlainObject(content.fields)) {
    for (const [key, value] of Object.entries(content.fields)) {
      if (typeof value === "string") {
        fields[key] = value;
      }
    }
  } else {
    for (const [key, value] of Object.entries(content)) {
      if (key === "links" || key === "linksSnapshot" || key === "filesSnapshot") continue;
      if (typeof value === "string") {
        fields[key] = value;
      }
    }
  }

  const links = Array.isArray(content.links)
    ? parseLinkSnapshotArray(content.links)
    : Array.isArray(content.linksSnapshot)
      ? parseLinkSnapshotArray(content.linksSnapshot)
      : [];

  return { fields, links };
}

/**
 * Xác định tập khóa trường và khóa liên kết thực sự thay đổi so với bản đang lưu,
 * dùng để kiểm tra Redis field lock (chỉ chặn khi sửa hoặc xóa trường đang bị thành viên khác giữ khóa).
 */
export function findModifiedDraftKeys(input: {
  readonly currentFields: Readonly<Record<string, string>>;
  readonly currentLinks: readonly DraftLinkSnapshot[];
  readonly nextFields: Readonly<Record<string, string>>;
  readonly nextLinks?: readonly DraftLinkSnapshot[];
}): string[] {
  const modified = new Set<string>();

  const fieldKeys = new Set([
    ...Object.keys(input.currentFields),
    ...Object.keys(input.nextFields),
  ]);
  for (const key of fieldKeys) {
    if (input.currentFields[key] !== input.nextFields[key]) {
      modified.add(key);
    }
  }

  if (input.nextLinks !== undefined) {
    const currentByKey = new Map(input.currentLinks.map((item) => [item.fieldKey, item.url]));
    const nextByKey = new Map(input.nextLinks.map((item) => [item.fieldKey, item.url]));
    const linkKeys = new Set([...currentByKey.keys(), ...nextByKey.keys()]);
    for (const key of linkKeys) {
      if (currentByKey.get(key) !== nextByKey.get(key)) {
        modified.add(key);
      }
    }
  }

  return [...modified].sort();
}

export type RoundSubmissionInitDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly errorCode: "CONFLICT" | "DEADLINE_PASSED" | "ROUND_NOT_OPEN";
      readonly message: string;
      readonly hint: string;
    };

/** Kiểm tra điều kiện khởi tạo bản nháp mới cho (đội, vòng) theo API-167, B02, QT7. */
export function checkRoundAllowsSubmissionInit(input: {
  readonly teamStatus: string;
  readonly competitionStatus: string;
  readonly roundStatus: string;
  readonly submissionDeadline: Date;
  readonly hasEligiblePreviousRound: boolean;
  readonly now: Date;
}): RoundSubmissionInitDecision {
  if (input.teamStatus === "WITHDRAWN") {
    return {
      allowed: false,
      errorCode: "CONFLICT",
      message: "Đội đã rút khỏi cuộc thi nên không thể tạo hồ sơ dự thi.",
      hint: "Tạo hoặc tham gia đội hợp lệ khác để dự thi.",
    };
  }
  if (!input.hasEligiblePreviousRound) {
    return {
      allowed: false,
      errorCode: "CONFLICT",
      message: "Đội chưa đủ điều kiện khởi tạo hồ sơ ở vòng này.",
      hint: "Chỉ đội đủ điều kiện từ vòng liền trước mới được dự thi.",
    };
  }
  if (input.competitionStatus !== "PUBLISHED" || input.roundStatus === "UPCOMING") {
    return {
      allowed: false,
      errorCode: "ROUND_NOT_OPEN",
      message: "Cuộc thi hoặc vòng thi chưa mở nhận hồ sơ dự thi.",
      hint: "Chờ Ban tổ chức mở vòng. Nếu đã tới giờ mở theo lịch, hãy liên hệ Ban tổ chức.",
    };
  }
  if (input.now.getTime() > input.submissionDeadline.getTime()) {
    return {
      allowed: false,
      errorCode: "DEADLINE_PASSED",
      message: "Đã quá hạn nộp bài của vòng theo giờ máy chủ.",
      hint: "Liên hệ BTC nếu cần xem xét gia hạn.",
    };
  }
  if (input.roundStatus !== "OPEN") {
    return {
      allowed: false,
      errorCode: "ROUND_NOT_OPEN",
      message: "Vòng thi không ở trạng thái mở nộp hồ sơ.",
      hint: "Xem lịch vòng thi trên trang chi tiết cuộc thi.",
    };
  }
  return { allowed: true };
}

export type SubmissionEditDecision =
  | { readonly editable: true }
  | {
      readonly editable: false;
      readonly errorCode: "CONFLICT" | "DEADLINE_PASSED" | "ROUND_NOT_OPEN";
      readonly message: string;
      readonly hint: string;
    };

/**
 * Kiểm tra quyền chỉnh sửa bản nháp, giữ khóa trường hoặc khôi phục phiên bản theo QT7 & D14:
 * - Cả `DRAFT` lẫn `SUBMITTED` đều được lưu/khôi phục nháp mới trước hạn (D14 giữ nguyên `submittedVersionNo`).
 * - `WITHDRAWN`, `LINK_FIX_REQUIRED` (chỉ Trưởng nhóm sửa link qua API-36), `UNDER_REVIEW` -> 409 CONFLICT.
 * - Quá `rounds.submission_deadline` -> 409 DEADLINE_PASSED; vòng chưa/không `OPEN` -> 409 ROUND_NOT_OPEN.
 */
export function checkSubmissionEditable(input: {
  readonly teamStatus: string;
  readonly competitionStatus?: string;
  readonly hasEligiblePreviousRound?: boolean;
  readonly submissionStatus: string;
  readonly roundStatus: string;
  readonly submissionDeadline: Date;
  readonly now: Date;
}): SubmissionEditDecision {
  if (input.teamStatus === "WITHDRAWN") {
    return {
      editable: false,
      errorCode: "CONFLICT",
      message: "Đội đã rút khỏi cuộc thi nên không thể chỉnh sửa hồ sơ.",
      hint: "Hồ sơ của đội đã rút chỉ được xem ở chế độ chỉ đọc.",
    };
  }
  if (input.hasEligiblePreviousRound === false) {
    return {
      editable: false,
      errorCode: "CONFLICT",
      message: "Đội chưa đủ điều kiện chỉnh sửa hồ sơ ở vòng này.",
      hint: "Chỉ đội đủ điều kiện từ vòng liền trước mới được chỉnh sửa hồ sơ.",
    };
  }
  if (input.competitionStatus !== undefined && input.competitionStatus !== "PUBLISHED") {
    return {
      editable: false,
      errorCode: "ROUND_NOT_OPEN",
      message: "Cuộc thi hiện không ở trạng thái mở nhận hồ sơ.",
      hint: "Kiểm tra lại trạng thái cuộc thi.",
    };
  }
  if (input.submissionStatus === "LINK_FIX_REQUIRED") {
    return {
      editable: false,
      errorCode: "CONFLICT",
      message:
        "Hồ sơ đang trong 24 giờ sửa đường dẫn lỗi, không thể lưu hoặc khôi phục toàn bộ bản nháp.",
      hint: "Trưởng nhóm chỉ sửa đúng đường dẫn lỗi qua chức năng cập nhật liên kết.",
    };
  }
  if (input.submissionStatus === "UNDER_REVIEW") {
    return {
      editable: false,
      errorCode: "CONFLICT",
      message: "Hồ sơ đã chuyển sang giai đoạn chấm nên không thể chỉnh sửa.",
      hint: "Theo dõi kết quả chấm sau khi vòng thi kết thúc.",
    };
  }
  if (input.roundStatus === "UPCOMING") {
    return {
      editable: false,
      errorCode: "ROUND_NOT_OPEN",
      message: "Vòng thi chưa mở nhận hồ sơ.",
      hint: "Chờ Ban tổ chức mở vòng. Nếu đã tới giờ mở theo lịch, hãy liên hệ Ban tổ chức.",
    };
  }
  if (input.now.getTime() > input.submissionDeadline.getTime()) {
    return {
      editable: false,
      errorCode: "DEADLINE_PASSED",
      message: "Đã quá hạn nộp bài của vòng theo giờ máy chủ.",
      hint: "Liên hệ BTC nếu cần xem xét gia hạn.",
    };
  }
  if (input.roundStatus !== "OPEN") {
    return {
      editable: false,
      errorCode: "ROUND_NOT_OPEN",
      message: "Vòng thi đã đóng nên không thể chỉnh sửa hồ sơ.",
      hint: "Xem trạng thái vòng thi trên trang chi tiết cuộc thi.",
    };
  }
  return { editable: true };
}
