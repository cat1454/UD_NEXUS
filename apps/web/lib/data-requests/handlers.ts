import {
  ACCOUNT_DELETION_BLOCKERS,
  ApiError,
  DATA_DELETE_REQUESTED,
  DATA_EXPORT_REQUESTED,
  pageMeta,
  dataExportLinkExpiresAt,
  toSkipTake,
  type DataRequestKind,
} from "@ud-nexus/core";
import { enqueueEvent, findAccountDeletionBlocker, type PrismaClient } from "@ud-nexus/db";
import { ObjectStorageError, type ObjectStorage } from "@ud-nexus/object-storage";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";

import { createDownloadUrl, isDownloadLinkValid } from "./download-link";
import type {
  createDataRequestEndpoint,
  getDataRequestEndpoint,
  listDataRequestsEndpoint,
} from "./endpoints";

export interface DataRequestDeps {
  readonly prisma: () => PrismaClient;
  readonly storage: () => ObjectStorage;
  readonly now: () => Date;
}

const NO_STORE = { "cache-control": "private, no-store" } as const;
const EVENT_TYPES: Readonly<Record<DataRequestKind, string>> = {
  EXPORT: DATA_EXPORT_REQUESTED,
  DELETE: DATA_DELETE_REQUESTED,
};

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

export function createDataRequestHandler(
  deps: DataRequestDeps,
): ApiHandler<typeof createDataRequestEndpoint> {
  return async ({ request, body, correlationId }) => {
    const db = deps.prisma();
    const { userId } = await requireSession(db, request, deps.now());
    if (body.kind === "DELETE") {
      // Báo sớm cho người dùng; Worker kiểm lại dưới khóa tài khoản trước khi ẩn danh hóa.
      const blocker = await findAccountDeletionBlocker(db, userId);
      if (blocker !== null) throw new ApiError("CONFLICT", ACCOUNT_DELETION_BLOCKERS[blocker]);
    }
    try {
      const created = await db.$transaction(async (tx) => {
        const row = await tx.dataRequest.create({
          data: { userId, kind: body.kind, requestedAt: deps.now() },
          select: { id: true, requestedAt: true },
        });
        await enqueueEvent(tx, {
          aggregateType: "data_request",
          aggregateId: row.id,
          eventType: EVENT_TYPES[body.kind],
          payload: {},
          correlationId,
          idempotencyKey: `data-request:${row.id}`,
        });
        return row;
      });
      return Response.json(
        {
          requestId: created.id,
          kind: body.kind,
          status: "PENDING",
          requestedAt: created.requestedAt.toISOString(),
        },
        { status: 202, headers: NO_STORE },
      );
    } catch (error) {
      // ux_data_requests_open là chốt cuối cho hai yêu cầu gửi cùng lúc; bên thua hoàn tác cả sự kiện.
      if (isUniqueViolation(error)) throw new ApiError("DATA_REQUEST_PENDING");
      throw error;
    }
  };
}

export function createGetDataRequestHandler(
  deps: DataRequestDeps,
): ApiHandler<typeof getDataRequestEndpoint> {
  return async ({ request, params, query }) => {
    const db = deps.prisma();
    const now = deps.now();
    const { userId } = await requireSession(db, request, now);
    const row = await db.dataRequest.findFirst({ where: { id: params.requestId, userId } });
    if (row === null) throw new ApiError("NOT_FOUND");

    // Tệp quá hạn có thể còn trong kho tới lượt dọn kế tiếp, nhưng không được tải nữa.
    const file =
      row.status === "DONE" &&
      row.exportFileKey !== null &&
      row.exportExpiresAt !== null &&
      row.exportExpiresAt > now
        ? { key: row.exportFileKey, expiresAt: row.exportExpiresAt }
        : null;

    if (query.download === "true") {
      if (file === null || !isDownloadLinkValid(query, row.id, file.key, now)) {
        throw new ApiError("NOT_FOUND");
      }
      const stream = await deps
        .storage()
        .get(file.key)
        .catch((error: unknown) => {
          if (error instanceof ObjectStorageError && error.status === 404) {
            throw new ApiError("NOT_FOUND");
          }
          throw error;
        });
      return new Response(stream, {
        headers: {
          ...NO_STORE,
          "Content-Type": "application/octet-stream",
          "Content-Disposition": 'attachment; filename="ud-nexus-du-lieu-ca-nhan.json"',
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    return Response.json(
      {
        requestId: row.id,
        kind: row.kind,
        status: row.status,
        createdAt: row.requestedAt.toISOString(),
        processedAt: row.processedAt?.toISOString() ?? null,
        exportExpiresAt: row.exportExpiresAt?.toISOString() ?? null,
        downloadUrl:
          file === null
            ? null
            : createDownloadUrl(row.id, file.key, dataExportLinkExpiresAt(now, file.expiresAt)),
        rejectReason: row.rejectReason,
      },
      { headers: NO_STORE },
    );
  };
}

export function createListDataRequestsHandler(
  deps: DataRequestDeps,
): ApiHandler<typeof listDataRequestsEndpoint> {
  return async ({ request, query }) => {
    const db = deps.prisma();
    const { userId } = await requireSession(db, request, deps.now());
    const where = { userId, ...(query.kind === undefined ? {} : { kind: query.kind }) };
    const [total, rows] = await Promise.all([
      db.dataRequest.count({ where }),
      db.dataRequest.findMany({
        where,
        orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
        ...toSkipTake(query),
      }),
    ]);
    return Response.json(
      {
        data: rows.map((row) => ({
          requestId: row.id,
          kind: row.kind,
          status: row.status,
          requestedAt: row.requestedAt.toISOString(),
          processedAt: row.processedAt?.toISOString() ?? null,
          exportExpiresAt: row.exportExpiresAt?.toISOString() ?? null,
        })),
        meta: pageMeta(query, total),
      },
      { headers: NO_STORE },
    );
  };
}
