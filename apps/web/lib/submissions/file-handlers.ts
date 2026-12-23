import { randomUUID } from "node:crypto";

import {
  ApiError,
  SUBMISSION_FILE_CLEANUP,
  SUBMISSION_FILE_SCAN,
  SUBMISSION_FILE_SCAN_KEY_PREFIX,
  submissionFileCleanupSchema,
} from "@ud-nexus/core";
import { enqueueEvent, officialFiles, type Prisma, type PrismaClient } from "@ud-nexus/db";
import { ObjectStorageError, type ObjectStorage } from "@ud-nexus/object-storage";

import { apiRoute, authorizedApiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";

import { assertSubmissionFilesWritable, findDownloadableSubmissionFile } from "./file-access";
import {
  deleteSubmissionFileEndpoint,
  downloadSubmissionFileEndpoint,
  uploadSubmissionFileEndpoint,
} from "./file-endpoints";
import { readSubmissionFile } from "./file-input";
import { lockSubmissionForUpdate } from "@/lib/locks/submission";

const UPLOAD_CLEANUP_DELAY_MS = 120_000;
const MAX_FILES_PER_SUBMISSION = 5;
/** Tính cả tệp đã bỏ nhưng còn giữ cho lần nộp cũ, để việc thay tệp không làm đầy kho. */
const MAX_STORED_FILES_PER_SUBMISSION = 30;

export interface SubmissionFileDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly storage: () => ObjectStorage;
}

export function createUploadSubmissionFileRoute(deps: SubmissionFileDeps) {
  return authorizedApiRoute(uploadSubmissionFileEndpoint, async (request, readParams) => {
    const db = deps.prisma();
    const { userId } = await requireSession(db, request, deps.now());
    const { submissionId } = await readParams();
    await assertSubmissionFilesWritable(db, submissionId, userId, deps.now);
    await assertFileSlot(db, submissionId);

    return async ({ body, correlationId }) => {
      const { bytes, ...metadata } = await readSubmissionFile(body.file);
      const storage = deps.storage();
      const storageKey = `submissions/${randomUUID()}`;
      // Persist the intent before S3 receives any bytes. The worker runs only after the delay.
      const intent = await db.outboxEvent.create({
        data: {
          aggregateType: "submission",
          aggregateId: submissionId,
          eventType: SUBMISSION_FILE_CLEANUP,
          payload: { storageKey },
          idempotencyKey: `submission-file:upload:${storageKey}`,
          correlationId,
          availableAt: new Date(deps.now().getTime() + UPLOAD_CLEANUP_DELAY_MS),
        },
        select: { id: true, availableAt: true },
      });

      const file = await db.$transaction(
        async (tx) => {
          await lockSubmissionForUpdate(tx, submissionId);
          await assertSubmissionFilesWritable(tx, submissionId, userId, deps.now);
          await assertFileSlot(tx, submissionId);
          // A request that stalled before taking the lock must no longer write to this key.
          const pending = await tx.outboxEvent.findUnique({
            where: { id: intent.id, status: "PENDING", attempts: 0 },
            select: { id: true },
          });
          if (!pending || deps.now() >= intent.availableAt) throw new ApiError("CONFLICT");
          await storage.put(storageKey, bytes, metadata.mimeType);
          await assertSubmissionFilesWritable(tx, submissionId, userId, deps.now);

          const file = await tx.submissionFile.create({
            data: {
              ...metadata,
              submissionId,
              storageKey,
              uploadedById: userId,
              scanStatus: "PENDING",
            },
            select: { id: true, scanStatus: true },
          });
          await enqueueEvent(tx, {
            aggregateType: "submission",
            aggregateId: submissionId,
            eventType: SUBMISSION_FILE_SCAN,
            payload: { fileId: file.id },
            idempotencyKey: SUBMISSION_FILE_SCAN_KEY_PREFIX + file.id,
            correlationId,
          });
          await tx.outboxEvent.updateMany({
            where: { id: intent.id, status: "PENDING", attempts: 0 },
            data: { status: "DONE", processedAt: deps.now() },
          });
          return file;
        },
        { timeout: 20_000 },
      );

      return Response.json({ fileId: file.id, scanStatus: file.scanStatus }, { status: 201 });
    };
  });
}

