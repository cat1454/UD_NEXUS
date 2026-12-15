import {
  ApiError,
  STUDENT_SYSTEM_ROLE,
  hasValidStudentIdentity,
  sessionState,
  type FieldIssue,
  type SessionTimesSnapshot,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";
import { z } from "zod";

import type { ApiHandler, ApiRequestInput } from "@/lib/api/route";
import { requireAccess, requireSession } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";

import type { createResearchProjectEndpoint, updateResearchProjectEndpoint } from "./endpoints";

type DraftPatch = ApiRequestInput<typeof updateResearchProjectEndpoint>["body"];

export async function authorizeCreate(
  prisma: PrismaClient,
  request: Request,
): Promise<ApiHandler<typeof createResearchProjectEndpoint>> {
  const { session } = await requireAccess(
    prisma,
    request,
    new Date(),
    { scope: "system", systemRoles: [STUDENT_SYSTEM_ROLE] },
    { requireActive: true },
  );
  if (!hasValidStudentIdentity(session.user)) throw new ApiError("STUDENT_IDENTITY_REQUIRED");

  return async ({ body }) => {
    const created = await writeDraft(prisma, session, undefined, (tx) =>
      tx.researchProject.create({
        data: { ...body, leadId: session.userId },
        select: { id: true, status: true },
      }),
    );
    return Response.json(created, { status: 201 });
  };
}

export async function authorizeUpdate(
  prisma: PrismaClient,
  request: Request,
  readParams: () => Promise<ApiRequestInput<typeof updateResearchProjectEndpoint>["params"]>,
): Promise<ApiHandler<typeof updateResearchProjectEndpoint>> {
  const session = await requireSession(prisma, request, new Date(), { requireActive: true });
  const { id } = await readParams();
  if (session.user.systemRole !== STUDENT_SYSTEM_ROLE || !hasValidStudentIdentity(session.user)) {
    throw new ApiError("NOT_FOUND");
  }
  const scope = { id, leadId: session.userId };
  const project = await prisma.researchProject.findUnique({ where: scope, select: { id: true } });
  if (!project) throw new ApiError("NOT_FOUND");

  return async ({ body }) => {
    const saved = await writeDraft(prisma, session, { id, body }, async (tx) => {
      const [updated] = await tx.researchProject.updateManyAndReturn({
        where: { ...scope, status: "DRAFT" },
        data: { ...body, updatedAt: new Date() },
      });
      if (!updated) {
        throw new ApiError("CONFLICT", {
          message: "Đề tài không còn ở trạng thái bản nháp.",
          hint: "Tải lại đề tài. Chỉ sửa được khi hồ sơ ở trạng thái DRAFT.",
        });
      }
      return updated;
    });
    return Response.json(saved);
  };
}

type ProjectEdit = { id: string; body: DraftPatch };

// P2010 bao gồm mọi lỗi truy vấn raw. Chỉ thử lại khi PostgreSQL báo
// hết thời gian chờ khóa (55P03) hoặc hủy giao dịch vì deadlock (40P01).
const retryableLockError = z.object({
  code: z.literal("P2010"),
  meta: z.object({
    driverAdapterError: z.object({ cause: z.object({ originalCode: z.enum(["55P03", "40P01"]) }) }),
  }),
});

// lock_timeout áp cho từng lần chờ. PATCH có tối đa 5 dòng cần khóa, cộng thời gian truy vấn.
const DRAFT_TRANSACTION = { timeout: 20_000 } as const;

async function writeDraft<T>(
  prisma: PrismaClient,
  session: ActiveSession,
  patch: ProjectEdit | undefined,
  write: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  let lastLockError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    let writeStarted = false;
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL lock_timeout = '3500ms'`;
        await lockDraftWrite(tx, session, patch);
        writeStarted = true;
        return write(tx);
      }, DRAFT_TRANSACTION);
    } catch (error) {
      // Chỉ thử lại sau khi $transaction đã rollback lỗi lấy khóa, trước bất kỳ lệnh ghi nào.
      // Không phát lại POST nếu đã bắt đầu INSERT hoặc không rõ kết quả COMMIT.
      if (writeStarted || !retryableLockError.safeParse(error).success) throw error;
      lastLockError = error;
    }
  }
  throw new ApiError("SERVICE_NOT_READY", {
    message: "Hồ sơ đang được xử lý bởi giao dịch khác.",
    hint: "Chờ vài giây rồi thử lưu lại.",
    cause: lastLockError,
  });
}

type DraftUser = Pick<
  ActiveSession["user"],
  | "id"
  | "systemRole"
  | "accountStatus"
  | "anonymizedAt"
  | "universityId"
  | "verificationStatus"
  | "studentCode"
>;

/**
 * T-155 và các bước NCKH tiếp theo cần giữ thứ tự này, kể cả khi chỉ khóa một phần.
 * Cùng thứ tự với lockAccount: users (theo UUID, kể cả GVHD) → auth_sessions
 * → organizer_units → research_projects. FOR SHARE chặn cả thay đổi không đụng khóa chính.
 * Chỉ mở giao dịch sau khi đọc body. Kiểm hạn phiên sau mọi lần chờ khóa.
 */
async function lockDraftWrite(
  tx: Prisma.TransactionClient,
  session: ActiveSession,
  patch?: ProjectEdit,
) {
  const { advisorId, unitId } = patch?.body ?? {};
  const users = await tx.$queryRaw<DraftUser[]>`
    SELECT id, system_role AS "systemRole", account_status AS "accountStatus",
           anonymized_at AS "anonymizedAt", university_id AS "universityId",
           verification_status AS "verificationStatus", student_code AS "studentCode"
    FROM users WHERE id IN (${session.userId}::uuid, ${advisorId ?? null}::uuid)
    ORDER BY id FOR SHARE`;
  const [current] = await tx.$queryRaw<SessionTimesSnapshot[]>`
    SELECT expires_at AS "expiresAt", absolute_expires_at AS "absoluteExpiresAt", revoked_at AS "revokedAt"
    FROM auth_sessions WHERE id = ${session.id}::uuid AND user_id = ${session.userId}::uuid
      AND token_hash = ${session.tokenHash} AND csrf_secret_hash = ${session.csrfSecretHash}
    FOR SHARE`;
  const [unit] = unitId
    ? await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM organizer_units WHERE id = ${unitId}::uuid AND status = 'APPROVED' FOR SHARE`
    : [];
  const [project] = patch
    ? await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM research_projects WHERE id = ${patch.id}::uuid AND lead_id = ${session.userId}::uuid
    FOR NO KEY UPDATE`
    : [];

  const lead = users.find((user) => user.id === session.userId);
  assertWriteAccess(current, lead, patch !== undefined);
  if (!patch) return;
  if (!project) throw new ApiError("NOT_FOUND");
  const advisor = users.find((user) => user.id === advisorId?.toLowerCase());
  validateReferences(patch.body, advisor, unit !== undefined);
}

function assertWriteAccess(
  current: SessionTimesSnapshot | undefined,
  lead: DraftUser | undefined,
  editing: boolean,
) {
  if (
    !current ||
    sessionState(current, new Date()) !== "ACTIVE" ||
    !lead ||
    lead.anonymizedAt !== null
  ) {
    throw new ApiError("UNAUTHENTICATED");
  }
  if (lead.accountStatus !== "ACTIVE") {
    throw new ApiError(lead.accountStatus === "SUSPENDED" ? "ACCOUNT_SUSPENDED" : "FORBIDDEN");
  }
  if (lead.systemRole !== STUDENT_SYSTEM_ROLE) {
    throw new ApiError(editing ? "NOT_FOUND" : "FORBIDDEN");
  }
  if (!hasValidStudentIdentity(lead)) {
    throw new ApiError(editing ? "NOT_FOUND" : "STUDENT_IDENTITY_REQUIRED");
  }
}

// Chỉ kiểm lựa chọn được gửi lên. Việc bắt buộc chọn đủ cả hai thuộc API-139.
function validateReferences(
  { advisorId, unitId }: DraftPatch,
  advisor: DraftUser | undefined,
  unitApproved: boolean,
) {
  const fields: FieldIssue[] = [];
  if (advisorId) {
    if (
      advisor?.systemRole !== "STAFF" ||
      advisor.accountStatus !== "ACTIVE" ||
      advisor.anonymizedAt !== null
    ) {
      fields.push({
        location: "body",
        field: "advisorId",
        message: "Chọn giảng viên đang hoạt động.",
      });
    }
  }
  if (unitId && !unitApproved) {
    fields.push({ location: "body", field: "unitId", message: "Chọn đơn vị đã phê duyệt." });
  }
  if (fields.length) throw new ApiError("VALIDATION_ERROR", { details: { fields } });
}
