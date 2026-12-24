import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, deriveCsrfToken, hashToken } from "@/lib/auth/session";

import {
  notifyStudentVerification,
  type StudentVerificationNotice,
} from "@/lib/notifications/student-verification";

import {
  defaultOrganizerStudentVerificationDeps,
  recordStudentVerificationAudit,
  type OrganizerStudentVerificationDeps,
  type StudentVerificationAuditEntry,
} from "./deps";
import {
  listOrganizerUnverifiedStudentsEndpoint,
  verifyOrganizerStudentEndpoint,
} from "./endpoints";
import {
  createListOrganizerUnverifiedStudentsHandler,
  createVerifyOrganizerStudentHandler,
} from "./handlers";

const NOW = new Date("2026-12-16T08:00:00.000Z");
const JOINED_AT_1 = new Date("2026-12-15T09:00:00.000Z");
const JOINED_AT_2 = new Date("2026-12-15T10:00:00.000Z");
const ORIGIN = "http://localhost:3000";

const LEAD_A_ID = "0193d000-0000-7000-8000-000000000001";
const COLLAB_A_ID = "0193d000-0000-7000-8000-000000000002";
const LEAD_B_ID = "0193d000-0000-7000-8000-000000000003";
const ADMIN_ID = "0193d000-0000-7000-8000-000000000004";
const JUDGE_A_ID = "0193d000-0000-7000-8000-000000000005";
const MENTOR_A_ID = "0193d000-0000-7000-8000-000000000006";
const JUDGE_B_ID = "0193d000-0000-7000-8000-000000000007";
const STUDENT_1_ID = "0193d000-0000-7000-8000-000000000011";
const STUDENT_2_ID = "0193d000-0000-7000-8000-000000000012";
const STUDENT_VERIFIED_ID = "0193d000-0000-7000-8000-000000000013";
const STUDENT_INCOMPLETE_ID = "0193d000-0000-7000-8000-000000000014";
const STUDENT_LEFT_ID = "0193d000-0000-7000-8000-000000000015";
const STUDENT_WITHDRAWN_ID = "0193d000-0000-7000-8000-000000000016";
const STUDENT_OTHER_COMP_ID = "0193d000-0000-7000-8000-000000000017";
const STUDENT_ANONYMIZED_ID = "0193d000-0000-7000-8000-000000000018";

const DUT_ID = "0193d000-0000-7000-8000-000000000101";
const VKU_ID = "0193d000-0000-7000-8000-000000000102";

const UNIT_A_ID = "0193d000-0000-7000-8000-000000000201";
const UNIT_B_ID = "0193d000-0000-7000-8000-000000000202";

const COMP_A_ID = "0193d000-0000-7000-8000-000000000301";
const COMP_B_ID = "0193d000-0000-7000-8000-000000000302";
const UNKNOWN_COMP_ID = "0193d000-0000-7000-8000-000000000399";

const TEAM_A1_ID = "0193d000-0000-7000-8000-000000000401";
const TEAM_A_WITHDRAWN_ID = "0193d000-0000-7000-8000-000000000402";
const TEAM_B1_ID = "0193d000-0000-7000-8000-000000000403";

const SESSION_TOKEN = "test-session-token-btc-0123456789abcdef";
const CSRF_TOKEN = deriveCsrfToken(SESSION_TOKEN);

interface FakeSessionOptions {
  readonly userId?: string;
  readonly systemRole?: "ADMIN" | "STAFF" | "STUDENT";
  readonly accountStatus?: "ACTIVE" | "ANON_RESTRICTED" | "SUSPENDED";
  readonly anonymizedAt?: Date | null;
}

function makeFakeSession(options: FakeSessionOptions = {}) {
  const userId = options.userId ?? LEAD_A_ID;
  return {
    id: "0193d000-0000-7000-8000-000000000900",
    userId,
    tokenHash: hashToken(SESSION_TOKEN),
    csrfSecretHash: hashToken(CSRF_TOKEN),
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
      id: userId,
      email: "btc@dut.udn.vn",
      schoolEmail: "btc@dut.udn.vn",
      fullName: "Cán bộ BTC ĐHĐN",
      authProvider: "GOOGLE",
      providerSubject: `sub-${userId}`,
      systemRole: options.systemRole ?? "STAFF",
      universityId: DUT_ID,
      studentCode: null,
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedById: null,
      verifiedAt: NOW,
      accountStatus: options.accountStatus ?? "ACTIVE",
      anonRestrictedUntil: null,
      isReadyForTeam: false,
      thinkingAxesPublic: false,
      anonymizedAt: options.anonymizedAt ?? null,
      bio: null,
      createdAt: NOW,
      updatedAt: NOW,
    },
  };
}

interface FakeUserRecord {
  id: string;
  fullName: string;
  email: string;
  systemRole: "STUDENT" | "STAFF" | "ADMIN";
  accountStatus: "ACTIVE" | "ANON_RESTRICTED" | "SUSPENDED";
  studentCode: string | null;
  verificationStatus: "UNVERIFIED" | "DOMAIN_VERIFIED" | "MANUALLY_VERIFIED";
  universityId: string | null;
  university: { id: string; code: string; name: string; isActive: boolean } | null;
  verifiedById: string | null;
  verifiedAt: Date | null;
  anonymizedAt: Date | null;
}

interface FakeMembershipRecord {
  id: string;
  competitionId: string;
  teamId: string;
  userId: string;
  role: "LEADER" | "MEMBER";
  joinedAt: Date;
  leftAt: Date | null;
  team: {
    id: string;
    name: string;
    status: "RECRUITING" | "ELIGIBLE" | "WITHDRAWN";
  };
}

interface FakeCompetitionRecord {
  id: string;
  title: string;
  status: "DRAFT" | "PUBLISHED" | "JUDGING" | "RESULTS_STAGED" | "RESULTS_PUBLISHED" | "ARCHIVED";
  organizerUnitId: string;
  organizerUnit: {
    status: "PENDING" | "NEEDS_INFO" | "APPROVED" | "REJECTED";
  };
}

interface FakeOrganizerMemberRecord {
  organizerUnitId: string;
  userId: string;
  role: "LEAD" | "COLLABORATOR";
  revokedAt: Date | null;
}

interface FakeInvitationRecord {
  competitionId: string;
  acceptedById: string;
  status: "ACCEPTED" | "PENDING" | "REVOKED" | "EXPIRED";
  kind: "JUDGE" | "MENTOR" | "ORGANIZER_MEMBER";
}

