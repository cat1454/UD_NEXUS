// Bộ xử lý API-127, API-128: tra cứu và kiểm tra toàn vẹn nhật ký kiểm toán (A04, QT9, QT12, T-028).
import { pageMeta, toSkipTake } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireAdminSession } from "@/lib/auth/guard";

import type { AdminAuditLogDeps } from "./deps";
import type { listAdminAuditLogsEndpoint, verifyAdminAuditLogIntegrityEndpoint } from "./endpoints";

const AUDIT_LOG_SELECT = {
  id: true,
  actorId: true,
  actorRole: true,
  action: true,
  targetType: true,
  targetId: true,
  reason: true,
  beforeData: true,
  afterData: true,
  ipAddress: true,
  correlationId: true,
  createdAt: true,
  prevHash: true,
  rowHash: true,
} as const satisfies Prisma.AuditLogSelect;

type SelectedAuditLog = Prisma.AuditLogGetPayload<{ select: typeof AUDIT_LOG_SELECT }>;

export function createListAdminAuditLogsHandler(
  deps: Pick<AdminAuditLogDeps, "prisma" | "now">,
): ApiHandler<typeof listAdminAuditLogsEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    await requireAdminSession(prisma, request, deps.now());

    const where = buildAuditLogWhere(query);
    const { skip, take } = toSkipTake(query);
    const [rows, total] = await prisma.$transaction([
      prisma.auditLog.findMany({
        where,
        select: AUDIT_LOG_SELECT,
        orderBy: { id: "desc" },
        skip,
        take,
      }),
      prisma.auditLog.count({ where }),
    ]);

    return Response.json({
      data: rows.map(serializeAuditLog),
      meta: pageMeta(query, total),
    });
  };
}

export function createVerifyAdminAuditLogIntegrityHandler(
  deps: AdminAuditLogDeps,
): ApiHandler<typeof verifyAdminAuditLogIntegrityEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    await requireAdminSession(prisma, request, deps.now());

    const result = await deps.verifyIntegrity(prisma, {
      ...(query.from === undefined ? {} : { from: new Date(query.from) }),
      ...(query.to === undefined ? {} : { to: new Date(query.to) }),
    });
    return Response.json({
      valid: result.valid,
      checkedCount: result.checkedCount,
      firstBrokenId: result.firstBrokenId,
    });
  };
}

function buildAuditLogWhere(query: {
  readonly actorId?: string;
  readonly action?: string;
  readonly targetType?: string;
  readonly from?: string;
  readonly to?: string;
}): Prisma.AuditLogWhereInput {
  const createdAt: Prisma.DateTimeFilter = {
    ...(query.from === undefined ? {} : { gte: new Date(query.from) }),
    ...(query.to === undefined ? {} : { lte: new Date(query.to) }),
  };
  return {
    ...(query.actorId === undefined ? {} : { actorId: query.actorId }),
    ...(query.action === undefined ? {} : { action: query.action }),
    ...(query.targetType === undefined ? {} : { targetType: query.targetType }),
    ...(Object.keys(createdAt).length === 0 ? {} : { createdAt }),
  };
}

function serializeAuditLog(row: SelectedAuditLog) {
  return {
    id: row.id.toString(),
    actorId: row.actorId,
    actorRole: row.actorRole,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId,
    reason: row.reason,
    beforeData: row.beforeData,
    afterData: row.afterData,
    ipAddress: row.ipAddress,
    correlationId: row.correlationId,
    createdAt: row.createdAt.toISOString(),
    prevHash: row.prevHash,
    rowHash: row.rowHash,
  };
}
