// Trích xuất dữ liệu cá nhân (U04, QT12, T-045): sự kiện Outbox tạo tệp JSON trên kho đối tượng nội bộ, job
// quét xóa tệp quá 7 ngày và đóng yêu cầu không tạo được tệp để người dùng gửi lại được.
import { randomBytes } from "node:crypto";

import { DATA_EXPORT_REQUESTED, dataExportExpiresAt } from "@ud-nexus/core";
import { collectPersonalData, type PrismaClient } from "@ud-nexus/db";
import type { ObjectStorage } from "@ud-nexus/object-storage";
import { z } from "zod";

import { defineJob, type JobDefinition } from "../job-registry";
import type { Logger } from "../logger";
import type { Consumer } from "../outbox/poll";
import { closeFailedRequests } from "./close-failed";

export const DATA_EXPORT_SWEEP_JOB = "data-export-sweep";
export const DATA_EXPORT_SWEEP_EVERY_MS = 10 * 60_000;
const SWEEP_BATCH_SIZE = 100;
const OPEN_STATUSES = ["PENDING", "PROCESSING"];
const ACCOUNT_GONE = "Tài khoản không còn dữ liệu cá nhân để trích xuất.";
const EXPORT_FAILED = "Không tạo được bản sao dữ liệu. Hãy gửi lại yêu cầu.";

export interface DataExportDeps {
  readonly prisma: () => PrismaClient;
  readonly storage: () => ObjectStorage;
  readonly logger: Logger;
  readonly now?: () => Date;
}

export function createDataExportJobs(deps: DataExportDeps) {
  const now = deps.now ?? (() => new Date());

  /**
   * Khóa tệp ghi vào CSDL trước khi tải lên và dùng lại khi thử lại, nên lượt lỗi giữa chừng không để lại
   * tệp mồ côi. Phần ngẫu nhiên 256 bit còn là khóa ký đường dẫn tải ở Web.
   */
  const exportPersonalData: Consumer = async ({ aggregateId: requestId }) => {
    const db = deps.prisma();
    const open = { id: requestId, kind: "EXPORT", status: { in: OPEN_STATUSES } };
    await db.dataRequest.updateMany({
      where: { ...open, exportFileKey: null },
      data: {
        exportFileKey: `data-exports/${requestId}/${randomBytes(32).toString("hex")}.json`,
      },
    });
    const [request] = await db.dataRequest.updateManyAndReturn({
      where: open,
      data: { status: "PROCESSING" },
      select: { userId: true, exportFileKey: true },
    });
    if (request === undefined || request.exportFileKey === null) return;

    const data = await collectPersonalData(db, request.userId, now());
    if (data === null) {
      await db.dataRequest.updateMany({
        where: open,
        // Giữ export_file_key: lượt trước có thể đã tải tệp lên, job quét sẽ xóa theo khóa này.
        data: { status: "REJECTED", rejectReason: ACCOUNT_GONE, processedAt: now() },
      });
      return;
    }
    const bytes = new TextEncoder().encode(JSON.stringify(data, null, 2));
    await deps.storage().put(request.exportFileKey, bytes, "application/json");
    const processedAt = now();
    const { count } = await db.dataRequest.updateMany({
      where: open,
      data: { status: "DONE", processedAt, exportExpiresAt: dataExportExpiresAt(processedAt) },
    });
    // Yêu cầu bị đóng trong lúc tạo tệp (vd. tài khoản vừa bị xóa): không để lại bản sao dữ liệu.
    if (count === 0) await deps.storage().delete(request.exportFileKey);
  };

  /** Xóa tệp trước rồi mới bỏ khóa khỏi CSDL: lỗi giữa chừng thì lượt sau xóa lại, S3 DELETE chạy lặp được. */
  async function deleteFile(id: string, exportFileKey: string | null): Promise<void> {
    if (exportFileKey === null) return;
    await deps.storage().delete(exportFileKey);
    await deps.prisma().dataRequest.updateMany({ where: { id }, data: { exportFileKey: null } });
  }

  async function sweep(): Promise<number> {
    const db = deps.prisma();
    const rejected = await closeFailedRequests(
      db,
      "EXPORT",
      DATA_EXPORT_REQUESTED,
      EXPORT_FAILED,
      now(),
    );
    const stale = await db.dataRequest.findMany({
      where: {
        exportFileKey: { not: null },
        OR: [{ status: "REJECTED" }, { status: "DONE", exportExpiresAt: { lte: now() } }],
      },
      orderBy: { id: "asc" },
      take: SWEEP_BATCH_SIZE,
      select: { id: true, exportFileKey: true },
    });
    let deleted = 0;
    for (const { id, exportFileKey } of stale) {
      try {
        await deleteFile(id, exportFileKey);
        deleted += 1;
      } catch (error) {
        deps.logger.error("[worker] Không xóa được tệp xuất dữ liệu hết hạn, để lượt sau", error);
      }
    }
    if (rejected + deleted > 0) {
      deps.logger.info(
        `[worker] Tệp xuất dữ liệu: xóa ${deleted} tệp hết hạn, đóng ${rejected} yêu cầu lỗi`,
      );
    }
    return rejected + deleted;
  }

  const sweepJob = defineJob({
    name: DATA_EXPORT_SWEEP_JOB,
    schema: z.object({}).loose(),
    handle: async () => {
      await sweep();
    },
  });

  const jobs: readonly JobDefinition<unknown>[] = [sweepJob];
  const outboxHandlers = new Map<string, Consumer>([[DATA_EXPORT_REQUESTED, exportPersonalData]]);
  return { jobs, sweep, outboxHandlers };
}