function makeDefaultData() {
  const dut = {
    id: DUT_ID,
    code: "DUT",
    name: "Trường Đại học Bách khoa - Đại học Đà Nẵng",
    isActive: true,
  };
  const vku = {
    id: VKU_ID,
    code: "VKU",
    name: "Trường Đại học CNTT và Truyền thông Việt - Hàn",
    isActive: true,
  };

  const competitions: FakeCompetitionRecord[] = [
    {
      id: COMP_A_ID,
      title: "Cuộc thi A",
      status: "PUBLISHED",
      organizerUnitId: UNIT_A_ID,
      organizerUnit: { status: "APPROVED" },
    },
    {
      id: COMP_B_ID,
      title: "Cuộc thi B",
      status: "PUBLISHED",
      organizerUnitId: UNIT_B_ID,
      organizerUnit: { status: "APPROVED" },
    },
  ];

  const organizerMembers: FakeOrganizerMemberRecord[] = [
    { organizerUnitId: UNIT_A_ID, userId: LEAD_A_ID, role: "LEAD", revokedAt: null },
    { organizerUnitId: UNIT_A_ID, userId: COLLAB_A_ID, role: "COLLABORATOR", revokedAt: null },
    { organizerUnitId: UNIT_B_ID, userId: LEAD_B_ID, role: "LEAD", revokedAt: null },
  ];

  const invitations: FakeInvitationRecord[] = [
    { competitionId: COMP_A_ID, acceptedById: JUDGE_A_ID, status: "ACCEPTED", kind: "JUDGE" },
    { competitionId: COMP_A_ID, acceptedById: MENTOR_A_ID, status: "ACCEPTED", kind: "MENTOR" },
    { competitionId: COMP_B_ID, acceptedById: JUDGE_B_ID, status: "ACCEPTED", kind: "JUDGE" },
  ];

  const users: FakeUserRecord[] = [
    {
      id: STUDENT_1_ID,
      fullName: "Nguyễn Văn Minh",
      email: "minh.nguyen@gmail.com",
      systemRole: "STUDENT",
      accountStatus: "ACTIVE",
      studentCode: "102240001",
      verificationStatus: "UNVERIFIED",
      universityId: DUT_ID,
      university: { ...dut },
      verifiedById: null,
      verifiedAt: null,
      anonymizedAt: null,
    },
    {
      id: STUDENT_2_ID,
      fullName: "Trần Thị Lan",
      email: "lan.tran@gmail.com",
      systemRole: "STUDENT",
      accountStatus: "ACTIVE",
      studentCode: "24IT099",
      verificationStatus: "UNVERIFIED",
      universityId: VKU_ID,
      university: { ...vku },
      verifiedById: null,
      verifiedAt: null,
      anonymizedAt: null,
    },
    {
      id: STUDENT_VERIFIED_ID,
      fullName: "Lê Hoàng Nam",
      email: "nam.le@sv.dut.udn.vn",
      systemRole: "STUDENT",
      accountStatus: "ACTIVE",
      studentCode: "102240002",
      verificationStatus: "DOMAIN_VERIFIED",
      universityId: DUT_ID,
      university: { ...dut },
      verifiedById: null,
      verifiedAt: NOW,
      anonymizedAt: null,
    },
    {
      id: STUDENT_INCOMPLETE_ID,
      fullName: "Phạm Quốc Bảo",
      email: "bao.pham@gmail.com",
      systemRole: "STUDENT",
      accountStatus: "ACTIVE",
      studentCode: null,
      verificationStatus: "UNVERIFIED",
      universityId: null,
      university: null,
      verifiedById: null,
      verifiedAt: null,
      anonymizedAt: null,
    },
    {
      id: STUDENT_LEFT_ID,
      fullName: "Võ Minh Quân",
      email: "quan.vo@gmail.com",
      systemRole: "STUDENT",
      accountStatus: "ACTIVE",
      studentCode: "102240005",
      verificationStatus: "UNVERIFIED",
      universityId: DUT_ID,
      university: { ...dut },
      verifiedById: null,
      verifiedAt: null,
      anonymizedAt: null,
    },
    {
      id: STUDENT_WITHDRAWN_ID,
      fullName: "Đặng Thu Hà",
      email: "ha.dang@gmail.com",
      systemRole: "STUDENT",
      accountStatus: "ACTIVE",
      studentCode: "102240006",
      verificationStatus: "UNVERIFIED",
      universityId: DUT_ID,
      university: { ...dut },
      verifiedById: null,
      verifiedAt: null,
      anonymizedAt: null,
    },
    {
      id: STUDENT_OTHER_COMP_ID,
      fullName: "Huỳnh Gia Huy",
      email: "huy.huynh@gmail.com",
      systemRole: "STUDENT",
      accountStatus: "ACTIVE",
      studentCode: "24IT200",
      verificationStatus: "UNVERIFIED",
      universityId: VKU_ID,
      university: { ...vku },
      verifiedById: null,
      verifiedAt: null,
      anonymizedAt: null,
    },
    {
      id: STUDENT_ANONYMIZED_ID,
      fullName: "Người dùng ẩn danh",
      email: "deleted@anon.invalid",
      systemRole: "STUDENT",
      accountStatus: "ACTIVE",
      studentCode: null,
      verificationStatus: "UNVERIFIED",
      universityId: null,
      university: null,
      verifiedById: null,
      verifiedAt: null,
      anonymizedAt: NOW,
    },
  ];

  const memberships: FakeMembershipRecord[] = [
    {
      id: "0193d000-0000-7000-8000-000000000501",
      competitionId: COMP_A_ID,
      teamId: TEAM_A1_ID,
      userId: STUDENT_1_ID,
      role: "MEMBER",
      joinedAt: JOINED_AT_1,
      leftAt: null,
      team: { id: TEAM_A1_ID, name: "Đà Nẵng Xanh", status: "ELIGIBLE" },
    },
    {
      id: "0193d000-0000-7000-8000-000000000502",
      competitionId: COMP_A_ID,
      teamId: TEAM_A1_ID,
      userId: STUDENT_2_ID,
      role: "MEMBER",
      joinedAt: JOINED_AT_2,
      leftAt: null,
      team: { id: TEAM_A1_ID, name: "Đà Nẵng Xanh", status: "ELIGIBLE" },
    },
    {
      id: "0193d000-0000-7000-8000-000000000503",
      competitionId: COMP_A_ID,
      teamId: TEAM_A1_ID,
      userId: STUDENT_VERIFIED_ID,
      role: "LEADER",
      joinedAt: JOINED_AT_1,
      leftAt: null,
      team: { id: TEAM_A1_ID, name: "Đà Nẵng Xanh", status: "ELIGIBLE" },
    },
    {
      id: "0193d000-0000-7000-8000-000000000504",
      competitionId: COMP_A_ID,
      teamId: TEAM_A1_ID,
      userId: STUDENT_INCOMPLETE_ID,
      role: "MEMBER",
      joinedAt: new Date("2026-12-15T11:00:00.000Z"),
      leftAt: null,
      team: { id: TEAM_A1_ID, name: "Đà Nẵng Xanh", status: "RECRUITING" },
    },
    {
      id: "0193d000-0000-7000-8000-000000000505",
      competitionId: COMP_A_ID,
      teamId: TEAM_A1_ID,
      userId: STUDENT_LEFT_ID,
      role: "MEMBER",
      joinedAt: JOINED_AT_1,
      leftAt: NOW,
      team: { id: TEAM_A1_ID, name: "Đà Nẵng Xanh", status: "ELIGIBLE" },
    },
    {
      id: "0193d000-0000-7000-8000-000000000506",
      competitionId: COMP_A_ID,
      teamId: TEAM_A_WITHDRAWN_ID,
      userId: STUDENT_WITHDRAWN_ID,
      role: "MEMBER",
      joinedAt: JOINED_AT_1,
      leftAt: null,
      team: { id: TEAM_A_WITHDRAWN_ID, name: "Đội Đã Rút", status: "WITHDRAWN" },
    },
    {
      id: "0193d000-0000-7000-8000-000000000507",
      competitionId: COMP_B_ID,
      teamId: TEAM_B1_ID,
      userId: STUDENT_OTHER_COMP_ID,
      role: "MEMBER",
      joinedAt: JOINED_AT_1,
      leftAt: null,
      team: { id: TEAM_B1_ID, name: "Đội Cuộc Thi B", status: "RECRUITING" },
    },
    {
      id: "0193d000-0000-7000-8000-000000000508",
      competitionId: COMP_A_ID,
      teamId: TEAM_A1_ID,
      userId: STUDENT_ANONYMIZED_ID,
      role: "MEMBER",
      joinedAt: JOINED_AT_1,
      leftAt: null,
      team: { id: TEAM_A1_ID, name: "Đà Nẵng Xanh", status: "ELIGIBLE" },
    },
  ];

  return { competitions, organizerMembers, invitations, users, memberships };
}

