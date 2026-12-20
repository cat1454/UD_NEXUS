import { createHash } from "node:crypto";

import {
  SUBMISSION_FILE_MAX_BYTES,
  SUBMISSION_FILE_SCAN,
  SUBMISSION_FILE_SCAN_KEY_PREFIX,
  submissionFileScanSchema,
} from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import type { ObjectStorage } from "@ud-nexus/object-storage";

import type { ScanFile } from "../submissions/clamav";
import type { Consumer } from "./poll";

export function createSubmissionFileScan(
  db: PrismaClient,
  storage: () => ObjectStorage,
  scan: ScanFile,
): Consumer {
  return async ({ aggregateId: submissionId, payload }) => {
    const { fileId } = submissionFileScanSchema.parse(payload);
    const where = { id: fileId, submissionId, scanStatus: "PENDING" };
    const file = await db.submissionFile.findFirst({
      where,
      select: { storageKey: true, sizeBytes: true, sha256: true },
    });
    if (!file) return;
    if (file.sizeBytes < 1n || file.sizeBytes > BigInt(SUBMISSION_FILE_MAX_BYTES)) {
      throw new Error("Kích thước tệp dự thi ngoài giới hạn quét.");
    }

    const stream = await storage().get(file.storageKey);
    const scanStatus = await scan(
      verifyObject(stream, Number(file.sizeBytes), file.sha256),
    ).finally(async () => {
      if (!stream.locked) await stream.cancel().catch(() => {});
    });
    // DELETE removes the row first. A late or duplicate result cannot recreate or overwrite it.
    await db.submissionFile.updateMany({ where: { ...where, ...file }, data: { scanStatus } });
  };
}

async function* verifyObject(
  stream: ReadableStream<Uint8Array>,
  expectedBytes: number,
  expectedHash: string,
) {
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.byteLength;
    if (size > expectedBytes) throw new Error("Kích thước object không khớp tệp đã tải lên.");
    hash.update(chunk);
    yield chunk;
  }
  if (size !== expectedBytes || hash.digest("hex") !== expectedHash) {
    throw new Error("Object không khớp tệp đã tải lên.");
  }
}

export async function enqueuePendingSubmissionFileScans(db: PrismaClient) {
  // Files accepted by T-083 predate the scan event. The unique key also covers a rolling deploy.
  return db.$executeRaw`
    INSERT INTO outbox_events (id, aggregate_type, aggregate_id, event_type, payload, idempotency_key)
    SELECT gen_random_uuid(), 'submission', submission_id, ${SUBMISSION_FILE_SCAN},
           jsonb_build_object('fileId', id), ${SUBMISSION_FILE_SCAN_KEY_PREFIX} || id::text
    FROM submission_files
    WHERE scan_status = 'PENDING'
    ON CONFLICT (idempotency_key) DO NOTHING
  `;
}
