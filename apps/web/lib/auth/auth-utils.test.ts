import { ConfigError } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

import { readAuthConfig } from "./config";
import { clearCookie, readCookie, serializeCookie } from "./cookies";
import { deriveCsrfToken, hashToken, isCsrfTokenValid, sessionTimesFor } from "./session";

const NOW = new Date("2026-12-09T00:00:00.000Z");
const HOUR = 3_600_000;

describe("cookies", () => {
  it("dựng Set-Cookie HttpOnly, SameSite=Lax, thêm Secure khi yêu cầu", () => {
    expect(
      serializeCookie("ud_session", "abc", { path: "/", secure: true, expires: new Date(0) }),
    ).toBe(
      "ud_session=abc; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax",
    );
    expect(clearCookie("ud_oidc", { path: "/x", secure: false })).toBe(
      "ud_oidc=; Path=/x; Max-Age=0; HttpOnly; SameSite=Lax",
    );
  });

  it("từ chối giá trị có thể chèn thuộc tính cookie", () => {
    expect(() => serializeCookie("a", "x; Domain=evil", { path: "/", secure: false })).toThrow();
  });

  it("đọc đúng cookie theo tên", () => {
    const request = new Request("http://localhost/", {
      headers: { cookie: "x_ud_session=sai; ud_session=dung ; other=1" },
    });
    expect(readCookie(request, "ud_session")).toBe("dung");
    expect(readCookie(request, "missing")).toBeUndefined();
  });
});

describe("phiên đăng nhập (D01)", () => {
  it("Admin và STAFF: 30 phút không hoạt động, tối đa 12 giờ", () => {
    for (const role of ["ADMIN", "STAFF"]) {
      expect(sessionTimesFor(role, NOW)).toEqual({
        idleTimeoutMinutes: 30,
        expiresAt: new Date(NOW.getTime() + 0.5 * HOUR),
        absoluteExpiresAt: new Date(NOW.getTime() + 12 * HOUR),
      });
    }
  });

  it("Sinh viên: gia hạn trượt 7 ngày, trần tuyệt đối không nhỏ hơn hạn trượt", () => {
    const times = sessionTimesFor("STUDENT", NOW);
    expect(times.idleTimeoutMinutes).toBeNull();
    expect(times.expiresAt).toEqual(new Date(NOW.getTime() + 7 * 24 * HOUR));
    expect(times.absoluteExpiresAt.getTime()).toBeGreaterThanOrEqual(times.expiresAt.getTime());
  });

  it("CSDL chỉ lưu SHA-256 hex 64 ký tự", () => {
    expect(hashToken("token")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("mã CSRF suy ra từ token phiên và so khớp với hash đã lưu", () => {
    const csrf = deriveCsrfToken("session-token");
    expect(deriveCsrfToken("session-token")).toBe(csrf);
    expect(deriveCsrfToken("token-khac")).not.toBe(csrf);
    expect(isCsrfTokenValid(csrf, hashToken(csrf))).toBe(true);
    expect(isCsrfTokenValid("sai", hashToken(csrf))).toBe(false);
    expect(isCsrfTokenValid(null, hashToken(csrf))).toBe(false);
  });
});

describe("readAuthConfig", () => {
  it("dựng redirect URI từ WEB_ORIGIN, bật Secure khi HTTPS", () => {
    expect(
      readAuthConfig({
        WEB_ORIGIN: "https://staging.danangtoiiu.live",
        GOOGLE_CLIENT_ID: "id",
        GOOGLE_CLIENT_SECRET: "secret",
      }),
    ).toEqual({
      webOrigin: "https://staging.danangtoiiu.live",
      secureCookies: true,
      google: {
        clientId: "id",
        clientSecret: "secret",
        redirectUri: "https://staging.danangtoiiu.live/api/v1/auth/oidc/google/callback",
      },
    });
  });

  it("không đặt client thì google = null (dùng đăng nhập giả lập)", () => {
    expect(readAuthConfig({}).google).toBeNull();
    expect(readAuthConfig({}).secureCookies).toBe(false);
  });

  it("chỉ đặt một nửa client thì báo ConfigError không lộ giá trị", () => {
    expect(() => readAuthConfig({ GOOGLE_CLIENT_ID: "id-bi-mat" })).toThrow(ConfigError);
    try {
      readAuthConfig({ GOOGLE_CLIENT_SECRET: "secret-bi-mat" });
    } catch (error) {
      expect(String(error)).not.toContain("secret-bi-mat");
    }
  });
});
