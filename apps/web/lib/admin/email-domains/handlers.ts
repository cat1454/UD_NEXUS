// Bộ xử lý API-121, API-122: quản trị tên miền thư điện tử ĐHĐN (A02, QT1, QT12, ADR-15).
import {
  ApiError,
  decideEmailDomainUpdateAction,
  hasEmailDomainSnapshotChanged,
  pageMeta,
  toEmailDomainAuditSnapshot,
  toSkipTake,
  type EmailDomainAccountType,
  type EmailDomainProvider,
} from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireAdminSession } from "@/lib/auth/guard";

import type { AdminEmailDomainDeps } from "./deps";
import type {
  createAdminEmailDomainEndpoint,
  listAdminEmailDomainsEndpoint,
  updateAdminEmailDomainEndpoint,
} from "./endpoints";

const UNIQUE_VIOLATION = "P2002";
const FOREIGN_KEY_VIOLATION = "P2003";
const RECORD_NOT_FOUND = "P2025";

const EMAIL_DOMAIN_SELECT = {
  id: true,
  domain: true,
  universityId: true,
  accountType: true,
  provider: true,
  tenantId: true,
  isActive: true,
  updatedById: true,
  updatedAt: true,
  university: {
    select: {
      id: true,
      code: true,
      name: true,
      isActive: true,
    },
  },
} as const satisfies Prisma.EmailDomainSelect;

type SelectedEmailDomain = Prisma.EmailDomainGetPayload<{ select: typeof EMAIL_DOMAIN_SELECT }>;

export function createListAdminEmailDomainsHandler(
  deps: Pick<AdminEmailDomainDeps, "prisma" | "now">,
): ApiHandler<typeof listAdminEmailDomainsEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    await requireAdminSession(prisma, request, deps.now());

    const where = buildEmailDomainWhere(query);
    const { skip, take } = toSkipTake(query);

    const [rows, total] = await prisma.$transaction([
      prisma.emailDomain.findMany({
        where,
        select: EMAIL_DOMAIN_SELECT,
        orderBy: [{ university: { code: "asc" } }, { domain: "asc" }, { id: "asc" }],
        skip,
        take,
      }),
      prisma.emailDomain.count({ where }),
    ]);

    return Response.json({
      data: rows.map(serializeEmailDomain),
      meta: pageMeta(query, total),
    });
  };
}

export function createCreateAdminEmailDomainHandler(
  deps: AdminEmailDomainDeps,
): ApiHandler<typeof createAdminEmailDomainEndpoint> {
  return async ({ body, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireAdminSession(prisma, request, now);

    try {
      const created = await prisma.$transaction(async (tx) => {
        const university = await tx.university.findUnique({
          where: { id: body.universityId },
          select: { id: true, isActive: true },
        });
        if (university === null) {
          throw new ApiError("NOT_FOUND", {
            message: "Không tìm thấy trường thành viên Đại học Đà Nẵng.",
            hint: "Chọn trường thành viên trong danh sách.",
          });
        }
        if (!university.isActive) {
          throw new ApiError("CONFLICT", {
            message:
              "Trường thành viên này đang tạm ngừng hoạt động nên không thể thêm tên miền mới.",
            hint: "Chọn trường thành viên đang hoạt động trong danh sách.",
          });
        }

        const existing = await tx.emailDomain.findFirst({
          where: { domain: body.domain },
          select: { id: true },
        });
        if (existing !== null) {
          throw new ApiError("DOMAIN_EXISTS");
        }

        if (body.accountType === "STAFF") await assertNoVerifiedStudents(tx, body.domain);

        const row = await tx.emailDomain.create({
          data: {
            domain: body.domain,
            universityId: body.universityId,
            accountType: body.accountType,
            provider: body.provider,
            tenantId: body.provider === "GOOGLE" ? null : (body.tenantId ?? null),
            isActive: true,
            updatedById: session.user.id,
            updatedAt: now,
          },
          select: EMAIL_DOMAIN_SELECT,
        });

        await deps.recordAudit(tx, {
          actorId: session.user.id,
          actorRole: session.user.systemRole,
          action: "EMAIL_DOMAIN_CREATED",
          targetType: "EMAIL_DOMAIN",
          targetId: row.id,
          correlationId,
          beforeData: null,
          afterData: snapshotOf(row),
        });

        return row;
      });

      return Response.json(serializeEmailDomain(created), { status: 201 });
    } catch (error) {
      if (hasPrismaCode(error, UNIQUE_VIOLATION)) {
        throw new ApiError("DOMAIN_EXISTS", { cause: error });
      }
      if (hasPrismaCode(error, FOREIGN_KEY_VIOLATION)) {
        throw new ApiError("NOT_FOUND", {
          message: "Không tìm thấy trường thành viên Đại học Đà Nẵng.",
          hint: "Chọn trường thành viên trong danh sách.",
          cause: error,
        });
      }
      throw error;
    }
  };
}

export function createUpdateAdminEmailDomainHandler(
  deps: AdminEmailDomainDeps,
): ApiHandler<typeof updateAdminEmailDomainEndpoint> {
  return async ({ params, body, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireAdminSession(prisma, request, now);

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.emailDomain.findUnique({
          where: { id: params.domainId },
          select: EMAIL_DOMAIN_SELECT,
        });
        if (existing === null) {
          throw new ApiError("NOT_FOUND");
        }

        const beforeData = snapshotOf(existing);
        if (body.isActive === true && !existing.university.isActive) {
          throw new ApiError("CONFLICT", {
            message:
              "Trường thành viên này đang tạm ngừng hoạt động nên không thể kích hoạt lại tên miền.",
            hint: "Kích hoạt lại trường thành viên trước khi bật tên miền của trường đó.",
          });
        }
        const nextProvider = body.provider ?? beforeData.provider;
        if (nextProvider === "GOOGLE" && body.tenantId !== undefined && body.tenantId !== null) {
          throw new ApiError("VALIDATION_ERROR", {
            details: {
              fields: [
                {
                  location: "body",
                  field: "tenantId",
                  message: "Mã tổ chức Microsoft chỉ dùng cho nhà cung cấp Microsoft 365.",
                },
              ],
            },
          });
        }

        const nextTenantId =
          nextProvider === "GOOGLE"
            ? null
            : body.tenantId === undefined
              ? beforeData.tenantId
              : body.tenantId;
        const plannedAfterData = toEmailDomainAuditSnapshot({
          universityId: beforeData.universityId,
          domain: beforeData.domain,
          accountType: body.accountType ?? beforeData.accountType,
          provider: nextProvider,
          tenantId: nextTenantId,
          isActive: body.isActive ?? beforeData.isActive,
        });

        if (!hasEmailDomainSnapshotChanged(beforeData, plannedAfterData)) {
          return existing;
        }

        if (beforeData.accountType !== "STAFF" && plannedAfterData.accountType === "STAFF") {
          await assertNoVerifiedStudents(tx, existing.domain);
        }

        const row = await tx.emailDomain.update({
          where: { id: existing.id },
          data: {
            accountType: plannedAfterData.accountType,
            provider: plannedAfterData.provider,
            tenantId: plannedAfterData.tenantId,
            isActive: plannedAfterData.isActive,
            updatedById: session.user.id,
            updatedAt: now,
          },
          select: EMAIL_DOMAIN_SELECT,
        });

        const afterData = snapshotOf(row);
        await deps.recordAudit(tx, {
          actorId: session.user.id,
          actorRole: session.user.systemRole,
          action: decideEmailDomainUpdateAction(beforeData, afterData),
          targetType: "EMAIL_DOMAIN",
          targetId: row.id,
          correlationId,
          beforeData,
          afterData,
        });

        return row;
      });

      return Response.json(serializeEmailDomain(updated));
    } catch (error) {
      if (hasPrismaCode(error, RECORD_NOT_FOUND)) {
        throw new ApiError("NOT_FOUND", { cause: error });
      }
      throw error;
    }
  };
}

