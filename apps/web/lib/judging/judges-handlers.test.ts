import type { Principal } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";
import { apiRoute } from "@/lib/api/route";
import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { createListCompetitionJudgesHandler } from "./judges-handlers";
import { listCompetitionJudgesEndpoint } from "./judges-endpoints";

const competitionId = "018f0000-0000-7000-8000-000000000010";
const unitId = "018f0000-0000-7000-8000-000000000011";
const judgeId = "018f0000-0000-7000-8000-000000000012";
const invitationId = "018f0000-0000-7000-8000-000000000013";
const teamId = "018f0000-0000-7000-8000-000000000014";
const now = new Date("2026-12-17T12:00:00.000Z");

function principal(
  grants: Principal["grants"] = {
    organizerUnits: [{ organizerUnitId: unitId, role: "COLLABORATOR" }],
    competitionOrganizers: [{ competitionId, role: "COLLABORATOR" }],
    judgeCompetitionIds: [],
    mentorCompetitionIds: [],
  },
): Principal {
  return { userId: "018f0000-0000-7000-8000-000000000015", systemRole: "STUDENT", grants };
}

function setup({
  grants,
  competition = { id: competitionId, organizerUnitId: unitId },
  invitations = [],
  reviews = [],
  members = [],
  conflicts = [
    { judgeId, teamId, faculty: null },
    { judgeId, teamId, faculty: null },
  ],
}: {
  grants?: Principal["grants"];
  competition?: { id: string; organizerUnitId: string } | null;
  invitations?: unknown[];
  reviews?: unknown[];
  members?: { id: string }[];
  conflicts?: { judgeId: string; teamId: string | null; faculty: string | null }[];
} = {}) {
  const findInvitations = vi.fn().mockResolvedValue(invitations);
  const findConflicts = vi.fn().mockResolvedValue(conflicts);
  const prisma = {
    competition: { findUnique: vi.fn().mockResolvedValue(competition) },
    invitation: { findMany: findInvitations },
    team: { findMany: vi.fn().mockResolvedValue([{ id: teamId, members }]) },
    judgeConflict: { findMany: findConflicts },
    judgeFacultyReview: { findMany: vi.fn().mockResolvedValue(reviews) },
    judgeAssignment: {
      findMany: vi.fn().mockResolvedValue([
        { judgeId, status: "ASSIGNED" },
        { judgeId, status: "LOCKED" },
      ]),
    },
  } as unknown as PrismaClient;
  const get = apiRoute(
    listCompetitionJudgesEndpoint,
    createListCompetitionJudgesHandler({
      prisma: () => prisma,
      now: () => now,
      principal: () => Promise.resolve(principal(grants)),
    }),
  );
  const request = () =>
    get(new Request(`http://localhost/api/v1/organizer/competitions/${competitionId}/judges`), {
      params: Promise.resolve({ competitionId }),
    });
  return { prisma, request, findInvitations, findConflicts };
}

