import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiRoute } from "@/lib/api/route";
import { SESSION_COOKIE, deriveCsrfToken, hashToken } from "@/lib/auth/session";

import type { AdminOrganizerUnitDeps } from "./deps";
import { listAdminOrganizerUnitsEndpoint, reviewAdminOrganizerUnitEndpoint } from "./endpoints";
import {
  createListAdminOrganizerUnitsHandler,
  createReviewAdminOrganizerUnitHandler,
} from "./handlers";

const NOW = new Date("2026-12-16T01:00:00.000Z");
const ADMIN_ID = "0193b000-0000-7000-8000-000000000001";
const CONTACT_ID = "0193b000-0000-7000-8000-000000000002";
const MEMBER_ID = "0193b000-0000-7000-8000-000000000003";
const UNIVERSITY_ID = "0193b000-0000-7000-8000-000000000101";
const UNIT_ID = "0193b000-0000-7000-8000-000000000201";
const SESSION_TOKEN = "test-session-token-admin-0123456789abcdef";
const ORIGIN = "http://localhost:3000";
const URL = `${ORIGIN}/api/v1/admin/organizer-units`;
const REVIEW_URL = `${URL}/${UNIT_ID}/review`;
const HEADERS: HeadersInit = { cookie: `${SESSION_COOKIE}=${SESSION_TOKEN}` };
const WRITE_HEADERS: HeadersInit = {
  ...HEADERS,
  "content-type": "application/json",
  "x-csrf-token": deriveCsrfToken(SESSION_TOKEN),
};

function session(role: "ADMIN" | "STAFF" | "STUDENT" = "ADMIN", suspended = false) {
  return {
    id: "0193b000-0000-7000-8000-000000000900",
    userId: ADMIN_ID,
    tokenHash: hashToken(SESSION_TOKEN),
    csrfSecretHash: hashToken(deriveCsrfToken(SESSION_TOKEN)),
    idleTimeoutMinutes: 30,
    lastSeenAt: NOW,
    expiresAt: new Date(NOW.getTime() + 30 * 60_000),
    absoluteExpiresAt: new Date(NOW.getTime() + 12 * 60 * 60_000),
    revokedAt: null,
    revokedReason: null,
    ipAddress: null,
    userAgent: null,
    createdAt: NOW,
    user: {
      id: ADMIN_ID,
      email: "admin@udn.vn",
      schoolEmail: null,
      fullName: "Admin",
      authProvider: "GOOGLE",
      providerSubject: "admin-sub",
      systemRole: role,
      universityId: null,
      studentCode: null,
      verificationStatus: "MANUALLY_VERIFIED",
      verifiedById: null,
      verifiedAt: NOW,
      accountStatus: suspended ? "SUSPENDED" : "ACTIVE",
      anonRestrictedUntil: null,
      isReadyForTeam: false,
      thinkingAxesPublic: false,
      anonymizedAt: null,
      bio: null,
      createdAt: NOW,
      updatedAt: NOW,
    },
  };
}

const ROW = {
  id: UNIT_ID,
  universityId: UNIVERSITY_ID,
  university: { id: UNIVERSITY_ID, code: "DUT", name: "Đại học Bách khoa" },
  name: "CLB Robotics",
  unitType: "CLUB",
  contactName: "Nguyen An",
  contactEmail: "an@example.edu.vn",
  evidenceUrl: "https://example.edu.vn/evidence",
  status: "PENDING",
  reviewNote: null,
  reviewedAt: null,
  createdAt: NOW,
  submittedAt: NOW,
  suspendedAt: null,
  suspendedReason: null,
  parent: null,
  members: [],
  invitations: [],
};
const { parent: _parent, members: _members, invitations: _invitations, ...ROW_FIELDS } = ROW;

