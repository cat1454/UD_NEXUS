// Logic thuần của màn hình đăng nhập và chấp thuận (SC-05, T-040): đường dẫn quay lại, mã lỗi OIDC,
// phân loại phản hồi API-04 và API-03. Không phụ thuộc React hay trình duyệt để test được bằng Vitest.
import {
  CONSENT_POLICY_VERSION,
  CONSENT_PURPOSES,
  REQUIRED_CONSENT_PURPOSE,
  sanitizeReturnTo,
  type ConsentPurpose,
} from "@ud-nexus/core";
import { isRecord } from "@/lib/is-record";
import { supportReference } from "@/lib/support-reference";

export const LOGIN_PATH = "/login";
export const SESSION_API_PATH = "/api/v1/auth/session";
export const CONSENTS_API_PATH = "/api/v1/auth/consents";
export const CSRF_HEADER = "x-csrf-token";
export const GOOGLE_ACCOUNT_URL = "https://myaccount.google.com";
/** Bản chính sách công khai, xem được trước khi chấp thuận. Khác SC-07 (`/me/privacy`), nơi thu hồi. */
export const PRIVACY_POLICY_PATH = "/privacy";

/** Khu Giảng viên và trang liên kết email cán bộ (ADR-57). */
export const LECTURER_HOME_PATH = "/lecturer";
export const LECTURER_LINK_PATH = "/lecturer/link";
export const RECEIVED_INVITATIONS_PATH = "/invitations";

export type LoginAudience = "student" | "lecturer";

const PLACEHOLDER_ORIGIN = "http://return-to.invalid";

/**
 * Đường dẫn nội bộ để quay lại sau đăng nhập hoặc chấp thuận. Dùng `sanitizeReturnTo` của core (chỉ nhận
 * đường dẫn tương đối nội bộ) rồi bỏ thêm chính `/login`: người đã đăng nhập mà quay lại `/login` sẽ
 * lặp chuyển hướng vô hạn.
 */
export function safeReturnTo(raw: string | readonly string[] | undefined): string {
  const first = typeof raw === "string" ? raw : raw?.[0];
  const path = sanitizeReturnTo(first);
  return isLoginPathname(new URL(path, PLACEHOLDER_ORIGIN).pathname) ? "/" : path;
}

/** Next khớp tuyến sau khi giải mã %xx và bỏ dấu `/` cuối, nên `/login/` và `/%6cogin` cũng là trang đăng nhập. */
function isLoginPathname(pathname: string): boolean {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  return decoded.replace(/\/+$/, "") === LOGIN_PATH;
}

/** Trang đích trên trình duyệt sau khi đăng nhập hoặc chấp thuận; sinh viên không có `returnTo` cụ thể thì vào `/feed`. */
export function resolveClientPostLoginTarget(returnTo: string, systemRole?: string): string {
  const target = safeReturnTo(returnTo);
  if (target === "/" && systemRole === "STUDENT") return "/feed";
  return target;
}

/** Lối đăng nhập suy từ trang đích, nên liên kết tới khu Giảng viên tự mở đúng lối. Không cấp quyền gì. */
export function loginAudienceOf(returnTo: string): LoginAudience {
  const { pathname } = new URL(safeReturnTo(returnTo), PLACEHOLDER_ORIGIN);
  return pathname === LECTURER_HOME_PATH || pathname.startsWith(`${LECTURER_HOME_PATH}/`)
    ? "lecturer"
    : "student";
}

/** Địa chỉ API-01. Về trang chủ thì bỏ `returnTo` vì đó là giá trị mặc định của máy chủ. */
export function googleStartUrl(returnTo: string): string {
  const base = "/api/v1/auth/oidc/google/start";
  const target = safeReturnTo(returnTo);
  return target === "/" ? base : `${base}?returnTo=${encodeURIComponent(target)}`;
}

/** Nội dung lỗi đủ để vẽ `ErrorAlert`; `hint` luôn chỉ cách xử lý (design-system.md §1). */
export interface Problem {
  readonly message: string;
  readonly hint: string;
  readonly title?: string;
  readonly correlationId?: string;
}

