import { CONSENT_POLICY_VERSION, CONSENT_PURPOSES, type ConsentPurpose } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

import {
  CONSENT_ITEMS,
  classifyConsentResponse,
  classifySession,
  consentPurposesToGrant,
  consentRequestBody,
  describeLoginError,
  googleStartUrl,
  loginAudienceOf,
  parseApiProblem,
  resolveClientPostLoginTarget,
  safeReturnTo,
} from "./login-logic";

const session = (over: Record<string, unknown> = {}) => ({
  sessionScope: "FULL",
  accountStatus: "ACTIVE",
  consentRequired: false,
  csrfToken: "csrf-token",
  ...over,
});

describe("safeReturnTo", () => {
  it.each([
    ["/competitions/khoi-nghiep-2027", "/competitions/khoi-nghiep-2027"],
    ["/teams?tab=moi#top", "/teams?tab=moi#top"],
    [undefined, "/"],
    ["", "/"],
  ])("giữ đường dẫn nội bộ hợp lệ: %s", (raw, expected) => {
    expect(safeReturnTo(raw)).toBe(expected);
  });

  it.each([
    "https://evil.example/phish",
    "//evil.example",
    "/\\evil.example",
    "/.//evil.example",
    "javascript:alert(1)",
    "/ok%0d%0aSet-Cookie:x=1",
    "/api/v1/auth/oidc/google/start",
    "/login",
    "/login/",
    "/login?returnTo=%2Ffeed",
    "/%6cogin",
    "/%6Cogin/#x",
  ])("thay đường dẫn ngoài hoặc nguy hiểm bằng trang chủ: %s", (raw) => {
    expect(safeReturnTo(raw)).toBe("/");
  });

  it.each(["/login-help", "/loginx", "/a/login"])("không chặn nhầm %s", (raw) => {
    expect(safeReturnTo(raw)).toBe(raw);
  });

  it("lấy phần tử đầu khi tham số lặp", () => {
    expect(safeReturnTo(["/feed", "https://evil.example"])).toBe("/feed");
    expect(safeReturnTo(["https://evil.example", "/feed"])).toBe("/");
  });

  it("không quay lại chính /login để tránh vòng chuyển hướng", () => {
    expect(safeReturnTo("/login")).toBe("/");
    expect(safeReturnTo("/login?step=consent&returnTo=%2Ffeed")).toBe("/");
    expect(safeReturnTo("/login-help")).toBe("/login-help");
  });
});

describe("googleStartUrl", () => {
  it("bỏ returnTo khi về trang chủ", () => {
    expect(googleStartUrl("/")).toBe("/api/v1/auth/oidc/google/start");
  });

  it("mã hóa returnTo và vẫn kiểm lại đường dẫn", () => {
    expect(googleStartUrl("/teams?tab=moi")).toBe(
      "/api/v1/auth/oidc/google/start?returnTo=%2Fteams%3Ftab%3Dmoi",
    );
    expect(googleStartUrl("https://evil.example")).toBe("/api/v1/auth/oidc/google/start");
  });
});

describe("resolveClientPostLoginTarget", () => {
  it("sinh viên không có returnTo cụ thể thì về /feed, các trường hợp khác giữ nguyên", () => {
    expect(resolveClientPostLoginTarget("/", "STUDENT")).toBe("/feed");
    expect(resolveClientPostLoginTarget("/competitions/x", "STUDENT")).toBe("/competitions/x");
    expect(resolveClientPostLoginTarget("/", "ADMIN")).toBe("/");
    expect(resolveClientPostLoginTarget("/", undefined)).toBe("/");
  });
});

describe("describeLoginError", () => {
  it("không có mã lỗi thì không có thông báo", () => {
    expect(describeLoginError(undefined)).toBeNull();
    expect(describeLoginError("  ")).toBeNull();
  });

  it("người dùng hủy ở Google", () => {
    const error = describeLoginError("access_denied");
    expect(error?.kind).toBe("cancelled");
    expect(error?.hint).toContain("thử lại");
  });

  it("email chưa được Google xác minh kèm hướng dẫn", () => {
    for (const code of ["email_not_verified", "EMAIL_NOT_VERIFIED_BY_PROVIDER"]) {
      const error = describeLoginError(code);
      expect(error?.kind).toBe("email-not-verified");
      expect(error?.message).toBe("Email chưa được Google xác minh.");
      expect(error?.hint).toContain("xác minh email");
    }
  });

  it("mã lạ vẫn có thông điệp chung và không lộ mã kỹ thuật", () => {
    const error = describeLoginError("server_error");
    expect(error?.kind).toBe("unknown");
    expect(JSON.stringify(error)).not.toContain("server_error");
  });
});