/**
 * Tên miền STAFF tự cấp vai trò giảng viên (ADR-57), nên không nhận tên miền đang có sinh viên dùng.
 * Trường dùng chung một tên miền giữ STUDENT, giảng viên gửi yêu cầu để Quản trị viên duyệt.
 */
async function assertNoVerifiedStudents(
  tx: Prisma.TransactionClient,
  domain: string,
): Promise<void> {
  const onDomain = { endsWith: `@${domain}`, mode: "insensitive" } as const;
  const studentCount = await tx.user.count({
    where: {
      systemRole: "STUDENT",
      verificationStatus: "DOMAIN_VERIFIED",
      anonymizedAt: null,
      OR: [{ schoolEmail: onDomain }, { email: onDomain }],
    },
  });
  if (studentCount === 0) return;
  throw new ApiError("CONFLICT", {
    message: `Đang có ${studentCount} tài khoản sinh viên xác minh bằng email @${domain} nên không đặt được tên miền này cho Cán bộ, giảng viên.`,
    hint: "Nếu trường dùng chung tên miền, giữ loại Sinh viên và duyệt từng giảng viên. Nếu các tài khoản này thật ra là giảng viên, đổi vai trò của họ ở trang Quyền hệ thống trước.",
  });
}

function buildEmailDomainWhere(query: {
  readonly universityId?: string;
  readonly accountType?: EmailDomainAccountType;
  readonly provider?: EmailDomainProvider;
  readonly isActive?: boolean;
  readonly keyword?: string;
}): Prisma.EmailDomainWhereInput {
  const keyword = query.keyword?.trim();
  return {
    ...(query.universityId === undefined ? {} : { universityId: query.universityId }),
    ...(query.accountType === undefined ? {} : { accountType: query.accountType }),
    ...(query.provider === undefined ? {} : { provider: query.provider }),
    ...(query.isActive === undefined ? {} : { isActive: query.isActive }),
    ...(keyword === undefined || keyword === ""
      ? {}
      : {
          OR: [
            { domain: { contains: keyword.toLowerCase() } },
            { university: { code: { contains: keyword, mode: "insensitive" } } },
            { university: { name: { contains: keyword, mode: "insensitive" } } },
          ],
        }),
  };
}

function snapshotOf(row: SelectedEmailDomain) {
  return toEmailDomainAuditSnapshot({
    universityId: row.universityId,
    domain: row.domain,
    accountType: row.accountType as EmailDomainAccountType,
    provider: row.provider as EmailDomainProvider,
    tenantId: row.tenantId,
    isActive: row.isActive,
  });
}

function serializeEmailDomain(row: SelectedEmailDomain) {
  return {
    id: row.id,
    domain: row.domain,
    universityId: row.universityId,
    university: {
      id: row.university.id,
      code: row.university.code,
      name: row.university.name,
      isActive: row.university.isActive,
    },
    accountType: row.accountType as EmailDomainAccountType,
    provider: row.provider as EmailDomainProvider,
    tenantId: row.tenantId,
    isActive: row.isActive,
    updatedById: row.updatedById,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function hasPrismaCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}