export type LoginErrorKind =
  "cancelled" | "email-not-verified" | "state-mismatch" | "conflict" | "unknown";

export interface LoginError extends Problem {
  readonly kind: LoginErrorKind;
}

/**
 * Lỗi đăng nhập từ tham số `?error=` mà API-02 chuyển về (mã OAuth viết thường, ví dụ `access_denied`).
 * Mã lạ vẫn có thông điệp chung, không bao giờ in mã kỹ thuật ra giao diện.
 */
export function describeLoginError(
  code: string | readonly string[] | undefined,
): LoginError | null {
  const value = (typeof code === "string" ? code : code?.[0])?.trim().toLowerCase();
  if (value === undefined || value === "") return null;
  switch (value) {
    case "access_denied":
      return {
        kind: "cancelled",
        title: "Bạn đã hủy đăng nhập",
        message: "Đăng nhập bằng Google chưa hoàn tất nên bạn chưa vào được hệ thống.",
        hint: "Bấm Đăng nhập với Google để thử lại.",
      };
    case "email_not_verified":
    case "email_not_verified_by_provider":
      return {
        kind: "email-not-verified",
        title: "Không đăng nhập được",
        message: "Email chưa được Google xác minh.",
        hint: "Hãy xác minh email trong tài khoản Google rồi thử lại.",
      };
    case "conflict":
      return {
        kind: "conflict",
        title: "Không đăng nhập được",
        message: "Email này đã gắn với một tài khoản khác.",
        hint: "Liên hệ Quản trị viên Đại học Đà Nẵng để khôi phục tài khoản.",
      };
    case "oidc_state_mismatch":
    case "state_mismatch":
      return {
        kind: "state-mismatch",
        title: "Phiên đăng nhập đã hết hạn",
        message: "Phiên đăng nhập không khớp hoặc đã quá hạn.",
        hint: "Bấm Đăng nhập lại từ đầu.",
      };
    default:
      return {
        kind: "unknown",
        title: "Không đăng nhập được",
        message: "Google chưa hoàn tất đăng nhập cho bạn.",
        hint: "Thử lại sau ít phút. Nếu vẫn lỗi, liên hệ Ban tổ chức kèm thời điểm gặp lỗi.",
      };
  }
}

/** Lỗi khi không gọi được máy chủ (mất mạng, máy chủ không phản hồi). */
export const NETWORK_PROBLEM: Problem = {
  message: "Không kết nối được tới máy chủ.",
  hint: "Kiểm tra kết nối mạng rồi thử lại.",
};

const UNEXPECTED_PROBLEM: Problem = {
  message: "Máy chủ trả về dữ liệu không đọc được.",
  hint: "Tải lại trang rồi thử lại.",
};

/** Đọc thân lỗi chuẩn của API (`message`, `hint`, `correlationId`); thân lạ thì dùng thông điệp chung. */
export function parseApiProblem(body: unknown, status?: number): Problem {
  if (!isRecord(body) || typeof body.message !== "string" || typeof body.hint !== "string") {
    return UNEXPECTED_PROBLEM;
  }
  return {
    message: body.message,
    hint: body.hint,
    correlationId: supportReference(body, status),
  };
}

/** Trạng thái phiên mà màn hình cần biết, suy từ phản hồi API-04. */
export type LoginPhase =
  | { readonly kind: "guest" }
  | { readonly kind: "suspended" }
  | { readonly kind: "consent"; readonly csrfToken: string; readonly systemRole?: string }
  | { readonly kind: "signed-in"; readonly systemRole?: string }
  | { readonly kind: "failed"; readonly problem: Problem };

/**
 * Phân loại phản hồi của `GET /api/v1/auth/session`:
 * - 401: khách (chưa đăng nhập hoặc phiên hết hạn);
 * - tài khoản bị đình chỉ: hiện thông báo đình chỉ, không qua màn hình chấp thuận;
 * - chưa đồng ý điều khoản hiện hành (kể cả chỉ đồng ý bản cũ): màn hình chấp thuận;
 * - còn lại: đã đăng nhập đủ điều kiện, quay về `returnTo`.
 */