async function assertFileSlot(db: Prisma.TransactionClient, submissionId: string) {
  const files = await db.submissionFile.findMany({
    where: { submissionId },
    select: { removedAt: true },
  });
  const activeCount = files.filter(({ removedAt }) => removedAt === null).length;
  if (activeCount >= MAX_FILES_PER_SUBMISSION) throw new ApiError("FILE_TOO_LARGE");
  if (files.length >= MAX_STORED_FILES_PER_SUBMISSION) {
    throw new ApiError("CONFLICT", {
      message: "Hồ sơ đã thay tệp quá nhiều lần.",
      hint: "Dùng đường dẫn công khai cho tài liệu còn lại.",
    });
  }
}

export function createDownloadSubmissionFileRoute(deps: SubmissionFileDeps) {
  return apiRoute(downloadSubmissionFileEndpoint, async ({ request, params }) => {
    const db = deps.prisma();
    const { userId } = await requireSession(db, request, deps.now());
    const file = await findDownloadableSubmissionFile(
      db,
      params.submissionId,
      params.fileId,
      userId,
    );
    const stream = await deps
      .storage()
      .get(file.storageKey)
      .catch((error: unknown) => {
        if (error instanceof ObjectStorageError && error.status === 404) {
          throw new ApiError("NOT_FOUND");
        }
        throw error;
      });
    const encodedName = encodeURIComponent(Buffer.from(file.originalName).toString("utf8")).replace(
      /['()*]/g,
      (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    return new Response(stream, {
      headers: {
        "Content-Type": file.mimeType,
        "Content-Length": file.sizeBytes.toString(),
        "Content-Disposition": `attachment; filename*=UTF-8''${encodedName}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  });
}

export function createDeleteSubmissionFileRoute(deps: SubmissionFileDeps) {
  return apiRoute(deleteSubmissionFileEndpoint, async ({ request, params, correlationId }) => {
    const db = deps.prisma();
    const { userId } = await requireSession(db, request, deps.now());
    const { submissionId, fileId } = params;
    const idempotencyKey = `submission-file:delete:${fileId.toLowerCase()}`;

    const cleanup = await db.$transaction(async (tx) => {
      await lockSubmissionForUpdate(tx, submissionId);
      await assertSubmissionFilesWritable(tx, submissionId, userId, deps.now);
      const file = await tx.submissionFile.findFirst({
        where: { id: fileId, submissionId, removedAt: null },
        select: { id: true, storageKey: true },
      });

      if (!file) {
        const pending = await tx.outboxEvent.findFirst({
          where: { idempotencyKey, aggregateId: submissionId, status: { not: "DONE" } },
          select: { id: true, payload: true },
        });
        if (!pending) throw new ApiError("NOT_FOUND");
        return { id: pending.id, ...submissionFileCleanupSchema.parse(pending.payload) };
      }

      const used = await tx.submissionVersion.findFirst({
        where: { submissionId, ...officialFiles({ fileId: file.id }) },
        select: { id: true },
      });
      if (used) {
        // Lần nộp trước còn trỏ tới tệp này (D14): chỉ đưa ra khỏi hồ sơ, không xóa bản ghi và tệp trong kho.
        await tx.submissionFile.update({
          where: { id: file.id },
          data: { removedAt: deps.now() },
          select: { id: true },
        });
        return null;
      }

      const { id } = await enqueueEvent(tx, {
        aggregateType: "submission",
        aggregateId: submissionId,
        eventType: SUBMISSION_FILE_CLEANUP,
        payload: { storageKey: file.storageKey },
        correlationId,
        idempotencyKey,
      });
      await tx.submissionFile.delete({ where: { id: file.id } });
      return { id, storageKey: file.storageKey };
    });

    if (cleanup === null) return new Response(null, { status: 204 });
    // No reachable metadata points at the object after the transaction. The Worker can retry
    // the idempotent delete if this request stops here or S3 is temporarily unavailable.
    await deps.storage().delete(cleanup.storageKey);
    await db.outboxEvent.updateMany({
      where: { id: cleanup.id, status: { in: ["PENDING", "FAILED"] } },
      data: { status: "DONE", processedAt: deps.now(), lastError: null },
    });
    return new Response(null, { status: 204 });
  });
}
