import { NO_SCOPED_GRANTS, type AccessRule, type Principal } from "@ud-nexus/core";
import { describe, expect, it, vi } from "vitest";

import { authorizeSocket } from "./access";
import type { SocketIdentity } from "./session-auth";

const UNIT_A = "0193f000-0000-7000-8000-00000000000a";
const COMPETITION = { id: "0193f000-0000-7000-8000-0000000000c1", organizerUnitId: UNIT_A };

const identity: SocketIdentity = { sessionId: "session-1", userId: "user-1", systemRole: "ADMIN" };

const principal = (systemRole: string, organizerRole?: string): Principal => ({
  userId: identity.userId,
  systemRole,
  grants: {
    ...NO_SCOPED_GRANTS,
    organizerUnits:
      organizerRole === undefined ? [] : [{ organizerUnitId: UNIT_A, role: organizerRole }],
  },
});

const organizersOnly: AccessRule = {
  scope: "competition",
  competition: COMPETITION,
  roles: ["LEAD", "COLLABORATOR"],
};
const adminOnly: AccessRule = { scope: "system", systemRoles: ["ADMIN"] };
const NOW = new Date("2026-12-13T08:00:00.000Z");

describe("authorizeSocket (N14)", () => {
  it.each([
    ["Chủ trì đơn vị", "ALLOW", principal("STUDENT", "LEAD"), organizersOnly],
    ["Cộng tác viên", "ALLOW", principal("STAFF", "COLLABORATOR"), organizersOnly],
    ["sinh viên ngoài phạm vi", "NOT_FOUND", principal("STUDENT"), organizersOnly],
    ["ADMIN với quy tắc chỉ ADMIN", "ALLOW", principal("ADMIN"), adminOnly],
    ["STAFF với quy tắc chỉ ADMIN", "FORBIDDEN", principal("STAFF"), adminOnly],
  ] as const)("%s → %s", async (_name, expected, current, rule) => {
    const findPrincipal = vi.fn(() => Promise.resolve(current));
    await expect(authorizeSocket(identity, rule, findPrincipal, NOW)).resolves.toBe(expected);
    expect(findPrincipal).toHaveBeenCalledWith("session-1", NOW, {
      includeGrants: rule.scope !== "system",
    });
  });

  it("luật phạm vi hệ thống không tra quyền theo phạm vi; luật theo đơn vị thì có", async () => {
    const findPrincipal = vi.fn(() => Promise.resolve(principal("STUDENT", "LEAD")));
    await authorizeSocket(identity, adminOnly, findPrincipal, NOW);
    await authorizeSocket(identity, organizersOnly, findPrincipal, NOW);
    expect(findPrincipal.mock.calls.map((call) => call.at(2))).toEqual([
      { includeGrants: false },
      { includeGrants: true },
    ]);
  });

  it("dùng vai trò hiện tại, không dùng vai trò lúc bắt tay", async () => {
    // Socket bắt tay khi còn là ADMIN, sau đó bị hạ xuống STUDENT.
    const findPrincipal = () => Promise.resolve(principal("STUDENT"));
    await expect(authorizeSocket(identity, adminOnly, findPrincipal, NOW)).resolves.toBe(
      "FORBIDDEN",
    );
  });

  it("phiên không còn dùng được (thu hồi, hết hạn, tài khoản bị khóa) trả UNAUTHENTICATED", async () => {
    const findPrincipal = () => Promise.resolve(null);
    await expect(authorizeSocket(identity, adminOnly, findPrincipal, NOW)).resolves.toBe(
      "UNAUTHENTICATED",
    );
  });

  it("lỗi CSDL được ném ra cho nơi gọi", async () => {
    const failure = new Error("db down");
    const findPrincipal = () => Promise.reject(failure);
    await expect(authorizeSocket(identity, adminOnly, findPrincipal, NOW)).rejects.toBe(failure);
  });
});