export function classifySession(status: number, body: unknown): LoginPhase {
  if (status === 401) return { kind: "guest" };
  if (status !== 200) return { kind: "failed", problem: parseApiProblem(body, status) };
  if (!isRecord(body)) return { kind: "failed", problem: UNEXPECTED_PROBLEM };

  if (body.sessionScope === "SUSPENDED_APPEAL_ONLY" || body.accountStatus === "SUSPENDED") {
    return { kind: "suspended" };
  }
  if (typeof body.consentRequired !== "boolean") {
    return { kind: "failed", problem: UNEXPECTED_PROBLEM };
  }
  const systemRole =
    isRecord(body.roles) && typeof body.roles.system === "string" ? body.roles.system : undefined;
  const roleField = systemRole ? { systemRole } : {};
  if (!body.consentRequired) return { kind: "signed-in", ...roleField };
  if (typeof body.csrfToken !== "string" || body.csrfToken === "") {
    return { kind: "failed", problem: UNEXPECTED_PROBLEM };
  }
  return { kind: "consent", csrfToken: body.csrfToken, ...roleField };
}

export interface ConsentItem {
  readonly purpose: ConsentPurpose;
  readonly label: string;
  readonly description: string;
  readonly required: boolean;
}

/** Từng mục đích xử lý dữ liệu, theo wireframe SC-05. Mục bắt buộc luôn đứng đầu. */
export const CONSENT_ITEMS: readonly ConsentItem[] = [
  {
    purpose: "CORE_PROCESSING",
    label: "Hồ sơ và thông tin đội thi",
    description: "Cần để dùng hệ thống, không bỏ chọn được.",
    required: true,
  },
  {
    purpose: "STUDENT_CODE",
    label: "Mã số sinh viên",
    description:
      "Dùng khi bạn xác minh thủ công (chưa có email trường Đại học Đà Nẵng). Không chọn thì bạn chỉ xác minh được bằng mã OTP gửi về email trường.",
    required: false,
  },
  {
    purpose: "CHAT_HISTORY",
    label: "Lưu tin nhắn Phiên ghép đội và Bảng tin",
    description: "Lưu tối đa 90 ngày, dùng cho kiểm duyệt.",
    required: false,
  },
];

/** Danh sách gửi API-03: mục bắt buộc luôn có, kèm các mục tùy chọn người dùng đã chọn. */
export function consentPurposesToGrant(
  chosen: ReadonlySet<ConsentPurpose>,
): readonly ConsentPurpose[] {
  return CONSENT_PURPOSES.filter(
    (purpose) => purpose === REQUIRED_CONSENT_PURPOSE || chosen.has(purpose),
  );
}

export function consentRequestBody(chosen: ReadonlySet<ConsentPurpose>): string {
  return JSON.stringify({
    purposes: consentPurposesToGrant(chosen),
    termsVersion: CONSENT_POLICY_VERSION,
  });
}

export type ConsentOutcome =
  | { readonly kind: "granted" }
  | { readonly kind: "session-expired"; readonly problem: Problem }
  | { readonly kind: "csrf-invalid"; readonly problem: Problem }
  | { readonly kind: "suspended" }
  | { readonly kind: "error"; readonly problem: Problem };

/** Phân loại phản hồi của `POST /api/v1/auth/consents`. */
export function classifyConsentResponse(status: number, body: unknown): ConsentOutcome {
  if (status === 201) return { kind: "granted" };
  if (status === 401) return { kind: "session-expired", problem: parseApiProblem(body, status) };
  if (status === 403 && isRecord(body) && body.errorCode === "ACCOUNT_SUSPENDED") {
    return { kind: "suspended" };
  }
  if (status === 403 && isRecord(body) && body.errorCode === "CSRF_INVALID") {
    return { kind: "csrf-invalid", problem: parseApiProblem(body, status) };
  }
  return { kind: "error", problem: parseApiProblem(body, status) };
}
