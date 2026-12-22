import { describe, expect, it } from "vitest";

import { ApiError } from "../api/errors";
import {
  NO_SCOPED_GRANTS,
  assertAccess,
  decideAccess,
  type AccessGrants,
  type AccessRule,
  type Principal,
} from "./authorization";

const UNIT_A = "0193f000-0000-7000-8000-00000000000a";
const UNIT_B = "0193f000-0000-7000-8000-00000000000b";
const COMP_A = { id: "0193f000-0000-7000-8000-0000000000c1", organizerUnitId: UNIT_A } as const;
const COMP_B = { id: "0193f000-0000-7000-8000-0000000000c2", organizerUnitId: UNIT_B } as const;

const principal = (systemRole: string, grants: Partial<AccessGrants> = {}): Principal => ({
  userId: "0193f000-0000-7000-8000-0000000000aa",
  systemRole,
  grants: { ...NO_SCOPED_GRANTS, ...grants },
});

const STUDENT = principal("STUDENT");
const STAFF = principal("STAFF");
const ADMIN = principal("ADMIN");
const LEAD_A = principal("STUDENT", {
  organizerUnits: [{ organizerUnitId: UNIT_A, role: "LEAD" }],
});
const COLLABORATOR_A = principal("STAFF", {
  organizerUnits: [{ organizerUnitId: UNIT_A, role: "COLLABORATOR" }],
});
const JUDGE_A = principal("STAFF", { judgeCompetitionIds: [COMP_A.id] });
const MENTOR_A = principal("STUDENT", { mentorCompetitionIds: [COMP_A.id] });

describe("decideAccess: vai trò hệ thống (N14)", () => {
  const adminOnly: AccessRule = { scope: "system", systemRoles: ["ADMIN"] };
  const staffOrAdmin: AccessRule = { scope: "system", systemRoles: ["STAFF", "ADMIN"] };

  it.each([
    ["STUDENT", STUDENT, adminOnly, "FORBIDDEN"],
    ["STAFF", STAFF, adminOnly, "FORBIDDEN"],
    ["ADMIN", ADMIN, adminOnly, "ALLOW"],
    ["STUDENT", STUDENT, staffOrAdmin, "FORBIDDEN"],
    ["STAFF", STAFF, staffOrAdmin, "ALLOW"],
    ["ADMIN", ADMIN, staffOrAdmin, "ALLOW"],
  ] as const)("%s với %o → %s", (_name, who, rule, expected) => {
    expect(decideAccess(who, rule)).toBe(expected);
  });

  it("vai trò hệ thống lạ không khớp vai trò nào", () => {
    expect(decideAccess(principal("admin"), adminOnly)).toBe("FORBIDDEN");
    expect(decideAccess(principal(""), adminOnly)).toBe("FORBIDDEN");
  });

  it("vai trò BTC theo đơn vị không thay cho vai trò hệ thống", () => {
    expect(decideAccess(LEAD_A, staffOrAdmin)).toBe("FORBIDDEN");
  });
});