describe("API-97 competition judges", () => {
  it("returns accepted identity and COI data, while pending identity stays null", async () => {
    const expiredAt = new Date("2026-12-18T00:00:00.000Z");
    const { request, findConflicts } = setup({
      invitations: [
        {
          id: invitationId,
          status: "ACCEPTED",
          expiresAt: expiredAt,
          coiDeclaredAt: now,
          acceptedById: judgeId,
          acceptedBy: { fullName: "Giám khảo A" },
        },
        {
          id: "018f0000-0000-7000-8000-000000000016",
          status: "PENDING",
          expiresAt: expiredAt,
          coiDeclaredAt: null,
          acceptedById: null,
          acceptedBy: null,
          email: "private@example.test",
          invitedById: "018f0000-0000-7000-8000-000000000017",
        },
      ],
    });
    const response = await request();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = (await response.json()) as {
      invitationId: string;
      judgeId: string | null;
      name: string | null;
      invitationStatus: string;
      coiDeclared: boolean;
      conflictTeamIds: string[];
      assignmentCount: number;
    }[];
    expect(body).toEqual([
      {
        invitationId,
        judgeId,
        name: "Giám khảo A",
        invitationStatus: "ACCEPTED",
        coiDeclared: true,
        conflictTeamIds: [teamId],
        conflictFaculties: [],
        facultyReviews: [],
        assignmentCount: 2,
        openAssignmentCount: 1,
      },
      {
        invitationId: "018f0000-0000-7000-8000-000000000016",
        judgeId: null,
        name: null,
        invitationStatus: "PENDING",
        coiDeclared: false,
        conflictTeamIds: [],
        conflictFaculties: [],
        facultyReviews: [],
        assignmentCount: 0,
        openAssignmentCount: 0,
      },
    ]);
    expect(JSON.stringify(body)).not.toContain("private@example.test");
    expect(findConflicts).toHaveBeenCalledWith(
      expect.objectContaining({ where: { competitionId, judgeId: { in: [judgeId] } } }),
    );
  });

  it("reports pending invitations past expiry as EXPIRED with no identity", async () => {
    const { request } = setup({
      invitations: [
        {
          id: invitationId,
          status: "PENDING",
          expiresAt: new Date(now.getTime() - 1),
          coiDeclaredAt: null,
          acceptedById: null,
          acceptedBy: null,
        },
      ],
    });
    const response = await request();
    await expect(response.json()).resolves.toMatchObject([
      { judgeId: null, name: null, invitationStatus: "EXPIRED" },
    ]);
  });

  it("distinguishes a faculty declaration from an empty declaration without assuming a match", async () => {
    const invitation = {
      id: invitationId,
      status: "ACCEPTED",
      expiresAt: new Date("2026-12-18T00:00:00Z"),
      coiDeclaredAt: now,
      facultyReviewVersion: null,
      acceptedById: judgeId,
      acceptedBy: { fullName: "Giám khảo A" },
    };
    const empty = await setup({ invitations: [invitation], conflicts: [] }).request();
    await expect(empty.json()).resolves.toMatchObject([
      { coiDeclared: true, conflictTeamIds: [], conflictFaculties: [], facultyReviews: [] },
    ]);
    const faculty = await setup({
      invitations: [invitation],
      conflicts: [{ judgeId, teamId: null, faculty: "Khoa CNTT" }],
    }).request();
    await expect(faculty.json()).resolves.toMatchObject([
      {
        coiDeclared: true,
        conflictTeamIds: [],
        conflictFaculties: ["Khoa CNTT"],
        facultyReviews: [{ teamId, status: "PENDING_REVIEW" }],
      },
    ]);
  });

  it("returns a stored decision only while declaration version and roster snapshot match", async () => {
    const reviewVersion = "018f0000-0000-7000-8000-000000000018";
    const memberId = "018f0000-0000-7000-8000-000000000019";
    const invitation = {
      id: invitationId,
      status: "ACCEPTED",
      expiresAt: new Date("2026-12-18T00:00:00Z"),
      coiDeclaredAt: now,
      facultyReviewVersion: reviewVersion,
      acceptedById: judgeId,
      acceptedBy: { fullName: "Giám khảo A" },
    };
    const review = {
      judgeId,
      teamId,
      facultyReviewVersion: reviewVersion,
      rosterMemberIds: [memberId],
      status: "CLEARED",
      reviewedAt: now,
      reviewedById: unitId,
      reason: "Đã đối chiếu danh sách xác nhận",
      evidence: "Mã hồ sơ 42",
      reviewedMemberIds: [memberId],
    };
    const current = await setup({
      invitations: [invitation],
      conflicts: [{ judgeId, teamId: null, faculty: "Khoa CNTT" }],
      reviews: [review],
      members: [{ id: memberId }],
    }).request();
    await expect(current.json()).resolves.toMatchObject([
      { facultyReviews: [{ teamId, status: "CLEARED", reviewedMemberCount: 1 }] },
    ]);

    const changedRoster = await setup({
      invitations: [invitation],
      conflicts: [{ judgeId, teamId: null, faculty: "Khoa CNTT" }],
      reviews: [review],
      members: [{ id: "018f0000-0000-7000-8000-000000000020" }],
    }).request();
    await expect(changedRoster.json()).resolves.toMatchObject([
      { facultyReviews: [{ teamId, status: "PENDING_REVIEW", reviewedAt: null }] },
    ]);
  });

  it("does not read invitation data outside the caller's competition scope", async () => {
    const { request, findInvitations } = setup({
      grants: {
        organizerUnits: [{ organizerUnitId: unitId, role: "COLLABORATOR" }],
        competitionOrganizers: [],
        judgeCompetitionIds: [],
        mentorCompetitionIds: [],
      },
    });
    const response = await request();
    expect(response.status).toBe(404);
    expect(findInvitations).not.toHaveBeenCalled();
  });

  it("returns FORBIDDEN for a JUDGE in the competition instead of exposing the council", async () => {
    const { request, findInvitations } = setup({
      grants: {
        organizerUnits: [],
        competitionOrganizers: [],
        judgeCompetitionIds: [competitionId],
        mentorCompetitionIds: [],
      },
    });
    const response = await request();
    expect(response.status).toBe(403);
    expect(findInvitations).not.toHaveBeenCalled();
  });

  it("returns NOT_FOUND for a missing competition", async () => {
    const { request, findInvitations } = setup({ competition: null });
    const response = await request();
    expect(response.status).toBe(404);
    expect(findInvitations).not.toHaveBeenCalled();
  });

  it("publishes API-97 in OpenAPI", () => {
    expect(apiEndpoints).toContain(listCompetitionJudgesEndpoint);
    const document = buildOpenApiDocument(apiEndpoints);
    expect(
      document.paths?.["/api/v1/organizer/competitions/{competitionId}/judges"]?.get?.operationId,
    ).toBe("API-97");
    const serialized = JSON.stringify(document);
    expect(serialized).toContain("conflictFaculties");
    expect(serialized).toContain("facultyReviews");
    expect(serialized).toContain("PENDING_REVIEW");
  });
});
