import { type NotifyOutboxEvent, type Principal } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";

import {
  createGetJudgeConflictsHandler,
  createPutJudgeConflictsHandler,
  type GetJudgeConflictsDeps,
} from "./conflicts-handlers";
import { getJudgeConflictsEndpoint, putJudgeConflictsEndpoint } from "./conflicts-endpoints";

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
          competitionOrganizers: [],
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
        competitionOrganizers: [],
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
        competitionOrganizers: [],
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

describe("API-109 PUT notifications", () => {
  function setupPut() {
    type Declaration = {
      teamId: string | null;
      faculty: string | null;
      kind: string;
      reason: string;
    };
    let stored: Declaration[] = [];
    let marker: Date | null = null;
    let facultyReviewVersion: string | null = null;
    const enqueue = vi
      .fn<(args: { create: NotifyOutboxEvent }) => Promise<{ id: string }>>()
      .mockResolvedValue({ id: "event" });
    const removeAssignments = vi.fn().mockResolvedValue({ count: 0 });
    const findAssignments = vi.fn().mockResolvedValue([]);
    const deleteConflicts = vi.fn(() => {
      stored = [];
      return Promise.resolve({ count: 0 });
    });
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(0),
      $queryRaw: vi.fn((strings: TemplateStringsArray) => {
        const query = strings.join("");
        if (query.includes("current_setting"))
          return Promise.resolve([{ isolation: "read committed" }]);
        if (query.includes("nextval")) return Promise.resolve([{ id: 1n }]);
        if (query.includes("competition_organizers"))
          return Promise.resolve([{ userId: TEAM_ID, role: "LEAD", accountStatus: "ACTIVE" }]);
        if (query.includes("FROM competitions")) {
          return Promise.resolve([
            { id: COMPETITION_ID, organizer_unit_id: "0193b000-0000-7000-8000-000000000401" },
          ]);
        }
        return Promise.resolve([]);
      }),
      invitation: {
        findFirst: vi.fn(() =>
          Promise.resolve({ id: TEAM_ID, coiDeclaredAt: marker, facultyReviewVersion }),
        ),
        update: vi.fn(
          ({ data }: { data: { coiDeclaredAt?: Date; facultyReviewVersion?: string | null } }) => {
            if (data.coiDeclaredAt !== undefined) marker = data.coiDeclaredAt;
            if (data.facultyReviewVersion !== undefined)
              facultyReviewVersion = data.facultyReviewVersion;
            return Promise.resolve({});
          },
        ),
      },
      team: { findMany: vi.fn().mockResolvedValue([{ id: TEAM_ID, name: "Đội thử nghiệm" }]) },
      judgeConflict: {
        findMany: vi.fn(() => Promise.resolve(stored)),
        deleteMany: deleteConflicts,
        createMany: vi.fn(({ data }: { data: Declaration[] }) => {
          stored = data;
          return Promise.resolve({ count: data.length });
        }),
      },
      judgeAssignment: { findMany: findAssignments, updateMany: removeAssignments },
      auditLog: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: "audit" }),
      },
      competition: {
        findUniqueOrThrow: vi.fn().mockResolvedValue({ title: "Cuộc thi thử nghiệm" }),
      },
      organizerMember: { findMany: vi.fn().mockResolvedValue([{ userId: USER_ID }]) },
      outboxEvent: { upsert: enqueue },
    };
    const prisma = {
      $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx),
    } as unknown as PrismaClient;
    const put = apiRoute(
      putJudgeConflictsEndpoint,
      createPutJudgeConflictsHandler({
        prisma: () => prisma,
        now: () => new Date("2026-12-17T00:00:00.000Z"),
        principal: () =>
          Promise.resolve(
            makePrincipal({
              organizerUnits: [],
              competitionOrganizers: [],
              judgeCompetitionIds: [COMPETITION_ID],
              mentorCompetitionIds: [],
            }),
          ),
      }),
    );
    return {
      enqueue,
      deleteConflicts,
      findAssignments,
      removeAssignments,
      put: (conflicts: unknown[]) =>
        put(
          new Request(`${ORIGIN}/api/v1/judge/competitions/${COMPETITION_ID}/conflicts`, {
            method: "PUT",
            body: JSON.stringify({ conflicts }),
          }),
          { params: Promise.resolve({ competitionId: COMPETITION_ID }) },
        ),
    };
  }

  const faculty = { faculty: "Khoa CNTT", kind: "SAME_FACULTY", reason: "Quan hệ công tác" };
  const team = { teamId: TEAM_ID, kind: "OTHER", reason: "COI" };

  it("notifies only once for equivalent declarations and again for genuine changes", async () => {
    const f = setupPut();
    expect((await f.put([faculty, team])).status).toBe(200);
    expect((await f.put([team, { ...faculty, faculty: " Khoa CNTT " }, faculty])).status).toBe(200);
    expect(f.enqueue).toHaveBeenCalledTimes(1);
    expect(f.deleteConflicts).toHaveBeenCalledTimes(1);
    expect(f.enqueue.mock.calls[0]?.[0].create.payload.body).toContain(COMPETITION_ID);
    expect(f.enqueue.mock.calls[0]?.[0].create.payload.body).toContain("Cuộc thi thử nghiệm");
    expect(f.enqueue.mock.calls[0]?.[0].create.payload.linkPath).toBe(
      `/organizer/competitions/${COMPETITION_ID}/judges`,
    );
    expect((await f.put([{ ...faculty, reason: "Lý do mới" }, team])).status).toBe(200);
    expect(f.enqueue).toHaveBeenCalledTimes(2);
    expect((await f.put([team])).status).toBe(200);
    expect(f.enqueue).toHaveBeenCalledTimes(3);
    expect((await f.put([team])).status).toBe(200);
    expect(f.enqueue).toHaveBeenCalledTimes(3);
  });

  it("still checks assignments and notifies once if a repeated declaration removes a new assignment", async () => {
    const f = setupPut();
    expect((await f.put([team])).status).toBe(200);
    expect(f.enqueue).not.toHaveBeenCalled();
    f.findAssignments.mockResolvedValueOnce([{ id: "assignment", status: "ASSIGNED" }]);
    expect((await f.put([team])).status).toBe(200);
    expect(f.enqueue).toHaveBeenCalledTimes(1);
    expect((await f.put([team])).status).toBe(200);
    expect(f.enqueue).toHaveBeenCalledTimes(1);
    expect(f.findAssignments).toHaveBeenCalledTimes(3);
    expect(f.removeAssignments).toHaveBeenCalledTimes(1);
  });
});
