import type { Principal } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { createListRoundJudgeAssignmentsHandler } from "./assignments-handlers";
import { listRoundJudgeAssignmentsEndpoint } from "./assignments-endpoints";

const roundId = "018f0000-0000-7000-8000-000000000201";
const competitionId = "018f0000-0000-7000-8000-000000000202";
const unitId = "018f0000-0000-7000-8000-000000000203";
const assignmentId = "018f0000-0000-7000-8000-000000000204";
const submissionId = "018f0000-0000-7000-8000-000000000205";
const judgeId = "018f0000-0000-7000-8000-000000000206";
const scoreId = "018f0000-0000-7000-8000-000000000207";

function setup(input: { principal?: Principal; roundExists?: boolean } = {}) {
  const findMany = vi.fn().mockResolvedValue([
    {
      id: assignmentId,
      submissionId,
      status: "IN_PROGRESS",
      dueAt: new Date("2026-12-20T00:00:00.000Z"),
      submission: { teamId: competitionId, team: { name: "Team scoped" } },
      judge: { id: judgeId, fullName: "Judge scoped" },
      score: { id: scoreId, status: "DRAFT" },
    },
  ]);
  const count = vi.fn().mockResolvedValue(1);
  const prisma = {
    round: {
      findUnique: vi
        .fn()
        .mockResolvedValue(input.roundExists === false ? null : { id: roundId, competitionId }),
    },
    competition: {
      findUnique: vi.fn().mockResolvedValue({ id: competitionId, organizerUnitId: unitId }),
    },
    judgeAssignment: { findMany, count },
    $transaction: vi.fn(async (queries: Promise<unknown>[]) => Promise.all(queries)),
  } as unknown as PrismaClient;
  const principal = vi.fn(
    (_client: PrismaClient, _request: Request, _now: Date): Promise<Principal> =>
      Promise.resolve(
        input.principal ?? {
          userId: "018f0000-0000-7000-8000-000000000208",
          systemRole: "STAFF",
          grants: {
            organizerUnits: [{ organizerUnitId: unitId, role: "COLLABORATOR" }],
            competitionOrganizers: [{ competitionId, role: "COLLABORATOR" }],
            judgeCompetitionIds: [],
            mentorCompetitionIds: [],
          },
        },
      ),
  );
  const get = apiRoute(
    listRoundJudgeAssignmentsEndpoint,
    createListRoundJudgeAssignmentsHandler({
      prisma: () => prisma,
      now: () => new Date("2026-12-18T00:00:00.000Z"),
      principal: (client, request, now) => principal(client, request, now),
    }),
  );
  const request = (query = "") =>
    get(
      new Request(`http://localhost/api/v1/organizer/rounds/${roundId}/judge-assignments${query}`),
      {
        params: Promise.resolve({ roundId }),
      },
    );
  return { prisma, request, findMany, count, principal };
}

describe("API-165 round judge assignment matrix", () => {
  it("returns scoped rows and stable default pagination", async () => {
    const f = setup();
    const response = await f.request();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: [
        {
          assignmentId,
          submissionId,
          teamId: competitionId,
          teamName: "Team scoped",
          judgeId,
          judgeName: "Judge scoped",
          status: "IN_PROGRESS",
          scoreId,
          scoreStatus: "DRAFT",
        },
      ],
      meta: { page: 1, size: 20, total: 1, totalPages: 1 },
    });
    expect(f.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          competitionId,
          roundId,
          submission: { roundId, team: { competitionId } },
        },
        orderBy: [{ assignedAt: "asc" }, { id: "asc" }],
        skip: 0,
        take: 20,
      }),
    );
  });

  it("applies optional status and bounded page/size filters", async () => {
    const f = setup();
    expect((await f.request("?status=LOCKED&page=2&size=5")).status).toBe(200);
    expect(f.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          competitionId,
          roundId,
          submission: { roundId, team: { competitionId } },
          status: "LOCKED",
        },
        skip: 5,
        take: 5,
      }),
    );
    expect(f.count).toHaveBeenCalledWith({
      where: {
        competitionId,
        roundId,
        submission: { roundId, team: { competitionId } },
        status: "LOCKED",
      },
    });
  });

  it("hides missing rounds and denies a unit collaborator without this competition", async () => {
    const missing = setup({ roundExists: false });
    expect((await missing.request()).status).toBe(404);
    expect(missing.findMany).not.toHaveBeenCalled();

    const outside = setup({
      principal: {
        userId: "018f0000-0000-7000-8000-000000000208",
        systemRole: "STAFF",
        grants: {
          organizerUnits: [{ organizerUnitId: unitId, role: "COLLABORATOR" }],
          competitionOrganizers: [],
          judgeCompetitionIds: [],
          mentorCompetitionIds: [],
        },
      },
    });
    expect((await outside.request()).status).toBe(404);
    expect(outside.findMany).not.toHaveBeenCalled();
  });

  it("registers API-165 in OpenAPI", () => {
    expect(apiEndpoints).toContain(listRoundJudgeAssignmentsEndpoint);
    const document = buildOpenApiDocument(apiEndpoints);
    expect(
      document.paths?.["/api/v1/organizer/rounds/{roundId}/judge-assignments"]?.get?.operationId,
    ).toBe("API-165");
  });
});
