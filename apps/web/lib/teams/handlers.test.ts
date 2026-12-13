import { TEAM_INVITE_CODE_PATTERN, TEAM_INVITE_TOKEN_BYTES } from "@ud-nexus/core";
import { describe, expect, it, vi } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiRoute } from "@/lib/api/route";

import {
  createTeamEndpoint,
  getTeamSpaceEndpoint,
  regenerateTeamInviteCodeEndpoint,
} from "./endpoints";
import {
  classifyTeamUniqueViolation,
  createCreateTeamHandler,
  createGetTeamSpaceHandler,
  createRegenerateTeamInviteCodeHandler,
  type TeamsDeps,
} from "./handlers";
import {
  generateTeamInviteCode,
  generateTeamInviteCredentials,
  hashInviteLinkToken,
} from "./invite-crypto";

const SHA256_HEX = /^[0-9a-f]{64}$/;

describe("invite-crypto: sinh mã Crockford Base32 và token 128 bit (T-021)", () => {
  it("sinh mã 6 ký tự chuẩn Crockford Base32 không chứa I, L, O, U", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      const code = generateTeamInviteCode();
      expect(code).toMatch(TEAM_INVITE_CODE_PATTERN);
      expect(code).not.toMatch(/[ILOU]/);
      seen.add(code);
    }
    expect(seen.size).toBeGreaterThan(190);
  });

  it("sinh raw token ngẫu nhiên đúng 128 bit (16 bytes) và SHA-256 hash 64 hex khác raw token", () => {
    const a = generateTeamInviteCredentials();
    const b = generateTeamInviteCredentials();

    expect(a.rawCode).toMatch(TEAM_INVITE_CODE_PATTERN);
    expect(Buffer.from(a.rawToken, "base64url").byteLength).toBe(TEAM_INVITE_TOKEN_BYTES);
    expect(a.tokenHash).toMatch(SHA256_HEX);
    expect(a.tokenHash).toBe(hashInviteLinkToken(a.rawToken));
    expect(a.tokenHash).not.toBe(a.rawToken);
    expect(a.rawToken).not.toBe(b.rawToken);
    expect(a.tokenHash).not.toBe(b.tokenHash);
  });
});