function makeFakeDeps(options?: {
  session?: ReturnType<typeof makeFakeSession> | null;
  unitAStatus?: "PENDING" | "NEEDS_INFO" | "APPROVED" | "REJECTED";
  compAStatus?: FakeCompetitionRecord["status"];
  extraOrganizerMembers?: FakeOrganizerMemberRecord[];
  revokeMemberInsideTx?: boolean;
  simulateConcurrentUpdateRace?: boolean;
}) {
  const audits: StudentVerificationAuditEntry[] = [];
  const notices: StudentVerificationNotice[] = [];
  const rawQueries: string[] = [];
  let updateManyCalls = 0;
  const data = makeDefaultData();
  if (options?.unitAStatus !== undefined) {
    data.competitions[0]!.organizerUnit.status = options.unitAStatus;
  }
  if (options?.compAStatus !== undefined) {
    data.competitions[0]!.status = options.compAStatus;
  }
  if (options?.extraOrganizerMembers !== undefined) {
    data.organizerMembers.push(...options.extraOrganizerMembers);
  }
  const activeSession = options?.session === undefined ? makeFakeSession() : options.session;

  function filterMemberships(where: {
    competitionId?: string;
    userId?: string;
    leftAt?: null;
    team?: { status?: { not?: string } };
    user?: {
      systemRole?: string;
      verificationStatus?: string;
      anonymizedAt?: null;
    };
  }) {
    return data.memberships
      .map((m) => ({
        ...m,
        user: data.users.find((u) => u.id === m.userId)!,
      }))
      .filter((row) => {
        if (where.competitionId !== undefined && row.competitionId !== where.competitionId) {
          return false;
        }
        if (where.userId !== undefined && row.userId !== where.userId) {
          return false;
        }
        if (where.leftAt === null && row.leftAt !== null) {
          return false;
        }
        if (where.team?.status?.not !== undefined && row.team.status === where.team.status.not) {
          return false;
        }
        if (where.user?.systemRole !== undefined && row.user.systemRole !== where.user.systemRole) {
          return false;
        }
        if (
          where.user?.verificationStatus !== undefined &&
          row.user.verificationStatus !== where.user.verificationStatus
        ) {
          return false;
        }
        if (where.user?.anonymizedAt === null && row.user.anonymizedAt !== null) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime() || a.id.localeCompare(b.id));
  }

  // Trong dữ liệu giả, Cộng tác viên của đơn vị đều đã được giao mọi cuộc thi của đơn vị đó.
  const assignedCollaborators = (competitionId: string) => {
    const unitId = data.competitions.find((c) => c.id === competitionId)?.organizerUnitId;
    return data.organizerMembers.filter(
      (m) => m.organizerUnitId === unitId && m.role === "COLLABORATOR",
    );
  };
  const makeDelegates = (insideTx: boolean) => ({
    $executeRaw: (strings: TemplateStringsArray, ...values: unknown[]) => {
      rawQueries.push(`${strings.join("?")} :: ${JSON.stringify(values)}`);
      return Promise.resolve(1);
    },
    // Hai truy vấn khóa vai trò của `lockCompetitionOrganizerRoles`: đơn vị rồi cuộc thi.
    $queryRaw: (strings: TemplateStringsArray, scopeId: string, userId: string) => {
      const sql = strings.join("?");
      rawQueries.push(`${sql} :: ${JSON.stringify([scopeId, userId])}`);
      if (options?.revokeMemberInsideTx) return Promise.resolve([]);
      const rows = sql.includes("FROM organizer_members")
        ? data.organizerMembers.filter((m) => m.organizerUnitId === scopeId)
        : assignedCollaborators(scopeId);
      return Promise.resolve(
        rows
          .filter((m) => m.userId === userId && m.revokedAt === null)
          .map(({ role }) => ({ role })),
      );
    },
    competition: {
      findUnique: ({ where }: { where: { id: string } }) =>
        Promise.resolve(data.competitions.find((c) => c.id === where.id) ?? null),
    },
    competitionOrganizer: {
      findFirst: () => Promise.resolve(null),
      findMany: ({ where }: { where: { userId: string } }) =>
        Promise.resolve(
          data.competitions.flatMap(({ id }) =>
            assignedCollaborators(id)
              .filter((m) => m.userId === where.userId && m.revokedAt === null)
              .map(({ role }) => ({ competitionId: id, role })),
          ),
        ),
    },
    organizerMember: {
      findMany: ({ where }: { where: { userId: string; revokedAt: null } }) =>
        Promise.resolve(
          data.organizerMembers
            .filter((m) => m.userId === where.userId && m.revokedAt === null)
            .map(({ organizerUnitId, role }) => ({ organizerUnitId, role })),
        ),
      findFirst: ({
        where,
      }: {
        where: { organizerUnitId?: string; userId: string; revokedAt: null };
      }) => {
        if (insideTx && options?.revokeMemberInsideTx) {
          return Promise.resolve(null);
        }
        const found = data.organizerMembers.find(
          (m) =>
            m.userId === where.userId &&
            m.revokedAt === null &&
            (where.organizerUnitId === undefined || m.organizerUnitId === where.organizerUnitId),
        );
        return Promise.resolve(found ? { role: found.role, userId: found.userId } : null);
      },
    },
    invitation: {
      findMany: ({
        where,
      }: {
        where: {
          kind: string;
          status: string;
          acceptedById: string;
          competitionId: { not: null };
        };
      }) =>
        Promise.resolve(
          data.invitations
            .filter(
              (inv) =>
                inv.kind === where.kind &&
                inv.status === where.status &&
                inv.acceptedById === where.acceptedById &&
                inv.competitionId !== where.competitionId.not,
            )
            .map((inv) => ({ competitionId: inv.competitionId })),
        ),
      findFirst: ({
        where,
      }: {
        where: {
          competitionId: string;
          acceptedById: string;
          status: "ACCEPTED";
          kind: { in: readonly string[] };
        };
      }) => {
        const found = data.invitations.find(
          (inv) =>
            inv.competitionId === where.competitionId &&
            inv.acceptedById === where.acceptedById &&
            inv.status === where.status &&
            where.kind.in.includes(inv.kind),
        );
        return Promise.resolve(found ? { kind: found.kind } : null);
      },
    },
    teamMember: {
      findMany: ({
        where,
        skip = 0,
        take = 20,
      }: {
        where: Parameters<typeof filterMemberships>[0];
        skip?: number;
        take?: number;
      }) => Promise.resolve(filterMemberships(where).slice(skip, skip + take)),
      count: ({ where }: { where: Parameters<typeof filterMemberships>[0] }) =>
        Promise.resolve(filterMemberships(where).length),
      findFirst: ({ where }: { where: Parameters<typeof filterMemberships>[0] }) =>
        Promise.resolve(filterMemberships(where)[0] ?? null),
    },
    user: {
      updateMany: ({
        where,
        data: patch,
      }: {
        where: {
          id: string;
          systemRole?: string;
          verificationStatus: string;
          accountStatus?: { not?: string };
          universityId?: string | null;
          studentCode?: string | null;
          anonymizedAt: null;
        };
        data: {
          verificationStatus: "MANUALLY_VERIFIED" | "UNVERIFIED";
          verifiedById: string | null;
          verifiedAt: Date | null;
        };
      }) => {
        updateManyCalls += 1;
        if (options?.simulateConcurrentUpdateRace) {
          return Promise.resolve({ count: 0 });
        }
        const target = data.users.find(
          (u) =>
            u.id === where.id &&
            (where.systemRole === undefined || u.systemRole === where.systemRole) &&
            u.verificationStatus === where.verificationStatus &&
            (where.accountStatus?.not === undefined ||
              u.accountStatus !== where.accountStatus.not) &&
            (where.universityId === undefined || u.universityId === where.universityId) &&
            (where.studentCode === undefined || u.studentCode === where.studentCode) &&
            u.anonymizedAt === null,
        );
        if (!target) {
          return Promise.resolve({ count: 0 });
        }
        target.verificationStatus = patch.verificationStatus;
        target.verifiedById = patch.verifiedById;
        target.verifiedAt = patch.verifiedAt;
        return Promise.resolve({ count: 1 });
      },
    },
  });

  const rootDelegates = makeDelegates(false);
  const txDelegates = makeDelegates(true);

  const prisma = {
    authSession: {
      findUnique: ({ where }: { where: { tokenHash: string } }) =>
        Promise.resolve(
          activeSession !== null && activeSession.tokenHash === where.tokenHash
            ? activeSession
            : null,
        ),
      updateMany: () => Promise.resolve({ count: 1 }),
    },
    ...rootDelegates,
    $transaction: (arg: unknown) => {
      if (Array.isArray(arg)) return Promise.all(arg);
      const fn = arg as (tx: unknown) => Promise<unknown>;
      return fn(txDelegates);
    },
  } as unknown as PrismaClient;

  const deps: OrganizerStudentVerificationDeps = {
    prisma: () => prisma,
    now: () => NOW,
    recordAudit: (_tx, entry) => {
      audits.push(entry);
      return Promise.resolve({ id: BigInt(audits.length) });
    },
    notifyStudent: (_tx, notice) => {
      notices.push(notice);
      return Promise.resolve();
    },
  };

  return {
    deps,
    audits,
    notices,
    rawQueries,
    getUpdateManyCalls: () => updateManyCalls,
    users: data.users,
  };
}

function makeAuthedRequest(
  path: string,
  init: { method?: string; body?: unknown; includeCsrf?: boolean; includeCookie?: boolean } = {},
) {
  const method = init.method ?? "GET";
  const headers = new Headers();
  if (init.includeCookie !== false) {
    headers.set("cookie", `${SESSION_COOKIE}=${SESSION_TOKEN}`);
  }
  if (method !== "GET" && init.includeCsrf !== false) {
    headers.set(CSRF_HEADER, CSRF_TOKEN);
  }
  if (init.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

describe("OpenAPI registration & default deps cho API-105 và API-106", () => {
  it("đăng ký đầy đủ 2 endpoint xác minh sinh viên BTC vào tài liệu OpenAPI 3.1 và nối recordAudit thật", () => {
    const doc = buildOpenApiDocument(apiEndpoints);
    const listOp =
      doc.paths?.["/api/v1/organizer/competitions/{competitionId}/unverified-students"]?.get;
    const verifyOp =
      doc.paths?.["/api/v1/organizer/competitions/{competitionId}/students/{userId}/verification"]
        ?.patch;

    expect(listOp?.operationId).toBe("API-105");
    expect(verifyOp?.operationId).toBe("API-106");
    expect(defaultOrganizerStudentVerificationDeps.recordAudit).toBe(
      recordStudentVerificationAudit,
    );
    expect(defaultOrganizerStudentVerificationDeps.notifyStudent).toBe(notifyStudentVerification);
  });
});

describe("API-105 GET /api/v1/organizer/competitions/{competitionId}/unverified-students", () => {
  it("chỉ trả sinh viên UNVERIFIED thuộc đội đang hoạt động của đúng cuộc thi kèm trường và MSSV đã khai báo", async () => {
    const { deps } = makeFakeDeps();
    const handler = apiRoute(
      listOrganizerUnverifiedStudentsEndpoint,
      createListOrganizerUnverifiedStudentsHandler(deps),
    );

    const response = await handler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/unverified-students?page=1&size=10`,
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID }) },
    );

    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      data: Array<{
        userId: string;
        studentCode: string | null;
        verificationStatus: string;
        university: { id: string; code: string; name: string } | null;
        team: { id: string; status: string; memberRole: string };
      }>;
      meta: { page: number; size: number; total: number; totalPages: number };
    };

    expect(json.meta).toEqual({ page: 1, size: 10, total: 3, totalPages: 1 });
    expect(json.data.map((item) => item.userId)).toEqual([
      STUDENT_1_ID,
      STUDENT_2_ID,
      STUDENT_INCOMPLETE_ID,
    ]);
    expect(json.data[0]).toMatchObject({
      userId: STUDENT_1_ID,
      studentCode: "102240001",
      verificationStatus: "UNVERIFIED",
      university: { id: DUT_ID, code: "DUT" },
      team: { id: TEAM_A1_ID, status: "ELIGIBLE", memberRole: "MEMBER" },
    });
    // Không rò rỉ cờ nội bộ isActive ra phản hồi công khai của API-105.
    expect(Object.keys(json.data[0]!.university!).sort()).toEqual(["code", "id", "name"]);
    expect(json.data[2]).toMatchObject({
      userId: STUDENT_INCOMPLETE_ID,
      studentCode: null,
      university: null,
    });
  });

  it("hỗ trợ phân trang page/size chuẩn và cho phép cả COLLABORATOR của đơn vị sở hữu tra cứu", async () => {
    const { deps } = makeFakeDeps({
      session: makeFakeSession({ userId: COLLAB_A_ID, systemRole: "STAFF" }),
    });
    const handler = apiRoute(
      listOrganizerUnverifiedStudentsEndpoint,
      createListOrganizerUnverifiedStudentsHandler(deps),
    );

    const response = await handler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/unverified-students?page=2&size=1`,
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID }) },
    );

    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      data: Array<{ userId: string }>;
      meta: { page: number; size: number; total: number; totalPages: number };
    };
    expect(json.meta).toEqual({ page: 2, size: 1, total: 3, totalPages: 3 });
    expect(json.data.map((item) => item.userId)).toEqual([STUDENT_2_ID]);
  });

  it("trả 403 FORBIDDEN cho JUDGE/MENTOR của cuộc thi nhưng trả 404 NOT_FOUND cho JUDGE của cuộc thi khác", async () => {
    for (const scopedNonBtcId of [JUDGE_A_ID, MENTOR_A_ID]) {
      const { deps } = makeFakeDeps({
        session: makeFakeSession({ userId: scopedNonBtcId, systemRole: "STAFF" }),
      });
      const handler = apiRoute(
        listOrganizerUnverifiedStudentsEndpoint,
        createListOrganizerUnverifiedStudentsHandler(deps),
      );
      const res = await handler(
        makeAuthedRequest(`/api/v1/organizer/competitions/${COMP_A_ID}/unverified-students`),
        { params: Promise.resolve({ competitionId: COMP_A_ID }) },
      );
      expect(res.status).toBe(403);
      expect(((await res.json()) as ErrorBody).errorCode).toBe("FORBIDDEN");
    }

    const otherJudgeDeps = makeFakeDeps({
      session: makeFakeSession({ userId: JUDGE_B_ID, systemRole: "STAFF" }),
    });
    const otherJudgeHandler = apiRoute(
      listOrganizerUnverifiedStudentsEndpoint,
      createListOrganizerUnverifiedStudentsHandler(otherJudgeDeps.deps),
    );
    const otherRes = await otherJudgeHandler(
      makeAuthedRequest(`/api/v1/organizer/competitions/${COMP_A_ID}/unverified-students`),
      { params: Promise.resolve({ competitionId: COMP_A_ID }) },
    );
    expect(otherRes.status).toBe(404);
  });

  it("trả 404 NOT_FOUND khi BTC đơn vị B truy cập cuộc thi của đơn vị A (chống IDOR theo QT2)", async () => {
    const { deps } = makeFakeDeps({
      session: makeFakeSession({ userId: LEAD_B_ID, systemRole: "STAFF" }),
    });
    const handler = apiRoute(
      listOrganizerUnverifiedStudentsEndpoint,
      createListOrganizerUnverifiedStudentsHandler(deps),
    );

    const response = await handler(
      makeAuthedRequest(`/api/v1/organizer/competitions/${COMP_A_ID}/unverified-students`),
      { params: Promise.resolve({ competitionId: COMP_A_ID }) },
    );

    expect(response.status).toBe(404);
    const err = (await response.json()) as ErrorBody;
    expect(err.errorCode).toBe("NOT_FOUND");
  });

  it("trả 404 NOT_FOUND cho sinh viên, ADMIN không thuộc BTC hoặc khi cuộc thi không tồn tại", async () => {
    for (const caller of [
      { userId: STUDENT_1_ID, systemRole: "STUDENT" as const, compId: COMP_A_ID },
      { userId: ADMIN_ID, systemRole: "ADMIN" as const, compId: COMP_A_ID },
      { userId: LEAD_A_ID, systemRole: "STAFF" as const, compId: UNKNOWN_COMP_ID },
    ]) {
      const { deps } = makeFakeDeps({
        session: makeFakeSession({ userId: caller.userId, systemRole: caller.systemRole }),
      });
      const handler = apiRoute(
        listOrganizerUnverifiedStudentsEndpoint,
        createListOrganizerUnverifiedStudentsHandler(deps),
      );
      const response = await handler(
        makeAuthedRequest(`/api/v1/organizer/competitions/${caller.compId}/unverified-students`),
        { params: Promise.resolve({ competitionId: caller.compId }) },
      );
      expect(response.status).toBe(404);
    }
  });

  it("trả 403 UNIT_NOT_APPROVED cho BTC của đơn vị chưa được duyệt, nhưng vẫn trả 404 cho người ngoài", async () => {
    const ownUnit = makeFakeDeps({ unitAStatus: "PENDING" });
    const ownHandler = apiRoute(
      listOrganizerUnverifiedStudentsEndpoint,
      createListOrganizerUnverifiedStudentsHandler(ownUnit.deps),
    );
    const ownRes = await ownHandler(
      makeAuthedRequest(`/api/v1/organizer/competitions/${COMP_A_ID}/unverified-students`),
      { params: Promise.resolve({ competitionId: COMP_A_ID }) },
    );
    expect(ownRes.status).toBe(403);
    expect(((await ownRes.json()) as ErrorBody).errorCode).toBe("UNIT_NOT_APPROVED");

    const outsider = makeFakeDeps({
      unitAStatus: "PENDING",
      session: makeFakeSession({ userId: LEAD_B_ID, systemRole: "STAFF" }),
    });
    const outsiderHandler = apiRoute(
      listOrganizerUnverifiedStudentsEndpoint,
      createListOrganizerUnverifiedStudentsHandler(outsider.deps),
    );
    const outsiderRes = await outsiderHandler(
      makeAuthedRequest(`/api/v1/organizer/competitions/${COMP_A_ID}/unverified-students`),
      { params: Promise.resolve({ competitionId: COMP_A_ID }) },
    );
    expect(outsiderRes.status).toBe(404);
  });

  it("trả 401 UNAUTHENTICATED khi thiếu cookie và 403 ACCOUNT_SUSPENDED khi tài khoản bị khóa", async () => {
    const { deps } = makeFakeDeps();
    const handler = apiRoute(
      listOrganizerUnverifiedStudentsEndpoint,
      createListOrganizerUnverifiedStudentsHandler(deps),
    );

    const unauthRes = await handler(
      makeAuthedRequest(`/api/v1/organizer/competitions/${COMP_A_ID}/unverified-students`, {
        includeCookie: false,
      }),
      { params: Promise.resolve({ competitionId: COMP_A_ID }) },
    );
    expect(unauthRes.status).toBe(401);

    const suspendedDeps = makeFakeDeps({
      session: makeFakeSession({ accountStatus: "SUSPENDED" }),
    });
    const suspendedHandler = apiRoute(
      listOrganizerUnverifiedStudentsEndpoint,
      createListOrganizerUnverifiedStudentsHandler(suspendedDeps.deps),
    );
    const suspendedRes = await suspendedHandler(
      makeAuthedRequest(`/api/v1/organizer/competitions/${COMP_A_ID}/unverified-students`),
      { params: Promise.resolve({ competitionId: COMP_A_ID }) },
    );
    expect(suspendedRes.status).toBe(403);
    expect(((await suspendedRes.json()) as ErrorBody).errorCode).toBe("ACCOUNT_SUSPENDED");
  });
});

