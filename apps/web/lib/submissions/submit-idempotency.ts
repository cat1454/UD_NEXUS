import { randomUUID } from "node:crypto";

import { ApiError } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import { lockSubmissionForUpdate } from "@/lib/locks/submission";

const CLAIM_TTL_SECONDS = 60;
const RECEIPT_TTL_SECONDS = 86_400;
const DELETE_CLAIM = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
  end
  return 0
`;
const SAVE_RECEIPT = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
  end
  return false
`;

async function redisCommand<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (cause) {
    throw new ApiError("SERVICE_NOT_READY", {
      message: "Dịch vụ chống gửi trùng tạm thời không khả dụng.",
      hint: "Thử nộp lại với cùng Idempotency-Key.",
      cause,
    });
  }
}

export async function reserveSubmissionAttempt(
  redis: () => {
    get(key: string): Promise<string | null>;
    set(
      key: string,
      value: string,
      expiry: "EX",
      seconds: number,
      condition: "NX",
    ): Promise<"OK" | null>;
    eval(script: string, count: 1, ...args: string[]): Promise<unknown>;
  },
  prisma: PrismaClient,
  submissionId: string,
  userId: string,
  idempotencyKey: string,
) {
  const key = `idem:${userId}:POST:/api/v1/submissions/${submissionId}/submit:${idempotencyKey.toLowerCase()}`;
  const claim = `IN_PROGRESS:${randomUUID()}`;
  const release = (value: string) => redisCommand(() => redis().eval(DELETE_CLAIM, 1, key, value));
  const reserve = async () => {
    try {
      return await redisCommand(() => redis().set(key, claim, "EX", CLAIM_TTL_SECONDS, "NX"));
    } catch (error) {
      // SET may have succeeded before its response was lost. Only release our own claim.
      await release(claim).catch(() => undefined);
      throw error;
    }
  };

  if ((await reserve()) !== "OK") {
    const receipt = await redisCommand(() => redis().get(key));
    if (receipt?.startsWith("OFFICIAL:")) {
      const version = await prisma.$transaction(async (tx) => {
        // A receipt can become visible before commit. Wait for commit or rollback before replaying it.
        await lockSubmissionForUpdate(tx, submissionId);
        return tx.submissionVersion.findFirst({
          where: {
            id: receipt.slice("OFFICIAL:".length),
            submissionId,
            source: "OFFICIAL",
            createdById: userId,
          },
          select: { versionNo: true, createdAt: true },
        });
      });
      if (version !== null) {
        return {
          replay: {
            status: "SUBMITTED" as const,
            submittedVersion: version.versionNo,
            submittedAt: version.createdAt.toISOString(),
          },
        };
      }
      await release(receipt);
    }
    if ((receipt !== null && !receipt.startsWith("OFFICIAL:")) || (await reserve()) !== "OK") {
      throw new ApiError("CONFLICT", {
        message: "Yêu cầu nộp cùng Idempotency-Key đang được xử lý.",
        hint: "Chờ rồi thử lại với cùng Idempotency-Key.",
      });
    }
  }

  return {
    replay: null,
    release: () => release(claim),
    async record(versionId: string) {
      const saved = await redisCommand(() =>
        redis().eval(
          SAVE_RECEIPT,
          1,
          key,
          claim,
          `OFFICIAL:${versionId}`,
          String(RECEIPT_TTL_SECONDS),
        ),
      );
      if (saved !== "OK") {
        throw new ApiError("SERVICE_NOT_READY", {
          hint: "Thử nộp lại với cùng Idempotency-Key.",
        });
      }
    },
  };
}
