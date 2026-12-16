import {
  ApiError,
  STUDENT_SYSTEM_ROLE,
  hasValidStudentIdentity,
  sessionState,
  type FieldIssue,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";
import { z } from "zod";

import { authorizedApiRoute, type ApiRequestInput } from "@/lib/api/route";
import { activeAccountError, requireAccess, requireSession } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";
import { lockUserIdentityForUpdate } from "@/lib/teams/lock";

import type { ResearchDeps } from "./deps";
import { createResearchProjectEndpoint, updateResearchProjectEndpoint } from "./endpoints";

type DraftPatch = ApiRequestInput<typeof updateResearchProjectEndpoint>["body"];

export function createDraftRoute(deps: ResearchDeps) {
  return authorizedApiRoute(createResearchProjectEndpoint, async (request) => {
    const prisma = deps.prisma();
    const { session } = await requireAccess(
      prisma,
      request,
      deps.now(),
      { scope: "system", systemRoles: [STUDENT_SYSTEM_ROLE] },
      { requireActive: true },
    );
    if (!hasValidStudentIdentity(session.user)) throw new ApiError("STUDENT_IDENTITY_REQUIRED");

    return async ({ body }) => {
      const created = await writeDraft(prisma, deps, session, undefined, (tx) =>
        tx.researchProject.create({
          data: { ...body, leadId: session.userId },
          select: { id: true, status: true },
        }),
      );
      return Response.json(created, { status: 201 });
    };
  });
}

const draftSelect = {
  id: true,
  status: true,
  leadId: true,
  title: true,
  summary: true,
  question: true,
  objective: true,
  method: true,
  advisorId: true,
  unitId: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ResearchProjectSelect;

export function updateDraftRoute(deps: ResearchDeps) {
  return authorizedApiRoute(updateResearchProjectEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id } = await readParams();
    if (session.user.systemRole !== STUDENT_SYSTEM_ROLE || !hasValidStudentIdentity(session.user)) {
      throw new ApiError("NOT_FOUND");
    }
    const scope = { id, leadId: session.userId };
    const project = await prisma.researchProject.findUnique({ where: scope, select: { id: true } });
    if (!project) throw new ApiError("NOT_FOUND");

    return async ({ body }) => {
      const saved = await writeDraft(prisma, deps, session, { id, body }, async (tx) => {
        const [updated] = await tx.researchProject.updateManyAndReturn({
          where: { ...scope, status: "DRAFT" },
          data: { ...body, updatedAt: deps.now() },
          select: draftSelect,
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
  });
}

type ProjectEdit = { id: string; body: DraftPatch };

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
// PATCH có tối đa 5 khóa (danh tính, đề tài, 2 người dùng, đơn vị).
const DRAFT_TRANSACTION = { maxWait: 5_000, timeout: 20_000 } as const;

async function writeDraft<T>(
  prisma: PrismaClient,
  deps: ResearchDeps,
  session: ActiveSession,
  patch: ProjectEdit | undefined,
  write: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  let lastLockError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    let writeStarted = false;
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('lock_timeout', ${deps.lockTimeoutMs + "ms"}, true)`;
        await lockDraftWrite(tx, session, deps.now, patch);
        writeStarted = true;
        const result = await write(tx);
        // Không khóa phiên khi touchSession gia hạn. Nếu đăng xuất hoặc hết hạn
        // trong lúc ghi, hủy luôn thay đổi trước khi commit.
        await assertSession(tx, session, deps.now);
        return result;
      }, DRAFT_TRANSACTION);
    } catch (error) {
      // P2028 bao gồm cả lỗi mở giao dịch lẫn lỗi hết hạn. Không tự phát lại.
      if (error instanceof Error && "code" in error && error.code === "P2028") {
        throw new ApiError("SERVICE_NOT_READY", {
          message: "Giao dịch lưu thuyết minh quá hạn.",
          hint: "Kiểm tra lại hồ sơ trước khi thử lưu lần nữa.",
          cause: error,
        });
      }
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
  | "anonRestrictedUntil"
  | "anonymizedAt"
  | "universityId"
  | "verificationStatus"
  | "studentCode"
>;

async function assertSession(
  tx: Prisma.TransactionClient,
  session: ActiveSession,
  now: () => Date,
) {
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
  if (!current || sessionState(current, checkedAt) !== "ACTIVE")
    throw new ApiError("UNAUTHENTICATED");
  return checkedAt;
}

/**
 * T-155 và các bước NCKH dùng cùng thứ tự: advisory lock danh tính chủ nhiệm
 * (như lockAccount) → đề tài → users theo UUID → đơn vị. Lấy khóa đề tài
 * trước để không giữ GVHD và đơn vị trong lúc chờ người khác gửi hồ sơ.
 * FOR SHARE bảo vệ cả thay đổi trạng thái trực tiếp, không qua advisory lock.
 */
async function lockDraftWrite(
  tx: Prisma.TransactionClient,
  session: ActiveSession,
  now: () => Date,
  patch?: ProjectEdit,
) {
  await lockUserIdentityForUpdate(tx, session.userId);
  const [project] = patch
    ? await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM research_projects WHERE id = ${patch.id}::uuid AND lead_id = ${session.userId}::uuid
    FOR NO KEY UPDATE`
    : [];
  const { advisorId, unitId } = patch?.body ?? {};
  const users = await tx.$queryRaw<DraftUser[]>`
    SELECT id, system_role AS "systemRole", account_status AS "accountStatus",
           anon_restricted_until AS "anonRestrictedUntil", anonymized_at AS "anonymizedAt", university_id AS "universityId",
           verification_status AS "verificationStatus", student_code AS "studentCode"
    FROM users WHERE id IN (${session.userId}::uuid, ${advisorId ?? null}::uuid)
    ORDER BY id FOR SHARE`;
  const [unit] = unitId
    ? await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM organizer_units WHERE id = ${unitId}::uuid AND status = 'APPROVED' FOR SHARE`
    : [];
  const checkedAt = await assertSession(tx, session, now);
  const lead = users.find((user) => user.id === session.userId);
  assertWriteAccess(lead, patch !== undefined, checkedAt);
  if (!patch) return;
  if (!project) throw new ApiError("NOT_FOUND");
  const advisor = users.find((user) => user.id === advisorId?.toLowerCase());
  validateReferences(patch.body, advisor, unit !== undefined, checkedAt);
}

function assertWriteAccess(lead: DraftUser | undefined, editing: boolean, now: Date) {
  if (!lead || lead.anonymizedAt !== null) throw new ApiError("UNAUTHENTICATED");
  const error = activeAccountError(lead, now);
  if (error) throw new ApiError(error);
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
  now: Date,
) {
  const fields: FieldIssue[] = [];
  if (
    advisorId &&
    (advisor?.systemRole !== "STAFF" ||
      activeAccountError(advisor, now) ||
      advisor.anonymizedAt !== null)
  ) {
    fields.push({
      location: "body",
      field: "advisorId",
      message: "Chọn giảng viên đang hoạt động.",
    });
  }
  if (unitId && !unitApproved) {
    fields.push({ location: "body", field: "unitId", message: "Chọn đơn vị đã phê duyệt." });
  }
  if (fields.length) throw new ApiError("VALIDATION_ERROR", { details: { fields } });
}