describe("API-106 PATCH /api/v1/organizer/competitions/{competitionId}/students/{userId}/verification", () => {
  it("VERIFY lấy lockUserIdentityForUpdate + FOR SHARE, chuyển sang MANUALLY_VERIFIED, giữ vai trò STUDENT và ghi audit không chứa PII dư thừa", async () => {
    const { deps, audits, notices, rawQueries, getUpdateManyCalls, users } = makeFakeDeps();
    const handler = apiRoute(
      verifyOrganizerStudentEndpoint,
      createVerifyOrganizerStudentHandler(deps),
    );

    const response = await handler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_1_ID}/verification`,
        {
          method: "PATCH",
          body: { decision: "VERIFY", reason: "  Đã đối chiếu thẻ sinh viên DUT hợp lệ  " },
        },
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_1_ID }) },
    );

    expect(response.status).toBe(200);
    const json: unknown = await response.json();
    expect(json).toEqual({
      userId: STUDENT_1_ID,
      competitionId: COMP_A_ID,
      teamId: TEAM_A1_ID,
      decision: "VERIFY",
      verificationStatus: "MANUALLY_VERIFIED",
      reason: "Đã đối chiếu thẻ sinh viên DUT hợp lệ",
      universityId: DUT_ID,
      university: {
        id: DUT_ID,
        code: "DUT",
        name: "Trường Đại học Bách khoa - Đại học Đà Nẵng",
      },
      studentCode: "102240001",
      verifiedById: LEAD_A_ID,
      verifiedAt: NOW.toISOString(),
    });

    // Thứ tự khóa trong transaction: lockUserIdentityForUpdate -> FOR SHARE competitions/units -> FOR SHARE organizer_members.
    expect(rawQueries).toHaveLength(4);
    expect(rawQueries[0]).toContain(`ud_nexus:user:${STUDENT_1_ID}`);
    expect(rawQueries[1]).toContain("FOR SHARE OF c, u");
    expect(rawQueries[2]).toContain("FROM organizer_members");
    expect(rawQueries[3]).toContain("FROM competition_organizers");
    expect(getUpdateManyCalls()).toBe(1);

    const updatedStudent = users.find((u) => u.id === STUDENT_1_ID)!;
    expect(updatedStudent.systemRole).toBe("STUDENT");
    expect(updatedStudent.verificationStatus).toBe("MANUALLY_VERIFIED");
    expect(updatedStudent.verifiedById).toBe(LEAD_A_ID);
    expect(updatedStudent.verifiedAt).toEqual(NOW);

    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: LEAD_A_ID,
      actorRole: "LEAD",
      action: "STUDENT_VERIFIED",
      targetType: "USER",
      targetId: STUDENT_1_ID,
      reason: "Đã đối chiếu thẻ sinh viên DUT hợp lệ",
      createdAt: NOW,
      beforeData: {
        competitionId: COMP_A_ID,
        universityId: DUT_ID,
        verificationStatus: "UNVERIFIED",
        verifiedById: null,
      },
      afterData: {
        competitionId: COMP_A_ID,
        universityId: DUT_ID,
        verificationStatus: "MANUALLY_VERIFIED",
        verifiedById: LEAD_A_ID,
      },
    });
    expect(JSON.stringify(audits[0]!.beforeData)).not.toContain("minh.nguyen@gmail.com");
    expect(JSON.stringify(audits[0]!.afterData)).not.toContain("102240001");
    expect(notices).toEqual([
      expect.objectContaining({
        userId: STUDENT_1_ID,
        auditId: 1n,
        decision: "VERIFY",
        competitionTitle: "Cuộc thi A",
      }),
    ]);
  });

  it("REJECT bắt buộc có reason, chặn ký tự NUL (400), không chạy UPDATE users thừa và vẫn ghi audit STUDENT_VERIFICATION_REJECTED", async () => {
    const { deps, audits, notices, getUpdateManyCalls, users } = makeFakeDeps({
      session: makeFakeSession({ userId: COLLAB_A_ID, systemRole: "STAFF" }),
    });
    const handler = apiRoute(
      verifyOrganizerStudentEndpoint,
      createVerifyOrganizerStudentHandler(deps),
    );

    const missingReasonRes = await handler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_2_ID}/verification`,
        {
          method: "PATCH",
          body: { decision: "REJECT", reason: "   " },
        },
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_2_ID }) },
    );
    expect(missingReasonRes.status).toBe(400);
    expect(((await missingReasonRes.json()) as ErrorBody).errorCode).toBe("VALIDATION_ERROR");

    const nulReasonRes = await handler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_2_ID}/verification`,
        {
          method: "PATCH",
          body: { decision: "REJECT", reason: "Sai MSSV\u0000" },
        },
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_2_ID }) },
    );
    expect(nulReasonRes.status).toBe(400);
    expect(((await nulReasonRes.json()) as ErrorBody).errorCode).toBe("VALIDATION_ERROR");
    expect(audits).toHaveLength(0);
    expect(notices).toHaveLength(0);

    const validRejectRes = await handler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_2_ID}/verification`,
        {
          method: "PATCH",
          body: { decision: "REJECT", reason: "  MSSV sai định dạng khóa 2024 VKU  " },
        },
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_2_ID }) },
    );
    expect(validRejectRes.status).toBe(200);
    // Không chạy UPDATE users ghi đè lại UNVERIFIED để tránh tăng updated_at và sinh dead tuple thừa.
    expect(getUpdateManyCalls()).toBe(0);

    const student = users.find((u) => u.id === STUDENT_2_ID)!;
    expect(student.verificationStatus).toBe("UNVERIFIED");
    expect(student.universityId).toBe(VKU_ID);
    expect(student.studentCode).toBe("24IT099");

    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: COLLAB_A_ID,
      actorRole: "COLLABORATOR",
      action: "STUDENT_VERIFICATION_REJECTED",
      targetId: STUDENT_2_ID,
      reason: "MSSV sai định dạng khóa 2024 VKU",
      createdAt: NOW,
    });
    expect(notices).toEqual([
      expect.objectContaining({
        userId: STUDENT_2_ID,
        auditId: 1n,
        decision: "REJECT",
        reason: "MSSV sai định dạng khóa 2024 VKU",
        competitionTitle: "Cuộc thi A",
      }),
    ]);
  });

  it("chặn thành viên BTC là sinh viên tự duyệt xác minh cho chính mình với 403 FORBIDDEN (ADR-24)", async () => {
    const { deps, audits, getUpdateManyCalls, users } = makeFakeDeps({
      session: makeFakeSession({ userId: STUDENT_1_ID, systemRole: "STUDENT" }),
      extraOrganizerMembers: [
        { organizerUnitId: UNIT_A_ID, userId: STUDENT_1_ID, role: "LEAD", revokedAt: null },
      ],
    });
    const handler = apiRoute(
      verifyOrganizerStudentEndpoint,
      createVerifyOrganizerStudentHandler(deps),
    );

    const res = await handler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_1_ID}/verification`,
        { method: "PATCH", body: { decision: "VERIFY" } },
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_1_ID }) },
    );

    expect(res.status).toBe(403);
    const err = (await res.json()) as ErrorBody;
    expect(err.errorCode).toBe("FORBIDDEN");
    expect(err.hint).toBeTruthy();
    expect(getUpdateManyCalls()).toBe(0);
    expect(audits).toHaveLength(0);
    expect(users.find((u) => u.id === STUDENT_1_ID)!.verificationStatus).toBe("UNVERIFIED");
  });

  it("trả 403 FORBIDDEN khi JUDGE hoặc MENTOR của cuộc thi gọi API-106", async () => {
    for (const nonBtcId of [JUDGE_A_ID, MENTOR_A_ID]) {
      const { deps, audits } = makeFakeDeps({
        session: makeFakeSession({ userId: nonBtcId, systemRole: "STAFF" }),
      });
      const handler = apiRoute(
        verifyOrganizerStudentEndpoint,
        createVerifyOrganizerStudentHandler(deps),
      );
      const res = await handler(
        makeAuthedRequest(
          `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_1_ID}/verification`,
          { method: "PATCH", body: { decision: "VERIFY" } },
        ),
        { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_1_ID }) },
      );
      expect(res.status).toBe(403);
      expect(((await res.json()) as ErrorBody).errorCode).toBe("FORBIDDEN");
      expect(audits).toHaveLength(0);
    }
  });

  it.each(["DRAFT", "ARCHIVED"] as const)(
    "trả 409 CONFLICT khi cuộc thi đang ở trạng thái %s",
    async (compAStatus) => {
      const { deps, audits } = makeFakeDeps({ compAStatus });
      const handler = apiRoute(
        verifyOrganizerStudentEndpoint,
        createVerifyOrganizerStudentHandler(deps),
      );

      const res = await handler(
        makeAuthedRequest(
          `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_1_ID}/verification`,
          { method: "PATCH", body: { decision: "VERIFY" } },
        ),
        { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_1_ID }) },
      );
      expect(res.status).toBe(409);
      expect(((await res.json()) as ErrorBody).errorCode).toBe("CONFLICT");
      expect(audits).toHaveLength(0);
    },
  );

  it("trả 409 CONFLICT khi tài khoản sinh viên đang SUSPENDED hoặc trường khai báo đã tắt (isActive = false)", async () => {
    const suspendedCase = makeFakeDeps();
    suspendedCase.users.find((u) => u.id === STUDENT_1_ID)!.accountStatus = "SUSPENDED";
    const suspendedHandler = apiRoute(
      verifyOrganizerStudentEndpoint,
      createVerifyOrganizerStudentHandler(suspendedCase.deps),
    );
    const suspendedRes = await suspendedHandler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_1_ID}/verification`,
        { method: "PATCH", body: { decision: "VERIFY" } },
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_1_ID }) },
    );
    expect(suspendedRes.status).toBe(409);
    expect(suspendedCase.audits).toHaveLength(0);

    const inactiveUniCase = makeFakeDeps();
    inactiveUniCase.users.find((u) => u.id === STUDENT_1_ID)!.university!.isActive = false;
    const inactiveUniHandler = apiRoute(
      verifyOrganizerStudentEndpoint,
      createVerifyOrganizerStudentHandler(inactiveUniCase.deps),
    );
    const inactiveUniRes = await inactiveUniHandler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_1_ID}/verification`,
        { method: "PATCH", body: { decision: "VERIFY" } },
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_1_ID }) },
    );
    expect(inactiveUniRes.status).toBe(409);
    expect(inactiveUniCase.audits).toHaveLength(0);
  });

  it("trả 409 CONFLICT khi VERIFY sinh viên chưa khai báo đủ trường và MSSV (QT1)", async () => {
    const { deps, audits } = makeFakeDeps();
    const handler = apiRoute(
      verifyOrganizerStudentEndpoint,
      createVerifyOrganizerStudentHandler(deps),
    );

    const response = await handler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_INCOMPLETE_ID}/verification`,
        {
          method: "PATCH",
          body: { decision: "VERIFY" },
        },
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_INCOMPLETE_ID }) },
    );

    expect(response.status).toBe(409);
    const err = (await response.json()) as ErrorBody;
    expect(err.errorCode).toBe("CONFLICT");
    expect(err.hint).toBeTruthy();
    expect(audits).toHaveLength(0);
  });

  it("trả 404 NOT_FOUND khi sinh viên thuộc cuộc thi khác, đã rời đội hoặc đội đã WITHDRAWN", async () => {
    const { deps, audits } = makeFakeDeps();
    const handler = apiRoute(
      verifyOrganizerStudentEndpoint,
      createVerifyOrganizerStudentHandler(deps),
    );

    for (const outOfScopeStudentId of [
      STUDENT_OTHER_COMP_ID,
      STUDENT_LEFT_ID,
      STUDENT_WITHDRAWN_ID,
      STUDENT_ANONYMIZED_ID,
    ]) {
      const response = await handler(
        makeAuthedRequest(
          `/api/v1/organizer/competitions/${COMP_A_ID}/students/${outOfScopeStudentId}/verification`,
          {
            method: "PATCH",
            body: { decision: "VERIFY" },
          },
        ),
        { params: Promise.resolve({ competitionId: COMP_A_ID, userId: outOfScopeStudentId }) },
      );
      expect(response.status).toBe(404);
    }
    expect(audits).toHaveLength(0);
  });

  it("trả 404 NOT_FOUND khi BTC đơn vị B cố xác minh sinh viên cuộc thi đơn vị A hoặc khi quyền BTC vừa bị thu hồi trong giao dịch", async () => {
    const unitBDeps = makeFakeDeps({
      session: makeFakeSession({ userId: LEAD_B_ID, systemRole: "STAFF" }),
    });
    const unitBHandler = apiRoute(
      verifyOrganizerStudentEndpoint,
      createVerifyOrganizerStudentHandler(unitBDeps.deps),
    );
    const unitBRes = await unitBHandler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_1_ID}/verification`,
        { method: "PATCH", body: { decision: "VERIFY" } },
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_1_ID }) },
    );
    expect(unitBRes.status).toBe(404);

    const revokedDeps = makeFakeDeps({ revokeMemberInsideTx: true });
    const revokedHandler = apiRoute(
      verifyOrganizerStudentEndpoint,
      createVerifyOrganizerStudentHandler(revokedDeps.deps),
    );
    const revokedRes = await revokedHandler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_1_ID}/verification`,
        { method: "PATCH", body: { decision: "VERIFY" } },
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_1_ID }) },
    );
    expect(revokedRes.status).toBe(404);
    expect(revokedDeps.audits).toHaveLength(0);
  });

  it("trả 409 CONFLICT khi sinh viên đã xác minh trước đó hoặc khi hai thao tác xác minh chạy đồng thời", async () => {
    const { deps, audits } = makeFakeDeps();
    const handler = apiRoute(
      verifyOrganizerStudentEndpoint,
      createVerifyOrganizerStudentHandler(deps),
    );

    const alreadyVerifiedRes = await handler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_VERIFIED_ID}/verification`,
        { method: "PATCH", body: { decision: "VERIFY" } },
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_VERIFIED_ID }) },
    );
    expect(alreadyVerifiedRes.status).toBe(409);
    expect(audits).toHaveLength(0);

    const raceDeps = makeFakeDeps({ simulateConcurrentUpdateRace: true });
    const raceHandler = apiRoute(
      verifyOrganizerStudentEndpoint,
      createVerifyOrganizerStudentHandler(raceDeps.deps),
    );
    const raceRes = await raceHandler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_1_ID}/verification`,
        { method: "PATCH", body: { decision: "VERIFY" } },
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_1_ID }) },
    );
    expect(raceRes.status).toBe(409);
    expect(raceDeps.audits).toHaveLength(0);
  });

  it("trả 403 CSRF_INVALID khi PATCH thiếu X-CSRF-Token hợp lệ", async () => {
    const { deps, audits } = makeFakeDeps();
    const handler = apiRoute(
      verifyOrganizerStudentEndpoint,
      createVerifyOrganizerStudentHandler(deps),
    );

    const response = await handler(
      makeAuthedRequest(
        `/api/v1/organizer/competitions/${COMP_A_ID}/students/${STUDENT_1_ID}/verification`,
        { method: "PATCH", includeCsrf: false, body: { decision: "VERIFY" } },
      ),
      { params: Promise.resolve({ competitionId: COMP_A_ID, userId: STUDENT_1_ID }) },
    );
    expect(response.status).toBe(403);
    expect(((await response.json()) as ErrorBody).errorCode).toBe("CSRF_INVALID");
    expect(audits).toHaveLength(0);
  });
});