describe("decideAccess: phạm vi đơn vị tổ chức (QT2)", () => {
  const leadOfA: AccessRule = { scope: "organizerUnit", organizerUnitId: UNIT_A, roles: ["LEAD"] };
  const memberOfA: AccessRule = {
    scope: "organizerUnit",
    organizerUnitId: UNIT_A,
    roles: ["LEAD", "COLLABORATOR"],
  };

  it("Chủ trì của đơn vị được phép thao tác dành cho Chủ trì", () => {
    expect(decideAccess(LEAD_A, leadOfA)).toBe("ALLOW");
  });

  it("Cộng tác viên của đơn vị nhận 403 với thao tác chỉ dành cho Chủ trì", () => {
    expect(decideAccess(COLLABORATOR_A, leadOfA)).toBe("FORBIDDEN");
  });

  it("Cộng tác viên được phép thao tác dành cho mọi thành viên BTC", () => {
    expect(decideAccess(COLLABORATOR_A, memberOfA)).toBe("ALLOW");
  });

  it.each([
    ["Sinh viên", STUDENT],
    ["STAFF", STAFF],
    ["Giám khảo", JUDGE_A],
    ["Cố vấn", MENTOR_A],
  ] as const)("%s ngoài đơn vị nhận 404 để không lộ sự tồn tại", (_name, who) => {
    expect(decideAccess(who, memberOfA)).toBe("NOT_FOUND");
  });

  it("Chủ trì đơn vị A không có quyền ở đơn vị B", () => {
    const leadOfB: AccessRule = {
      scope: "organizerUnit",
      organizerUnitId: UNIT_B,
      roles: ["LEAD"],
    };
    expect(decideAccess(LEAD_A, leadOfB)).toBe("NOT_FOUND");
  });

  it("ADMIN chỉ vào được khi quy tắc cho phép rõ ràng", () => {
    expect(decideAccess(ADMIN, memberOfA)).toBe("NOT_FOUND");
    expect(decideAccess(ADMIN, { ...memberOfA, systemRoles: ["ADMIN"] })).toBe("ALLOW");
  });

  it("tài nguyên công khai ngoài phạm vi trả 403 thay vì 404", () => {
    expect(decideAccess(STUDENT, { ...memberOfA, isPublic: true })).toBe("FORBIDDEN");
  });

  it("vai trò thành viên lạ trong dữ liệu không được tính", () => {
    const odd = principal("STUDENT", {
      organizerUnits: [{ organizerUnitId: UNIT_A, role: "OWNER" }],
    });
    expect(decideAccess(odd, memberOfA)).toBe("NOT_FOUND");
  });
});

describe("decideAccess: phạm vi cuộc thi (QT9, J04)", () => {
  const organizers: AccessRule = {
    scope: "competition",
    competition: COMP_A,
    roles: ["LEAD", "COLLABORATOR"],
  };
  const judges: AccessRule = { scope: "competition", competition: COMP_A, roles: ["JUDGE"] };
  const mentors: AccessRule = { scope: "competition", competition: COMP_A, roles: ["MENTOR"] };

  it.each([
    ["Chủ trì đơn vị chủ quản", LEAD_A, organizers, "ALLOW"],
    ["Cộng tác viên đơn vị chủ quản", COLLABORATOR_A, organizers, "ALLOW"],
    ["Giám khảo của cuộc thi", JUDGE_A, judges, "ALLOW"],
    ["Cố vấn của cuộc thi", MENTOR_A, mentors, "ALLOW"],
    ["Giám khảo gọi thao tác của BTC", JUDGE_A, organizers, "FORBIDDEN"],
    ["Cố vấn gọi thao tác của Giám khảo", MENTOR_A, judges, "FORBIDDEN"],
    ["BTC gọi thao tác của Giám khảo", LEAD_A, judges, "FORBIDDEN"],
    ["Sinh viên không thuộc cuộc thi", STUDENT, organizers, "NOT_FOUND"],
    ["STAFF không thuộc cuộc thi", STAFF, judges, "NOT_FOUND"],
    ["ADMIN không được quy tắc cho phép", ADMIN, organizers, "NOT_FOUND"],
  ] as const)("%s → %s", (_name, who, rule, expected) => {
    expect(decideAccess(who, rule)).toBe(expected);
  });

  it("vai trò ở cuộc thi khác không mang sang", () => {
    const rule: AccessRule = {
      scope: "competition",
      competition: COMP_B,
      roles: ["LEAD", "COLLABORATOR", "JUDGE", "MENTOR"],
    };
    for (const who of [LEAD_A, COLLABORATOR_A, JUDGE_A, MENTOR_A]) {
      expect(decideAccess(who, rule)).toBe("NOT_FOUND");
    }
  });

  it("một người có thể vừa là Cố vấn ở cuộc thi này vừa là sinh viên ở cuộc thi khác", () => {
    expect(decideAccess(MENTOR_A, mentors)).toBe("ALLOW");
    expect(
      decideAccess(MENTOR_A, { scope: "competition", competition: COMP_B, roles: ["MENTOR"] }),
    ).toBe("NOT_FOUND");
  });

  it("người giữ nhiều vai trò được phép nếu một vai trò khớp", () => {
    const both = principal("STAFF", {
      judgeCompetitionIds: [COMP_A.id],
      mentorCompetitionIds: [COMP_A.id],
    });
    expect(decideAccess(both, mentors)).toBe("ALLOW");
  });

  it("cuộc thi đã công bố: người ngoài phạm vi nhận 403", () => {
    expect(decideAccess(STUDENT, { ...organizers, isPublic: true })).toBe("FORBIDDEN");
  });
});