function fixture(
  options: {
    user?: ReturnType<typeof session> | null;
    total?: number;
    unitStatus?: string | null;
    contactUserId?: string;
    memberIds?: readonly string[];
  } = {},
) {
  const findMany = vi.fn().mockResolvedValue([ROW]);
  const count = vi.fn().mockResolvedValue(options.total ?? 1);
  const unitFindUnique = vi.fn().mockResolvedValue(
    options.unitStatus === null
      ? null
      : {
          id: UNIT_ID,
          status: options.unitStatus ?? "PENDING",
          contactUserId: options.contactUserId ?? CONTACT_ID,
          parentId: null,
          submittedAt: NOW,
        },
  );
  const unitFindUniqueOrThrow = vi.fn().mockResolvedValue({
    ...ROW,
    status: "APPROVED",
    reviewNote: null,
    reviewedById: ADMIN_ID,
    reviewedAt: NOW,
  });
  const unitUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
  const memberFindMany = vi
    .fn()
    .mockResolvedValue((options.memberIds ?? [MEMBER_ID]).map((userId) => ({ userId })));
  const recordAudit = vi.fn().mockResolvedValue({ id: 91n });
  const notifyReview = vi.fn().mockResolvedValue(undefined);
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ id: UNIT_ID }]),
    organizerUnit: {
      findUnique: unitFindUnique,
      findUniqueOrThrow: unitFindUniqueOrThrow,
      updateMany: unitUpdateMany,
    },
    organizerMember: { findMany: memberFindMany },
  };
  const transaction = (input: Promise<unknown>[] | ((client: typeof tx) => Promise<unknown>)) =>
    typeof input === "function" ? input(tx) : Promise.all(input);
  const db = {
    authSession: {
      findUnique: vi.fn(({ where }: { where: { tokenHash: string } }) =>
        Promise.resolve(
          options.user !== undefined && options.user !== null
            ? options.user.tokenHash === where.tokenHash
              ? options.user
              : null
            : options.user === null
              ? null
              : session(),
        ),
      ),
    },
    organizerUnit: { findMany, count },
    $transaction: transaction,
  } as unknown as PrismaClient;
  const deps: AdminOrganizerUnitDeps = {
    prisma: () => db,
    now: () => NOW,
    recordAudit,
    notifyReview,
  };
  return {
    deps,
    findMany,
    count,
    unitFindUnique,
    unitFindUniqueOrThrow,
    unitUpdateMany,
    memberFindMany,
    recordAudit,
    notifyReview,
  };
}

async function error(response: Response) {
  return (await response.json()) as ErrorBody;
}

