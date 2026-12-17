import { type Principal } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";

import { createGetJudgeConflictsHandler, type GetJudgeConflictsDeps } from "./conflicts-handlers";
import { getJudgeConflictsEndpoint } from "./conflicts-endpoints";

const ORIGIN = "http://localhost:3000";
const COMPETITION_ID = "0193b000-0000-7000-8000-000000000201";
const USER_ID = "0193b000-0000-7000-8000-000000000010";
const TEAM_ID = "0193b000-0000-7000-8000-000000000301";

function makePrincipal(grants: Principal["grants"]): Principal {
  return { userId: USER_ID, systemRole: "STUDENT", grants };
}

function setup(
  options: {
    readonly competition?: { readonly id: string; readonly organizerUnitId: string } | null;
    readonly principal?: Principal;
  } = {},
) {
  const findConflicts = vi
    .fn()
    .mockResolvedValue([
      { teamId: TEAM_ID, faculty: null, kind: "SUPERVISOR", reason: "Hướng dẫn đội này" },
    ]);
  const findTeams = vi.fn().mockResolvedValue([{ id: TEAM_ID, name: "Đội thử nghiệm" }]);
  const prisma = {
    competition: {
      findUnique: vi
        .fn()
        .mockResolvedValue(
          options.competition === undefined
            ? { id: COMPETITION_ID, organizerUnitId: "0193b000-0000-7000-8000-000000000401" }
            : options.competition,
        ),
    },
    judgeConflict: {
      findMany: findConflicts,
    },
    team: {
      findMany: findTeams,
    },
  } as unknown as PrismaClient;
  const principal = vi.fn(() =>
    Promise.resolve(
      options.principal ??
        makePrincipal({
          organizerUnits: [],
          judgeCompetitionIds: [COMPETITION_ID],
          mentorCompetitionIds: [],
        }),
    ),
  );
  const deps: GetJudgeConflictsDeps = {
    prisma: () => prisma,
    now: () => new Date("2026-12-17T00:00:00.000Z"),
    principal,
  };
  const get = apiRoute(getJudgeConflictsEndpoint, createGetJudgeConflictsHandler(deps));
  return { prisma, principal, findConflicts, findTeams, get };
}

async function requestConflicts(
  get: ReturnType<typeof apiRoute<typeof getJudgeConflictsEndpoint>>,
  competitionId = COMPETITION_ID,
) {
  return get(new Request(`${ORIGIN}/api/v1/judge/competitions/${competitionId}/conflicts`), {
    params: Promise.resolve({ competitionId }),
  });
}

describe("API-109 GET /judge/competitions/{competitionId}/conflicts", () => {
  it("trả khai báo của chính Giám khảo và danh sách đội rút gọn", async () => {
    const { findConflicts, get } = setup();
    const response = await requestConflicts(get);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({
      conflicts: [
        { teamId: TEAM_ID, faculty: null, kind: "SUPERVISOR", reason: "Hướng dẫn đội này" },
      ],
      teams: [{ teamId: TEAM_ID, name: "Đội thử nghiệm" }],
    });
    expect(findConflicts).toHaveBeenCalledWith({
      where: { competitionId: COMPETITION_ID, judgeId: USER_ID },
      orderBy: [{ declaredAt: "asc" }, { id: "asc" }],
      select: { teamId: true, faculty: true, kind: true, reason: true },
    });
  });

  it("không đọc xung đột nếu người dùng chưa được cấp quyền JUDGE", async () => {
    const { findConflicts, get } = setup({
      principal: makePrincipal({
        organizerUnits: [],
        judgeCompetitionIds: [],
        mentorCompetitionIds: [],
      }),
    });
    const response = await requestConflicts(get);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ errorCode: "NOT_FOUND" });
    expect(findConflicts).not.toHaveBeenCalled();
  });

  it("trả 403 cho người có vai trò trong phạm vi nhưng không phải Giám khảo", async () => {
    const { findConflicts, get } = setup({
      principal: makePrincipal({
        organizerUnits: [{ organizerUnitId: "0193b000-0000-7000-8000-000000000401", role: "LEAD" }],
        judgeCompetitionIds: [],
        mentorCompetitionIds: [],
      }),
    });
    const response = await requestConflicts(get);

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ errorCode: "FORBIDDEN" });
    expect(findConflicts).not.toHaveBeenCalled();
  });

  it("trả NOT_FOUND nếu cuộc thi không tồn tại", async () => {
    const { findTeams, get } = setup({ competition: null });
    const response = await requestConflicts(get);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ errorCode: "NOT_FOUND" });
    expect(findTeams).not.toHaveBeenCalled();
  });

  it("đăng ký GET API-109 trong OpenAPI bằng operation ID riêng", () => {
    expect(apiEndpoints).toContain(getJudgeConflictsEndpoint);
    const document = buildOpenApiDocument(apiEndpoints);
    expect(
      document.paths?.["/api/v1/judge/competitions/{competitionId}/conflicts"]?.get?.operationId,
    ).toBe("API-109-GET");
  });
});