describe("OpenAPI và Zod validation cho API-21, API-22, API-23 (T-021)", () => {
  it("đăng ký đầy đủ API-21, API-22, API-23 vào tài liệu OpenAPI 3.1 hợp lệ", () => {
    const doc = buildOpenApiDocument(apiEndpoints);

    const api21 = doc.paths?.["/api/v1/teams"]?.post;
    const api22 = doc.paths?.["/api/v1/teams/{teamId}"]?.get;
    const api23 = doc.paths?.["/api/v1/teams/{teamId}/invite-code"]?.post;

    expect(api21?.operationId).toBe("API-21");
    expect(api22?.operationId).toBe("API-22");
    expect(api23?.operationId).toBe("API-23");

    expect(Object.keys(api21?.responses ?? {})).toEqual(
      expect.arrayContaining(["201", "400", "401", "403", "404", "409", "500"]),
    );
    expect(Object.keys(api22?.responses ?? {})).toEqual(
      expect.arrayContaining(["200", "400", "401", "403", "404", "500"]),
    );
    expect(Object.keys(api23?.responses ?? {})).toEqual(
      expect.arrayContaining(["201", "400", "401", "403", "404", "409", "500"]),
    );
  });

  it("từ chối đầu vào sai bằng 400 VALIDATION_ERROR kèm correlationId và chi tiết trường lỗi", async () => {
    const unusedDeps = {
      prisma: () => {
        throw new Error("Không được gọi Prisma khi validation đã lỗi");
      },
      generateInvite: generateTeamInviteCredentials,
      webOrigin: () => "http://localhost:3000",
      inviteTtlDays: () => 7,
      now: () => new Date("2026-12-13T10:00:00Z"),
    } satisfies TeamsDeps;

    const postTeam = apiRoute(createTeamEndpoint, createCreateTeamHandler(unusedDeps));
    const getTeam = apiRoute(getTeamSpaceEndpoint, createGetTeamSpaceHandler(unusedDeps));
    const rotateCode = apiRoute(
      regenerateTeamInviteCodeEndpoint,
      createRegenerateTeamInviteCodeHandler(unusedDeps),
    );

    const badBodyRes = await postTeam(
      new Request("http://localhost:3000/api/v1/teams", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ competitionId: "not-a-uuid", name: "   " }),
      }),
    );
    expect(badBodyRes.status).toBe(400);
    expect(badBodyRes.headers.get("x-correlation-id")).toBeTruthy();
    const badBody = (await badBodyRes.json()) as {
      errorCode: string;
      details?: { fields: unknown[] };
    };
    expect(badBody.errorCode).toBe("VALIDATION_ERROR");
    expect(badBody.details?.fields.length).toBeGreaterThanOrEqual(2);

    const longNameRes = await postTeam(
      new Request("http://localhost:3000/api/v1/teams", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          competitionId: "01940000-0000-7000-8000-000000000001",
          name: "A".repeat(121),
        }),
      }),
    );
    expect(longNameRes.status).toBe(400);

    const badTeamIdRes = await getTeam(
      new Request("http://localhost:3000/api/v1/teams/not-uuid", { method: "GET" }),
      { params: Promise.resolve({ teamId: "not-uuid" }) },
    );
    expect(badTeamIdRes.status).toBe(400);
    expect(((await badTeamIdRes.json()) as { errorCode: string }).errorCode).toBe(
      "VALIDATION_ERROR",
    );

    const badRotateIdRes = await rotateCode(
      new Request("http://localhost:3000/api/v1/teams/bad-id/invite-code", { method: "POST" }),
      { params: Promise.resolve({ teamId: "bad-id" }) },
    );
    expect(badRotateIdRes.status).toBe(400);
    expect(((await badRotateIdRes.json()) as { errorCode: string }).errorCode).toBe(
      "VALIDATION_ERROR",
    );
  });

  const FAKE_USER_ID = "01940000-0000-7000-8000-000000000010";
  const FAKE_UNI_ID = "01940000-0000-7000-8000-000000000020";
  const FAKE_COMP_ID = "01940000-0000-7000-8000-000000000030";
  const FAKE_TEAM_ID = "01940000-0000-7000-8000-000000000099";

  function makeFakeSession() {
    return {
      id: "sess-1",
      userId: FAKE_USER_ID,
      csrfSecretHash: hashInviteLinkToken("valid-csrf"),
      idleTimeoutMinutes: null,
      lastSeenAt: new Date("2026-12-13T09:59:50Z"),
      expiresAt: new Date("2026-12-20T10:00:00Z"),
      absoluteExpiresAt: new Date("2027-01-12T10:00:00Z"),
      revokedAt: null,
      user: {
        id: FAKE_USER_ID,
        systemRole: "STUDENT",
        accountStatus: "ACTIVE",
        verificationStatus: "DOMAIN_VERIFIED",
        universityId: FAKE_UNI_ID,
        studentCode: null,
        anonymizedAt: null,
      },
    };
  }

  function makeFakeCompetition() {
    return {
      id: FAKE_COMP_ID,
      status: "PUBLISHED",
      registrationDeadline: new Date("2026-12-25T00:00:00Z"),
      minTeamSize: 2,
      maxTeamSize: 4,
      minUniversities: 2,
      rounds: [
        {
          id: "01940000-0000-7000-8000-000000000040",
          seq: 1,
          name: "Vòng 1",
          status: "OPEN",
          opensAt: new Date("2026-12-10T00:00:00Z"),
          submissionDeadline: new Date("2026-12-30T00:00:00Z"),
        },
      ],
    };
  }

  it("API-21 trả 500 INTERNAL_ERROR nếu vẫn trùng mã mời sau toàn bộ số lần thử lại", async () => {
    const collisionError = Object.assign(new Error("Unique constraint failed"), {
      code: "P2002",
      meta: { target: ["ux_teams_invite_code_active"] },
    });
    const txSpy = vi.fn().mockRejectedValue(collisionError);
    const generateSpy = vi.fn(generateTeamInviteCredentials);

    const fakePrisma = {
      authSession: { findUnique: vi.fn().mockResolvedValue(makeFakeSession()) },
      competition: { findUnique: vi.fn().mockResolvedValue(makeFakeCompetition()) },
      $transaction: txSpy,
    };

    const postTeam = apiRoute(
      createTeamEndpoint,
      createCreateTeamHandler({
        prisma: () => fakePrisma as unknown as ReturnType<TeamsDeps["prisma"]>,
        generateInvite: generateSpy,
        webOrigin: () => "http://localhost:3000",
        inviteTtlDays: () => 7,
        now: () => new Date("2026-12-13T10:00:00Z"),
      }),
    );

    const res = await postTeam(
      new Request("http://localhost:3000/api/v1/teams", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: "ud_session=fake-session-token",
          "x-csrf-token": "valid-csrf",
        },
        body: JSON.stringify({
          competitionId: FAKE_COMP_ID,
          name: "Đội trùng mã liên tiếp",
        }),
      }),
    );

    expect(res.status).toBe(500);
    expect(txSpy).toHaveBeenCalledTimes(5);
    expect(generateSpy).toHaveBeenCalledTimes(5);
    expect(((await res.json()) as { errorCode: string }).errorCode).toBe("INTERNAL_ERROR");
  });

  it("phân loại đúng tên các chỉ mục P2002 của migration T-016 và không nhầm ux_one_team_per_competition thành trùng mã mời", async () => {
    expect(
      classifyTeamUniqueViolation({
        code: "P2002",
        meta: {
          driverAdapterError: { cause: { constraint: { index: "ux_one_team_per_competition" } } },
        },
      }),
    ).toBe("MEMBER");
    expect(
      classifyTeamUniqueViolation({
        code: "P2002",
        meta: { target: ["ux_team_members_active"] },
      }),
    ).toBe("MEMBER");
    expect(
      classifyTeamUniqueViolation({
        code: "P2002",
        meta: { target: ["ux_team_one_leader"] },
      }),
    ).toBe("MEMBER");
    expect(
      classifyTeamUniqueViolation({
        code: "P2002",
        meta: { target: ["ux_teams_invite_code_active"] },
      }),
    ).toBe("INVITE");
    expect(
      classifyTeamUniqueViolation({
        code: "P2002",
        meta: { target: ["ux_teams_invite_link"] },
      }),
    ).toBe("INVITE");
    expect(
      classifyTeamUniqueViolation({
        code: "P2002",
        meta: { target: ["ux_teams_competition_name"] },
      }),
    ).toBe("NAME");
    expect(classifyTeamUniqueViolation({ code: "P2002", meta: {} })).toBe("UNKNOWN");

    // Khi $transaction ném P2002 từ ux_one_team_per_competition, API-21 trả 409 ALREADY_IN_TEAM ngay ở lần 1 (không retry).
    const memberUniqueErr = Object.assign(new Error("Unique constraint failed"), {
      code: "P2002",
      meta: {
        driverAdapterError: { cause: { constraint: { index: "ux_one_team_per_competition" } } },
      },
    });
    const txSpy = vi.fn().mockRejectedValue(memberUniqueErr);
    const fakePrisma = {
      authSession: { findUnique: vi.fn().mockResolvedValue(makeFakeSession()) },
      competition: { findUnique: vi.fn().mockResolvedValue(makeFakeCompetition()) },
      $transaction: txSpy,
    };

    const postTeam = apiRoute(
      createTeamEndpoint,
      createCreateTeamHandler({
        prisma: () => fakePrisma as unknown as ReturnType<TeamsDeps["prisma"]>,
        generateInvite: generateTeamInviteCredentials,
        webOrigin: () => "http://localhost:3000",
        inviteTtlDays: () => 7,
        now: () => new Date("2026-12-13T10:00:00Z"),
      }),
    );

    const res = await postTeam(
      new Request("http://localhost:3000/api/v1/teams", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: "ud_session=fake-session-token",
          "x-csrf-token": "valid-csrf",
        },
        body: JSON.stringify({
          competitionId: FAKE_COMP_ID,
          name: "Đội trùng thành viên",
        }),
      }),
    );

    expect(res.status).toBe(409);
    expect(((await res.json()) as { errorCode: string }).errorCode).toBe("ALREADY_IN_TEAM");
    expect(txSpy).toHaveBeenCalledTimes(1);
  });

  it("API-23 trả 500 INTERNAL_ERROR và không gọi update nếu bộ sinh lặp lại đúng mã hoặc băm cũ cả 5 lần", async () => {
    const existingCode = "7K9M2P";
    const existingHash = hashInviteLinkToken("old-raw-token");
    const updateSpy = vi.fn();

    const fakeTx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      team: {
        findUnique: vi.fn().mockResolvedValue({
          id: FAKE_TEAM_ID,
          status: "RECRUITING",
          inviteCode: existingCode,
          inviteLinkTokenHash: existingHash,
          competition: { minTeamSize: 2, maxTeamSize: 4, minUniversities: 2 },
          members: [{ userId: FAKE_USER_ID, role: "LEADER", universityId: FAKE_UNI_ID }],
        }),
        update: updateSpy,
      },
    };

    const fakePrisma = {
      authSession: { findUnique: vi.fn().mockResolvedValue(makeFakeSession()) },
      $transaction: vi.fn((cb: (tx: typeof fakeTx) => Promise<unknown>) => cb(fakeTx)),
    };

    const generateSpy = vi.fn(() => ({
      rawCode: existingCode,
      rawToken: "brand-new-token",
      tokenHash: hashInviteLinkToken("brand-new-token"),
    }));

    const rotateCode = apiRoute(
      regenerateTeamInviteCodeEndpoint,
      createRegenerateTeamInviteCodeHandler({
        prisma: () => fakePrisma as unknown as ReturnType<TeamsDeps["prisma"]>,
        generateInvite: generateSpy,
        webOrigin: () => "http://localhost:3000",
        inviteTtlDays: () => 7,
        now: () => new Date("2026-12-13T10:00:00Z"),
      }),
    );

    const res = await rotateCode(
      new Request(`http://localhost:3000/api/v1/teams/${FAKE_TEAM_ID}/invite-code`, {
        method: "POST",
        headers: {
          cookie: "ud_session=fake-session-token",
          "x-csrf-token": "valid-csrf",
        },
      }),
      { params: Promise.resolve({ teamId: FAKE_TEAM_ID }) },
    );

    expect(res.status).toBe(500);
    expect(((await res.json()) as { errorCode: string }).errorCode).toBe("INTERNAL_ERROR");
    expect(generateSpy).toHaveBeenCalledTimes(5);
    expect(updateSpy).not.toHaveBeenCalled();
  });
});