describe("decideAccess: BTC theo từng cuộc thi (N14, T-435)", () => {
  const COMP_A2 = { id: "0193f000-0000-7000-8000-0000000000c3", organizerUnitId: UNIT_A } as const;
  const assigned = principal("STUDENT", {
    organizerUnits: [{ organizerUnitId: UNIT_A, role: "COLLABORATOR" }],
    competitionOrganizers: [{ competitionId: COMP_A.id, role: "COLLABORATOR" }],
  });
  const competitionLead = principal("STUDENT", {
    competitionOrganizers: [{ competitionId: COMP_A.id, role: "LEAD" }],
  });
  const rule = (
    competition: typeof COMP_A | typeof COMP_A2 | typeof COMP_B,
    roles: readonly ("LEAD" | "COLLABORATOR")[] = ["LEAD", "COLLABORATOR"],
  ): AccessRule => ({ scope: "competitionOrganizer", competition, roles });

  it.each([
    ["Chủ trì đơn vị ở mọi cuộc thi của đơn vị", LEAD_A, rule(COMP_A2, ["LEAD"]), "ALLOW"],
    ["Chủ trì đơn vị ở cuộc thi của đơn vị khác", LEAD_A, rule(COMP_B), "NOT_FOUND"],
    ["Cộng tác viên đơn vị chưa được giao", COLLABORATOR_A, rule(COMP_A), "NOT_FOUND"],
    ["Cộng tác viên ở cuộc thi được giao", assigned, rule(COMP_A), "ALLOW"],
    ["Cộng tác viên ở cuộc thi khác cùng đơn vị", assigned, rule(COMP_A2), "NOT_FOUND"],
    ["Cộng tác viên làm việc của Chủ trì", assigned, rule(COMP_A, ["LEAD"]), "FORBIDDEN"],
    ["Chủ trì cuộc thi không thuộc đơn vị", competitionLead, rule(COMP_A, ["LEAD"]), "ALLOW"],
    ["Chủ trì cuộc thi ở cuộc thi khác", competitionLead, rule(COMP_A2), "NOT_FOUND"],
    ["Quản trị không tự có quyền BTC", ADMIN, rule(COMP_A), "NOT_FOUND"],
    ["Giám khảo của cuộc thi", JUDGE_A, rule(COMP_A), "FORBIDDEN"],
    ["Cố vấn của cuộc thi khác", MENTOR_A, rule(COMP_A2), "NOT_FOUND"],
  ] as const)("%s → %#", (_name, who, access, expected) => {
    expect(decideAccess(who, access)).toBe(expected);
  });
});

describe("assertAccess", () => {
  const rule: AccessRule = { scope: "organizerUnit", organizerUnitId: UNIT_A, roles: ["LEAD"] };

  it("không ném khi được phép", () => {
    expect(() => assertAccess(LEAD_A, rule)).not.toThrow();
  });

  it.each([
    [COLLABORATOR_A, "FORBIDDEN", 403],
    [STUDENT, "NOT_FOUND", 404],
  ] as const)("ném ApiError đúng mã", (who, errorCode, statusCode) => {
    const thrown = (() => {
      try {
        assertAccess(who, rule);
      } catch (error) {
        return error;
      }
      return undefined;
    })();
    expect(thrown).toBeInstanceOf(ApiError);
    expect(thrown).toMatchObject({ errorCode, statusCode });
  });
});
