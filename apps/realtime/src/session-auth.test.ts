import { describe, expect, it, vi } from "vitest";

import {
  authenticateHandshake,
  hashSessionToken,
  isOriginAllowed,
  readCookieValue,
  type HandshakeSessionRecord,
} from "./session-auth";

const NOW = new Date("2026-12-10T08:00:00.000Z");
const HOUR_MS = 3_600_000;
const TOKEN = "token-phien-hop-le";

function sessionRecord(overrides: Partial<HandshakeSessionRecord> = {}): HandshakeSessionRecord {
  return {
    id: "session-1",
    userId: "user-1",
    expiresAt: new Date(NOW.getTime() + HOUR_MS),
    absoluteExpiresAt: new Date(NOW.getTime() + 24 * HOUR_MS),
    revokedAt: null,
    user: { systemRole: "STUDENT", accountStatus: "ACTIVE", anonymizedAt: null },
    ...overrides,
  };
}

/** Kho phiên giả: chỉ trả phiên khi hash khớp đúng token. */
function lookupReturning(record: HandshakeSessionRecord | null) {
  const expectedHash = hashSessionToken(TOKEN);
  return vi.fn((tokenHash: string) => Promise.resolve(tokenHash === expectedHash ? record : null));
}

describe("readCookieValue", () => {
  it("lấy đúng cookie giữa nhiều cookie", () => {
    expect(readCookieValue("a=1; ud_session=abc; b=2", "ud_session")).toBe("abc");
  });

  it.each([
    ["không có header", undefined],
    ["không có cookie đó", "a=1; b=2"],
    ["giá trị rỗng", "ud_session=; a=1"],
    ["chỉ trùng tiền tố tên", "ud_session_old=abc"],
  ])("trả undefined khi %s", (_name, header) => {
    expect(readCookieValue(header, "ud_session")).toBeUndefined();
  });
});

describe("hashSessionToken", () => {
  it("là SHA-256 hex 64 ký tự như cột token_hash", () => {
    expect(hashSessionToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("isOriginAllowed", () => {
  const web = "http://localhost:3000";

  it("cho origin của Web và trường hợp không có Origin", () => {
    expect(isOriginAllowed(web, web)).toBe(true);
    expect(isOriginAllowed(undefined, web)).toBe(true);
  });

  it.each(["https://evil.example", "http://localhost:3001", "null"])("chặn origin %s", (origin) => {
    expect(isOriginAllowed(origin, web)).toBe(false);
  });
});

describe("authenticateHandshake", () => {
  it("trả danh tính khi phiên còn hiệu lực", async () => {
    const identity = await authenticateHandshake(
      `ud_session=${TOKEN}`,
      NOW,
      lookupReturning(
        sessionRecord({
          user: { systemRole: "ADMIN", accountStatus: "ACTIVE", anonymizedAt: null },
        }),
      ),
    );
    expect(identity).toEqual({ sessionId: "session-1", userId: "user-1", systemRole: "ADMIN" });
  });

  it("không tra CSDL khi thiếu cookie", async () => {
    const lookup = lookupReturning(sessionRecord());
    expect(await authenticateHandshake(undefined, NOW, lookup)).toBeNull();
    expect(lookup).not.toHaveBeenCalled();
  });

  it("từ chối token không khớp phiên nào", async () => {
    expect(
      await authenticateHandshake("ud_session=token-gia", NOW, lookupReturning(sessionRecord())),
    ).toBeNull();
  });

  it.each([
    ["đã thu hồi", sessionRecord({ revokedAt: new Date(NOW.getTime() - 1) })],
    ["hết hạn trượt", sessionRecord({ expiresAt: NOW })],
    ["quá trần tuyệt đối", sessionRecord({ absoluteExpiresAt: new Date(NOW.getTime() - 1) })],
    [
      "tài khoản bị khóa",
      sessionRecord({
        user: { systemRole: "STUDENT", accountStatus: "SUSPENDED", anonymizedAt: null },
      }),
    ],
    [
      "tài khoản đã ẩn danh hóa",
      sessionRecord({
        user: { systemRole: "STUDENT", accountStatus: "ACTIVE", anonymizedAt: NOW },
      }),
    ],
  ])("từ chối phiên %s", async (_name, record) => {
    expect(
      await authenticateHandshake(`ud_session=${TOKEN}`, NOW, lookupReturning(record)),
    ).toBeNull();
  });

  it("ném lỗi CSDL cho nơi gọi xử lý", async () => {
    const lookup = vi.fn(() => Promise.reject(new Error("mất kết nối")));
    await expect(authenticateHandshake(`ud_session=${TOKEN}`, NOW, lookup)).rejects.toThrow(
      "mất kết nối",
    );
  });
});
