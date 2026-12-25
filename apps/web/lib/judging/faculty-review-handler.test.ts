import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";
import { apiRoute } from "@/lib/api/route";
import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { createReviewJudgeFacultyHandler } from "./faculty-review-handler";
import { reviewJudgeFacultyEndpoint } from "./faculty-review-endpoints";

const competitionId = "018f0000-0000-7000-8000-000000000101";
const unitId = "018f0000-0000-7000-8000-000000000102";
const reviewerId = "018f0000-0000-7000-8000-000000000103";
const judgeId = "018f0000-0000-7000-8000-000000000104";
const teamId = "018f0000-0000-7000-8000-000000000105";
const memberId = "018f0000-0000-7000-8000-000000000106";
const reviewId = "018f0000-0000-7000-8000-000000000107";
const now = new Date("2026-12-18T04:00:00.000Z");

function setup(options: { role?: string; teamCompetitionId?: string; memberIds?: string[] } = {}) {
  let storedReview: Record<string, unknown> | null = null;
  const assignments = [
    {
      id: "018f0000-0000-7000-8000-000000000108",
      status: "ASSIGNED",
      roundId: "018f0000-0000-7000-8000-000000000113",
      dueAt: null,
    },
  ];
  const queryRaw = vi.fn((strings: TemplateStringsArray) => {
    const query = strings.join("");
    if (query.includes("SELECT id, organizer_unit_id FROM competitions")) {
      return Promise.resolve([{ id: competitionId, organizer_unit_id: unitId }]);
    }
    if (query.includes("current_setting"))
      return Promise.resolve([{ isolation: "read committed" }]);
    if (query.includes("nextval")) return Promise.resolve([{ id: 1n }]);
    if (query.includes("FROM organizer_units")) return Promise.resolve([{ status: "APPROVED" }]);
    if (query.includes("bool_or"))
      return Promise.resolve([{ userId: unitId, role: "LEAD", accountStatus: "ACTIVE" }]);
    if (query.includes("SELECT role FROM competition_organizers"))
      return Promise.resolve(options.role === undefined ? [{ role: "COLLABORATOR" }] : []);
    return Promise.resolve([]);
  });
  const created = vi.fn(({ data }: { data: Record<string, unknown> }) => {
    storedReview = { id: reviewId, ...data };
    return storedReview;
  });
  const auditCreate = vi.fn().mockResolvedValue({ id: "018f0000-0000-7000-8000-000000000109" });
  const enqueue = vi.fn().mockResolvedValue({ id: "outbox" });
  const tx = {
    $queryRaw: queryRaw,
    $executeRaw: vi.fn().mockResolvedValue(0),
    invitation: {
      findFirst: vi.fn().mockResolvedValue({
        id: "018f0000-0000-7000-8000-000000000110",
        coiDeclaredAt: now,
        facultyReviewVersion: "018f0000-0000-7000-8000-000000000111",
      }),
    },
    judgeConflict: { count: vi.fn().mockResolvedValue(1) },
    team: {
      findFirst: vi
        .fn()
        .mockResolvedValue(
          options.teamCompetitionId === undefined || options.teamCompetitionId === competitionId
            ? { id: teamId }
            : null,
        ),
    },
    teamMember: {
      findMany: vi.fn().mockResolvedValue((options.memberIds ?? [memberId]).map((id) => ({ id }))),
    },
    judgeFacultyReview: {
      findFirst: vi.fn(() => storedReview),
      create: created,
    },
    judgeAssignment: {
      findMany: vi.fn(({ where }: { where: { status: { in: string[] } } }) =>
        where.status.in.includes("ASSIGNED") ? assignments : [],
      ),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    auditLog: { findFirst: vi.fn().mockResolvedValue(null), create: auditCreate },
    outboxEvent: { upsert: enqueue },
    round: {
      findUniqueOrThrow: vi
        .fn()
        .mockResolvedValue({ name: "Vòng 1", competition: { title: "Cuộc thi" } }),
    },
  };
  const prisma = {
    $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx),
  } as unknown as PrismaClient;
  const handler = createReviewJudgeFacultyHandler({
    prisma: () => prisma,
    now: () => now,
    session: () => Promise.resolve({ user: { id: reviewerId } }) as never,
  });
  const put = apiRoute(reviewJudgeFacultyEndpoint, handler);
  const request = (status: "CONFLICT" | "CLEARED", reviewedMemberIds = [memberId]) =>
    put(
      new Request(
        `http://localhost/api/v1/organizer/competitions/${competitionId}/judges/${judgeId}/teams/${teamId}/faculty-review`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            status,
            reason: "Đối chiếu theo danh sách đã xác nhận",
            evidence: "Hồ sơ đối chiếu 42",
            reviewedMemberIds,
          }),
        },
      ),
      { params: Promise.resolve({ competitionId, judgeId, teamId }) },
    );
  return {
    request,
    tx,
    created,
    auditCreate,
    enqueue,
  };
}

describe("API-170 faculty review", () => {
  it("registers the agreed operation in OpenAPI", () => {
    expect(apiEndpoints).toContain(reviewJudgeFacultyEndpoint);
    const document = buildOpenApiDocument(apiEndpoints);
    expect(
      document.paths?.[
        "/api/v1/organizer/competitions/{competitionId}/judges/{judgeId}/teams/{teamId}/faculty-review"
      ]?.put?.operationId,
    ).toBe("API-170");
  });

  it("stores one conflict decision, replaces active work, audits, and notifies BTC and the judge once on retry", async () => {
    const f = setup();
    const first = await f.request("CONFLICT");
    expect(first.status).toBe(200);
    expect(f.tx.judgeAssignment.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["018f0000-0000-7000-8000-000000000108"] } },
      data: { status: "REPLACED" },
    });
    expect(f.auditCreate).toHaveBeenCalledTimes(2);
    expect(f.enqueue).toHaveBeenCalledTimes(2);

    const retry = await f.request("CONFLICT");
    expect(retry.status).toBe(200);
    expect(f.created).toHaveBeenCalledTimes(1);
    expect(f.auditCreate).toHaveBeenCalledTimes(2);
    expect(f.enqueue).toHaveBeenCalledTimes(2);
  });

  it("requires the complete active roster for CLEARED and rejects a wrong team scope", async () => {
    const changedRoster = setup({
      memberIds: [memberId, "018f0000-0000-7000-8000-000000000112"],
    });
    expect((await changedRoster.request("CLEARED")).status).toBe(409);
    expect(changedRoster.created).not.toHaveBeenCalled();

    const wrongScope = setup({ teamCompetitionId: "018f0000-0000-7000-8000-000000000999" });
    expect((await wrongScope.request("CLEARED")).status).toBe(404);
    expect(wrongScope.created).not.toHaveBeenCalled();
  });

  it("allows only active organizer members of the owning unit", async () => {
    const f = setup({ role: "REVOKED" });
    expect((await f.request("CONFLICT")).status).toBe(404);
    expect(f.created).not.toHaveBeenCalled();
  });
});