describe("GET /api/v1/admin/organizer-units (API-118)", () => {
  const route = (deps: AdminOrganizerUnitDeps) =>
    apiRoute(listAdminOrganizerUnitsEndpoint, createListAdminOrganizerUnitsHandler(deps));

  it("đăng ký OpenAPI, lọc theo trường/trạng thái và phân trang ổn định", async () => {
    const { deps, findMany, count } = fixture({ total: 21 });
    const document = buildOpenApiDocument(apiEndpoints);
    const operation = document.paths?.["/api/v1/admin/organizer-units"]?.get;
    expect(operation?.operationId).toBe("API-118");
    expect((operation?.parameters as { name: string }[]).map(({ name }) => name)).toEqual(
      expect.arrayContaining(["status", "universityId", "page", "size"]),
    );

    const response = await route(deps)(
      new Request(`${URL}?status=PENDING&universityId=${UNIVERSITY_ID}&page=2&size=10`, {
        headers: HEADERS,
      }),
    );
    expect(response.status).toBe(200);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: "PENDING", universityId: UNIVERSITY_ID },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: 10,
        take: 10,
      }),
    );
    expect(count).toHaveBeenCalledWith({
      where: { status: "PENDING", universityId: UNIVERSITY_ID },
    });
    expect(await response.json()).toEqual({
      data: [
        {
          ...ROW_FIELDS,
          hasLead: false,
          leadInvitation: null,
          parentUnit: null,
          createdAt: NOW.toISOString(),
          submittedAt: NOW.toISOString(),
        },
      ],
      meta: { page: 2, size: 10, total: 21, totalPages: 3 },
    });
  });

  it("yêu cầu Admin đang hoạt động", async () => {
    for (const [user, status, code] of [
      [null, 401, "UNAUTHENTICATED"],
      [session("STAFF"), 403, "FORBIDDEN"],
      [session("ADMIN", true), 403, "ACCOUNT_SUSPENDED"],
    ] as const) {
      const { deps, findMany } = fixture({ user });
      const response = await route(deps)(new Request(URL, { headers: HEADERS }));
      expect(response.status).toBe(status);
      expect((await error(response)).errorCode).toBe(code);
      expect(findMany).not.toHaveBeenCalled();
    }
  });

  it("từ chối filter sai và không lọc khi vắng mặt", async () => {
    const { deps, findMany } = fixture();
    const handler = route(deps);
    for (const search of ["status=UNKNOWN", "universityId=abc", "page=0", "size=101"]) {
      const response = await handler(new Request(`${URL}?${search}`, { headers: HEADERS }));
      expect(response.status).toBe(400);
      expect((await error(response)).hint).toBeTruthy();
    }
    const response = await handler(new Request(URL, { headers: HEADERS }));
    expect(response.status).toBe(200);
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {},
        skip: 0,
        take: 20,
      }),
    );
  });

  it.each([
    ["đại diện", { contactUserId: ADMIN_ID }],
    ["thành viên", { memberIds: [ADMIN_ID] }],
  ] as const)("API-119 chặn %s tự duyệt đơn vị của mình", async (_label, options) => {
    const f = fixture(options);
    const review = apiRoute(
      reviewAdminOrganizerUnitEndpoint,
      createReviewAdminOrganizerUnitHandler(f.deps),
    );
    const response = await review(
      new Request(REVIEW_URL, {
        method: "PATCH",
        headers: WRITE_HEADERS,
        body: JSON.stringify({ decision: "APPROVE", reason: "Đủ điều kiện" }),
      }),
      { params: Promise.resolve({ unitId: UNIT_ID }) },
    );
    expect(response.status).toBe(403);
    expect((await error(response)).errorCode).toBe("FORBIDDEN");
    expect(f.unitUpdateMany).not.toHaveBeenCalled();
    expect(f.recordAudit).not.toHaveBeenCalled();
    expect(f.notifyReview).not.toHaveBeenCalled();
  });

  it.each([
    ["APPROVE", "Đủ điều kiện", "APPROVED"],
    ["REJECT", "Thiếu giấy tờ", "REJECTED"],
    ["NEEDS_INFO", "Bổ sung quyết định thành lập", "NEEDS_INFO"],
  ] as const)(
    "API-119 ghi quyết định %s, audit và Outbox trong transaction",
    async (decision, reason, status) => {
      const { deps, unitUpdateMany, recordAudit, notifyReview, memberFindMany } = fixture();
      const handler = apiRoute(
        reviewAdminOrganizerUnitEndpoint,
        createReviewAdminOrganizerUnitHandler(deps),
      );
      const response = await handler(
        new Request(REVIEW_URL, {
          method: "PATCH",
          headers: WRITE_HEADERS,
          body: JSON.stringify({ decision, ...(reason === undefined ? {} : { reason }) }),
        }),
        { params: Promise.resolve({ unitId: UNIT_ID }) },
      );

      expect(response.status).toBe(200);
      expect(unitUpdateMany).toHaveBeenCalledWith({
        where: { id: UNIT_ID, status: "PENDING" },
        data: {
          status,
          reviewNote: reason ?? null,
          reviewedById: ADMIN_ID,
          reviewedAt: NOW,
        },
      });
      expect(memberFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { organizerUnitId: UNIT_ID, revokedAt: null },
        }),
      );
      expect(recordAudit).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          beforeStatus: "PENDING",
          afterStatus: status,
          reason: reason ?? null,
        }),
      );
      expect(notifyReview).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          unitId: UNIT_ID,
          auditId: 91n,
          decision,
          recipientIds: [CONTACT_ID, MEMBER_ID],
        }),
      );
    },
  );

  it("bắt buộc reason cho mọi quyết định và từ chối unit thiếu/sai trạng thái", async () => {
    const { deps, unitUpdateMany, recordAudit, notifyReview } = fixture();
    const handler = apiRoute(
      reviewAdminOrganizerUnitEndpoint,
      createReviewAdminOrganizerUnitHandler(deps),
    );
    for (const decision of ["APPROVE", "REJECT", "NEEDS_INFO"]) {
      const invalid = await handler(
        new Request(REVIEW_URL, {
          method: "PATCH",
          headers: WRITE_HEADERS,
          body: JSON.stringify({ decision }),
        }),
        { params: Promise.resolve({ unitId: UNIT_ID }) },
      );
      expect(invalid.status).toBe(400);
    }

    const missing = fixture({ unitStatus: null });
    const missingResponse = await apiRoute(
      reviewAdminOrganizerUnitEndpoint,
      createReviewAdminOrganizerUnitHandler(missing.deps),
    )(
      new Request(REVIEW_URL, {
        method: "PATCH",
        headers: WRITE_HEADERS,
        body: JSON.stringify({ decision: "APPROVE", reason: "Đủ điều kiện" }),
      }),
      { params: Promise.resolve({ unitId: UNIT_ID }) },
    );
    expect(missingResponse.status).toBe(404);

    const reviewed = fixture({ unitStatus: "NEEDS_INFO" });
    const reviewedResponse = await apiRoute(
      reviewAdminOrganizerUnitEndpoint,
      createReviewAdminOrganizerUnitHandler(reviewed.deps),
    )(
      new Request(REVIEW_URL, {
        method: "PATCH",
        headers: WRITE_HEADERS,
        body: JSON.stringify({ decision: "APPROVE", reason: "Đủ điều kiện" }),
      }),
      { params: Promise.resolve({ unitId: UNIT_ID }) },
    );
    expect(reviewedResponse.status).toBe(409);
    expect(unitUpdateMany).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
    expect(notifyReview).not.toHaveBeenCalled();
  });
});
