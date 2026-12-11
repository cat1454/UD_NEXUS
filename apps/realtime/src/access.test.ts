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

describe("authorizeSocket (N14)", () => {
  it.each([
    ["Chủ trì đơn vị", principal("STUDENT", "LEAD"), organizersOnly, "ALLOW"],
    ["Cộng tác viên", principal("STAFF", "COLLABORATOR"), organizersOnly, "ALLOW"],
    ["sinh viên ngoài phạm vi", principal("STUDENT"), organizersOnly, "NOT_FOUND"],
    ["ADMIN với quy tắc chỉ ADMIN", principal("ADMIN"), adminOnly, "ALLOW"],
    ["STAFF với quy tắc chỉ ADMIN", principal("STAFF"), adminOnly, "FORBIDDEN"],
  ] as const)("%s → %s", async (_name, current, rule, expected) => {
    const findPrincipal = vi.fn(() => Promise.resolve(current));
    await expect(authorizeSocket(identity, rule, findPrincipal)).resolves.toBe(expected);
    expect(findPrincipal).toHaveBeenCalledWith("user-1");
  });

  it("dùng vai trò hiện tại, không dùng vai trò lúc bắt tay", async () => {
    // Socket bắt tay khi còn là ADMIN, sau đó bị hạ xuống STUDENT.
    const findPrincipal = () => Promise.resolve(principal("STUDENT"));
    await expect(authorizeSocket(identity, adminOnly, findPrincipal)).resolves.toBe("FORBIDDEN");
  });

  it("tài khoản không còn dùng được bị từ chối", async () => {
    const findPrincipal = () => Promise.resolve(null);
    await expect(authorizeSocket(identity, adminOnly, findPrincipal)).resolves.toBe("FORBIDDEN");
  });

  it("lỗi CSDL được ném ra cho nơi gọi", async () => {
    const failure = new Error("db down");
    const findPrincipal = () => Promise.reject(failure);
    await expect(authorizeSocket(identity, adminOnly, findPrincipal)).rejects.toBe(failure);
  });
});