describe("classifySession", () => {
  it("401 là khách", () => {
    expect(classifySession(401, { errorCode: "UNAUTHENTICATED" })).toEqual({ kind: "guest" });
  });

  it("chưa đồng ý điều khoản hiện hành (kể cả chỉ có bản cũ) thì sang màn hình chấp thuận", () => {
    expect(classifySession(200, session({ consentRequired: true }))).toEqual({
      kind: "consent",
      csrfToken: "csrf-token",
    });
    expect(
      classifySession(200, session({ consentRequired: true, roles: { system: "STUDENT" } })),
    ).toEqual({
      kind: "consent",
      csrfToken: "csrf-token",
      systemRole: "STUDENT",
    });
  });

  it("đã đồng ý thì coi là đã đăng nhập", () => {
    expect(classifySession(200, session())).toEqual({ kind: "signed-in" });
    expect(classifySession(200, session({ roles: { system: "STUDENT" } }))).toEqual({
      kind: "signed-in",
      systemRole: "STUDENT",
    });
  });

  it("tài khoản đình chỉ không qua màn hình chấp thuận dù consentRequired", () => {
    expect(
      classifySession(
        200,
        session({
          sessionScope: "SUSPENDED_APPEAL_ONLY",
          accountStatus: "SUSPENDED",
          consentRequired: true,
        }),
      ),
    ).toEqual({ kind: "suspended" });
  });

  it("lỗi máy chủ hiện thông điệp và mã tham chiếu của API", () => {
    const phase = classifySession(503, {
      message: "Dịch vụ chưa sẵn sàng.",
      hint: "Thử lại sau ít phút.",
      correlationId: "abc-123",
    });
    expect(phase).toEqual({
      kind: "failed",
      problem: {
        message: "Dịch vụ chưa sẵn sàng.",
        hint: "Thử lại sau ít phút.",
        correlationId: "abc-123",
      },
    });
  });

  it.each([
    null,
    "html",
    {},
    session({ consentRequired: "yes" }),
    session({ consentRequired: true, csrfToken: "" }),
  ])("thân phản hồi 200 không đọc được thì báo lỗi: %j", (body) => {
    expect(classifySession(200, body).kind).toBe("failed");
  });
});

describe("chấp thuận", () => {
  it("mục đích bắt buộc luôn được gửi, kể cả khi không chọn gì", () => {
    expect(consentPurposesToGrant(new Set())).toEqual(["CORE_PROCESSING"]);
  });

  it("gửi thêm mục tùy chọn đã chọn theo thứ tự cố định, không trùng", () => {
    const chosen = new Set<ConsentPurpose>(["CHAT_HISTORY", "CORE_PROCESSING", "STUDENT_CODE"]);
    expect(consentPurposesToGrant(chosen)).toEqual([
      "CORE_PROCESSING",
      "STUDENT_CODE",
      "CHAT_HISTORY",
    ]);
  });

  it("thân yêu cầu mang phiên bản điều khoản hiện hành", () => {
    expect(JSON.parse(consentRequestBody(new Set(["CHAT_HISTORY"])))).toEqual({
      purposes: ["CORE_PROCESSING", "CHAT_HISTORY"],
      termsVersion: CONSENT_POLICY_VERSION,
    });
  });

  it("danh sách hiển thị phủ đủ mọi mục đích, chỉ một mục bắt buộc và đứng đầu", () => {
    expect(CONSENT_ITEMS.map((item) => item.purpose)).toEqual([...CONSENT_PURPOSES]);
    expect(CONSENT_ITEMS.filter((item) => item.required).map((item) => item.purpose)).toEqual([
      "CORE_PROCESSING",
    ]);
    expect(CONSENT_ITEMS[0]?.required).toBe(true);
  });

  it("không chọn sẵn mục tùy chọn nào (quyết định về dữ liệu cá nhân)", () => {
    expect(consentPurposesToGrant(new Set())).toHaveLength(1);
  });

  it("phân loại phản hồi API-03", () => {
    expect(classifyConsentResponse(201, { consents: [] })).toEqual({ kind: "granted" });
    expect(classifyConsentResponse(401, { message: "m", hint: "h" }).kind).toBe("session-expired");
    expect(classifyConsentResponse(403, { errorCode: "ACCOUNT_SUSPENDED" })).toEqual({
      kind: "suspended",
    });
    const csrf = classifyConsentResponse(403, {
      errorCode: "CSRF_INVALID",
      message: "Thiếu hoặc sai mã chống giả mạo yêu cầu.",
      hint: "Tải lại trang rồi thử lại.",
    });
    expect(csrf).toMatchObject({
      kind: "csrf-invalid",
      problem: { hint: "Tải lại trang rồi thử lại." },
    });
    expect(classifyConsentResponse(500, "<html>").kind).toBe("error");
  });
});

describe("parseApiProblem", () => {
  it("thân lạ dùng thông điệp chung có hướng dẫn", () => {
    expect(parseApiProblem(null).hint).toBe("Tải lại trang rồi thử lại.");
    expect(parseApiProblem({ message: "x" }).hint).toBe("Tải lại trang rồi thử lại.");
  });
});

describe("loginAudienceOf", () => {
  it.each([
    ["/lecturer", "lecturer"],
    ["/lecturer/link", "lecturer"],
    ["/lecturers", "student"],
    ["/", "student"],
    ["https://evil.example/lecturer", "student"],
  ])("%s → %s", (returnTo, expected) => {
    expect(loginAudienceOf(returnTo)).toBe(expected);
  });
});
