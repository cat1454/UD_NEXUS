// Hạ tầng giao dịch, khóa và kiểm tra lại phiên/tài khoản dùng chung cho các route NCKH (T-153, T-155, T-156).
import {
  ApiError,
  STUDENT_SYSTEM_ROLE,
  hasValidStudentIdentity,
  sessionState,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";
import { z } from "zod";

import { activeAccountError } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";

import type { ResearchDeps } from "./deps";

// P2010 bao gồm mọi lỗi truy vấn raw. Chỉ thử lại khi PostgreSQL báo
// hết thời gian chờ khóa (55P03) hoặc hủy giao dịch vì deadlock (40P01).
const lockCode = z.enum(["55P03", "40P01"]);
const retryableLockError = z.object({
  code: z.literal("P2010"),
  meta: z.union([
    z.object({ code: lockCode }),
    z.object({ driverAdapterError: z.object({ cause: z.object({ originalCode: lockCode }) }) }),
  ]),
});

// maxWait giới hạn thời gian mở giao dịch, lock_timeout giới hạn mỗi lần chờ khóa.
const RESEARCH_TRANSACTION = { maxWait: 5_000, timeout: 20_000 } as const;

export type ResearchLockedUser = Pick<
  ActiveSession["user"],
  | "id"
  | "systemRole"
  | "accountStatus"
  | "anonRestrictedUntil"
  | "anonymizedAt"
  | "universityId"
  | "verificationStatus"
  | "studentCode"
>;

export async function assertSession(
  tx: Prisma.TransactionClient,
  session: ActiveSession,
  now: () => Date,
): Promise<Date> {
  const current = await tx.authSession.findUnique({
    where: {
      id: session.id,
      userId: session.userId,
      tokenHash: session.tokenHash,
      csrfSecretHash: session.csrfSecretHash,
    },
    select: { expiresAt: true, absoluteExpiresAt: true, revokedAt: true },
  });
  const checkedAt = now();
  if (!current || sessionState(current, checkedAt) !== "ACTIVE") {
    throw new ApiError("UNAUTHENTICATED");
  }
  return checkedAt;
}

export function assertLeadWriteAccess(
  lead: ResearchLockedUser | undefined,
  scopedToProject: boolean,
  now: Date,
): void {
  if (!lead || lead.anonymizedAt !== null) throw new ApiError("UNAUTHENTICATED");
  const error = activeAccountError(lead, now);
  if (error) throw new ApiError(error);
  if (lead.systemRole !== STUDENT_SYSTEM_ROLE) {
    throw new ApiError(scopedToProject ? "NOT_FOUND" : "FORBIDDEN");
  }
  if (!hasValidStudentIdentity(lead)) {
    throw new ApiError(scopedToProject ? "NOT_FOUND" : "STUDENT_IDENTITY_REQUIRED");
  }
}

export function isEligibleAdvisorAccount(
  user:
    | Pick<
        ResearchLockedUser,
        "systemRole" | "accountStatus" | "anonRestrictedUntil" | "anonymizedAt"
      >
    | undefined,
  now: Date,
): boolean {
  return (
    user !== undefined &&
    user.systemRole === "STAFF" &&
    user.anonymizedAt === null &&
    activeAccountError(user, now) === null
  );
}

export interface ResearchTransactionMessages {
  readonly timeoutMessage: string;
  readonly timeoutHint: string;
  readonly busyMessage: string;
  readonly busyHint: string;
}

/**
 * Thực thi giao dịch NCKH có `lock_timeout`, thử lại tối đa 1 lần khi gặp `55P03`/`40P01`
 * trước khi ghi, ánh xạ `P2028` sang `503 SERVICE_NOT_READY`, và kiểm lại phiên trước khi commit.
 */
export async function runResearchTransaction<T>(
  prisma: PrismaClient,
  deps: ResearchDeps,
  session: ActiveSession,
  messages: ResearchTransactionMessages,
  execute: (tx: Prisma.TransactionClient, markWriteStarted: () => void) => Promise<T>,
): Promise<T> {
  let lastLockError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    let writeStarted = false;
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('lock_timeout', ${deps.lockTimeoutMs + "ms"}, true)`;
        const result = await execute(tx, () => {
          writeStarted = true;
        });
        // Không khóa phiên khi touchSession gia hạn. Nếu đăng xuất hoặc hết hạn
        // trong lúc ghi, hủy luôn thay đổi trước khi commit.
        await assertSession(tx, session, deps.now);
        return result;
      }, RESEARCH_TRANSACTION);
    } catch (error) {
      // P2028 bao gồm cả lỗi mở giao dịch lẫn lỗi hết hạn. Không tự phát lại.
      if (error instanceof Error && "code" in error && error.code === "P2028") {
        throw new ApiError("SERVICE_NOT_READY", {
          message: messages.timeoutMessage,
          hint: messages.timeoutHint,
          cause: error,
        });
      }
      // Chỉ thử lại sau khi $transaction đã rollback lỗi lấy khóa, trước bất kỳ lệnh ghi nào.
      if (writeStarted || !retryableLockError.safeParse(error).success) throw error;
      lastLockError = error;
    }
  }
  throw new ApiError("SERVICE_NOT_READY", {
    message: messages.busyMessage,
    hint: messages.busyHint,
    cause: lastLockError,
  });
}
