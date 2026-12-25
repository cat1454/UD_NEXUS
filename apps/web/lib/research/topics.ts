// Đề tài gợi ý: giảng viên đăng, sinh viên ứng tuyển, giảng viên nhận hoặc từ chối (ADR-58).
// API-208 đến API-214. Thứ tự khóa khi ghi: danh tính người dùng theo UUID → đề tài gợi ý → users.
import {
  ApiError,
  RESEARCH_TOPIC_CLOSED_REASONS,
  STUDENT_SYSTEM_ROLE,
  buildResearchTopicEvent,
  hasValidStudentIdentity,
  pageMeta,
  toSkipTake,
} from "@ud-nexus/core";
import { enqueueEvent, type Prisma } from "@ud-nexus/db";

import { authorizedApiRoute } from "@/lib/api/route";
import { requireAccess, requireSession } from "@/lib/auth/guard";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";

import type { ResearchDeps } from "./deps";
import { eligibleAdvisorWhere } from "./lookups";
import {
  applyToTopicEndpoint,
  createResearchTopicEndpoint,
  decideTopicApplicationEndpoint,
  listResearchTopicsEndpoint,
  listTopicApplicationsEndpoint,
  updateResearchTopicEndpoint,
  withdrawTopicApplicationEndpoint,
  type ResearchTopicApplicationItem,
  type ResearchTopicItem,
  type ResearchTopicScope,
} from "./topics-endpoints";
import {
  assertLeadWriteAccess,
  assertSession,
  isEligibleAdvisorAccount,
  runResearchTransaction,
  type ResearchLockedUser,
} from "./tx";
import { isAdvisorFull } from "./workflow";

type Tx = Prisma.TransactionClient;

const TX_MESSAGES = {
  timeoutMessage: "Giao dịch đề tài gợi ý quá hạn.",
  timeoutHint: "Tải lại trang để xem trạng thái trước khi thử lại.",
  busyMessage: "Đề tài gợi ý đang được xử lý bởi giao dịch khác.",
  busyHint: "Chờ vài giây rồi thử lại.",
} as const;

const NOT_WITHDRAWN = { status: { not: "WITHDRAWN" } };

interface LockedTopic {
  id: string;
  advisorId: string;
  title: string;
  summary: string;
  status: string;
}

async function lockTopic(tx: Tx, id: string): Promise<LockedTopic | undefined> {
  const [topic] = await tx.$queryRaw<LockedTopic[]>`
    SELECT id, advisor_id AS "advisorId", title, summary, status
    FROM research_topics WHERE id = ${id}::uuid FOR UPDATE`;
  return topic;
}

async function lockUsers(tx: Tx, ids: readonly string[]): Promise<ResearchLockedUser[]> {
  return tx.$queryRaw<ResearchLockedUser[]>`
    SELECT id, system_role AS "systemRole", account_status AS "accountStatus",
           anon_restricted_until AS "anonRestrictedUntil", anonymized_at AS "anonymizedAt",
           university_id AS "universityId", verification_status AS "verificationStatus",
           student_code AS "studentCode"
    FROM users WHERE id = ANY(${[...ids]}::uuid[]) ORDER BY id FOR SHARE`;
}

function topicClosedError(): ApiError {
  return new ApiError("CONFLICT", {
    message: "Đề tài gợi ý này đã đóng.",
    hint: "Tải lại danh sách để xem các đề tài đang mở.",
  });
}

function applicationDecidedError(): ApiError {
  return new ApiError("CONFLICT", {
    message: "Đơn này đã được trả lời hoặc đã rút.",
    hint: "Tải lại trang để xem kết quả mới nhất.",
  });
}

function scopeWhere(
  scope: ResearchTopicScope,
  userId: string,
  now: Date,
): Prisma.ResearchTopicWhereInput {
  if (scope === "mine") return { advisorId: userId };
  if (scope === "applied") {
    return { applications: { some: { applicantId: userId, ...NOT_WITHDRAWN } } };
  }
  return { status: "OPEN", advisor: eligibleAdvisorWhere(now) };
}

export function listResearchTopicsRoute(deps: ResearchDeps) {
  return authorizedApiRoute(listResearchTopicsEndpoint, async (request) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const { userId } = await requireSession(prisma, request, now, { requireActive: true });

    return async ({ query }) => {
      const contains = query.q ? { contains: query.q, mode: "insensitive" as const } : undefined;
      const where: Prisma.ResearchTopicWhereInput = {
        AND: [
          scopeWhere(query.scope, userId, now),
          contains
            ? {
                OR: [
                  { title: contains },
                  { summary: contains },
                  { advisor: { fullName: contains } },
                ],
              }
            : {},
        ],
      };
      const [rows, total] = await Promise.all([
        prisma.researchTopic.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          ...toSkipTake(query),
          select: {
            id: true,
            title: true,
            summary: true,
            status: true,
            advisorId: true,
            createdAt: true,
            advisor: { select: { fullName: true, university: { select: { name: true } } } },
            applications: {
              where: { applicantId: userId, ...NOT_WITHDRAWN },
              take: 1,
              select: { id: true, status: true, decisionReason: true, projectId: true },
            },
            _count: { select: { applications: { where: { status: "PENDING" } } } },
          },
        }),
        prisma.researchTopic.count({ where }),
      ]);
      const data = rows.map((row) => ({
        id: row.id,
        title: row.title,
        summary: row.summary,
        status: row.status as ResearchTopicItem["status"],
        advisorName: row.advisor.fullName,
        universityName: row.advisor.university?.name ?? null,
        createdAt: row.createdAt.toISOString(),
        myApplication: (row.applications[0] ?? null) as ResearchTopicItem["myApplication"],
        pendingCount: row.advisorId === userId ? row._count.applications : null,
      }));
      return Response.json({ data, meta: pageMeta(query, total) });
    };
  });
}

export function createResearchTopicRoute(deps: ResearchDeps) {
  return authorizedApiRoute(createResearchTopicEndpoint, async (request) => {
    const prisma = deps.prisma();
    const { session } = await requireAccess(
      prisma,
      request,
      deps.now(),
      { scope: "system", systemRoles: ["STAFF"] },
      { requireActive: true },
    );
    return async ({ body }) => {
      const created = await runResearchTransaction(
        prisma,
        deps,
        session,
        TX_MESSAGES,
        async (tx, markWriteStarted) => {
          const [advisor] = await lockUsers(tx, [session.userId]);
          const now = await assertSession(tx, session, deps.now);
          if (!isEligibleAdvisorAccount(advisor, now)) throw new ApiError("FORBIDDEN");
          markWriteStarted();
          return tx.researchTopic.create({
            data: { ...body, advisorId: session.userId, createdAt: now, updatedAt: now },
            select: { id: true, status: true },
          });
        },
      );
      return Response.json(created, { status: 201 });
    };
  });
}

/** Từ chối mọi đơn còn chờ của đề tài vừa đóng và báo từng người. Gọi khi đang giữ khóa đề tài. */
async function declinePending(
  tx: Tx,
  topic: LockedTopic,
  input: { readonly reason: string; readonly now: Date; readonly correlationId: string },
): Promise<void> {
  const declined = await tx.researchTopicApplication.updateManyAndReturn({
    where: { topicId: topic.id, status: "PENDING" },
    data: { status: "DECLINED", decisionReason: input.reason, decidedAt: input.now },
    select: { id: true, applicantId: true },
  });
  for (const application of declined) {
    await enqueueEvent(tx, {
      ...buildResearchTopicEvent({
        kind: "DECLINED",
        topicId: topic.id,
        topicTitle: topic.title,
        applicationId: application.id,
        recipientId: application.applicantId,
      }),
      correlationId: input.correlationId,
    });
  }
}

export function updateResearchTopicRoute(deps: ResearchDeps) {
  return authorizedApiRoute(updateResearchTopicEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id } = await readParams();
    await assertTopicOwner(deps, session, id);

    return async ({ body, correlationId }) => {
      const saved = await runResearchTransaction(
        prisma,
        deps,
        session,
        TX_MESSAGES,
        async (tx, markWriteStarted) => {
          const topic = await lockTopic(tx, id);
          const [advisor] = await lockUsers(tx, [session.userId]);
          const now = await assertSession(tx, session, deps.now);
          if (topic?.advisorId !== session.userId || !isEligibleAdvisorAccount(advisor, now)) {
            throw new ApiError("NOT_FOUND");
          }
          if (topic.status !== "OPEN") throw topicClosedError();
          markWriteStarted();
          if (body.status === "CLOSED") {
            const reason = RESEARCH_TOPIC_CLOSED_REASONS.CLOSED;
            await declinePending(tx, topic, { reason, now, correlationId });
          }
          return tx.researchTopic.update({
            where: { id },
            data: { ...body, updatedAt: now },
            select: { id: true, status: true },
          });
        },
      );
      return Response.json(saved);
    };
  });
}

async function assertTopicOwner(
  deps: ResearchDeps,
  session: { readonly userId: string; readonly user: { readonly systemRole: string } },
  id: string,
): Promise<void> {
  // Người ngoài nhận 404, không biết đề tài của ai có bao nhiêu đơn.
  const topic =
    session.user.systemRole === "STAFF"
      ? await deps.prisma().researchTopic.findFirst({
          where: { id, advisorId: session.userId },
          select: { id: true },
        })
      : null;
  if (topic === null) throw new ApiError("NOT_FOUND");
}

export function listTopicApplicationsRoute(deps: ResearchDeps) {
  return authorizedApiRoute(listTopicApplicationsEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id } = await readParams();
    await assertTopicOwner(deps, session, id);

    return async ({ query }) => {
      const where = { topicId: id, ...NOT_WITHDRAWN };
      const [rows, total] = await Promise.all([
        prisma.researchTopicApplication.findMany({
          where,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          ...toSkipTake(query),
          select: {
            id: true,
            status: true,
            message: true,
            decisionReason: true,
            createdAt: true,
            applicant: { select: { fullName: true, university: { select: { name: true } } } },
          },
        }),
        prisma.researchTopicApplication.count({ where }),
      ]);
      const data = rows.map(({ applicant, ...row }) => ({
        ...row,
        status: row.status as ResearchTopicApplicationItem["status"],
        applicantName: applicant.fullName,
        universityName: applicant.university?.name ?? null,
        createdAt: row.createdAt.toISOString(),
      }));
      return Response.json({ data, meta: pageMeta(query, total) });
    };
  });
}

export function applyToTopicRoute(deps: ResearchDeps) {
  return authorizedApiRoute(applyToTopicEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const { session } = await requireAccess(
      prisma,
      request,
      deps.now(),
      { scope: "system", systemRoles: [STUDENT_SYSTEM_ROLE] },
      { requireActive: true },
    );
    if (!hasValidStudentIdentity(session.user)) throw new ApiError("STUDENT_IDENTITY_REQUIRED");
    const { id } = await readParams();

    return async ({ body, correlationId }) => {
      const created = await runResearchTransaction(
        prisma,
        deps,
        session,
        TX_MESSAGES,
        async (tx, markWriteStarted) => {
          await lockUserIdentityForUpdate(tx, session.userId);
          const topic = await lockTopic(tx, id);
          const users = await lockUsers(tx, [session.userId, ...(topic ? [topic.advisorId] : [])]);
          const now = await assertSession(tx, session, deps.now);
          assertLeadWriteAccess(
            users.find((user) => user.id === session.userId),
            false,
            now,
          );
          if (!topic) throw new ApiError("NOT_FOUND");
          const advisor = users.find((user) => user.id === topic.advisorId);
          if (topic.status !== "OPEN" || !isEligibleAdvisorAccount(advisor, now)) {
            throw topicClosedError();
          }
          const existing = await tx.researchTopicApplication.findFirst({
            where: { topicId: id, applicantId: session.userId, ...NOT_WITHDRAWN },
            select: { status: true },
          });
          if (existing !== null) {
            throw new ApiError("CONFLICT", {
              message:
                existing.status === "DECLINED"
                  ? "Giảng viên đã từ chối đơn của bạn ở đề tài này."
                  : "Bạn đã ứng tuyển đề tài này.",
              hint: "Xem kết quả ở mục Đã ứng tuyển, hoặc chọn một đề tài khác.",
            });
          }
          markWriteStarted();
          const application = await tx.researchTopicApplication.create({
            data: {
              topicId: id,
              applicantId: session.userId,
              message: body.message,
              createdAt: now,
            },
            select: { id: true, status: true },
          });
          await enqueueEvent(tx, {
            ...buildResearchTopicEvent({
              kind: "APPLIED",
              topicId: id,
              topicTitle: topic.title,
              applicationId: application.id,
              recipientId: topic.advisorId,
            }),
            correlationId,
          });
          return application;
        },
      );
      return Response.json(created, { status: 201 });
    };
  });
}

export function decideTopicApplicationRoute(deps: ResearchDeps) {
  return authorizedApiRoute(decideTopicApplicationEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id, applicationId } = await readParams();
    await assertTopicOwner(deps, session, id);
    const found = await prisma.researchTopicApplication.findFirst({
      where: { id: applicationId, topicId: id },
      select: { applicantId: true },
    });
    if (found === null) throw new ApiError("NOT_FOUND");
    const { applicantId } = found;

    return async ({ body, correlationId }) => {
      const decided = await runResearchTransaction(
        prisma,
        deps,
        session,
        TX_MESSAGES,
        async (tx, markWriteStarted) => {
          for (const userId of [session.userId, applicantId].sort()) {
            await lockUserIdentityForUpdate(tx, userId);
          }
          const topic = await lockTopic(tx, id);
          const users = await lockUsers(tx, [session.userId, applicantId]);
          const now = await assertSession(tx, session, deps.now);
          const advisor = users.find((user) => user.id === session.userId);
          if (topic?.advisorId !== session.userId || !isEligibleAdvisorAccount(advisor, now)) {
            throw new ApiError("NOT_FOUND");
          }
          const application = await tx.researchTopicApplication.findUniqueOrThrow({
            where: { id: applicationId },
            select: { status: true },
          });
          if (application.status !== "PENDING") throw applicationDecidedError();

          const decisionReason = body.reason || null;
          const event = {
            topicId: id,
            topicTitle: topic.title,
            applicationId,
            recipientId: applicantId,
          };
          if (!body.accept) {
            markWriteStarted();
            await tx.researchTopicApplication.update({
              where: { id: applicationId },
              data: { status: "DECLINED", decisionReason, decidedAt: now },
            });
            await enqueueEvent(tx, {
              ...buildResearchTopicEvent({ ...event, kind: "DECLINED" }),
              correlationId,
            });
            return { id: applicationId, status: "DECLINED", projectId: null };
          }

          const applicant = users.find((user) => user.id === applicantId);
          await assertCanAccept(tx, deps, { advisorId: session.userId, applicant, now });
          markWriteStarted();
          const project = await tx.researchProject.create({
            data: {
              title: topic.title,
              summary: topic.summary,
              leadId: applicantId,
              advisorId: session.userId,
              createdAt: now,
              updatedAt: now,
            },
            select: { id: true },
          });
          await tx.researchTopicApplication.update({
            where: { id: applicationId },
            data: { status: "ACCEPTED", decisionReason, decidedAt: now, projectId: project.id },
          });
          await tx.researchTopic.update({
            where: { id },
            data: { status: "CLOSED", updatedAt: now },
          });
          await enqueueEvent(tx, {
            ...buildResearchTopicEvent({ ...event, kind: "ACCEPTED", projectId: project.id }),
            correlationId,
          });
          const reason = RESEARCH_TOPIC_CLOSED_REASONS.TAKEN;
          await declinePending(tx, topic, { reason, now, correlationId });
          return { id: applicationId, status: "ACCEPTED", projectId: project.id };
        },
      );
      return Response.json(decided);
    };
  });
}

async function assertCanAccept(
  tx: Tx,
  deps: ResearchDeps,
  input: {
    readonly advisorId: string;
    readonly applicant: ResearchLockedUser | undefined;
    readonly now: Date;
  },
): Promise<void> {
  try {
    assertLeadWriteAccess(input.applicant, false, input.now);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    throw new ApiError("CONFLICT", {
      message: "Sinh viên này không còn đủ điều kiện làm chủ nhiệm đề tài.",
      hint: "Từ chối đơn này rồi chọn sinh viên khác.",
      cause: error,
    });
  }
  if (await isAdvisorFull(tx, deps, input.advisorId)) {
    throw new ApiError("CONFLICT", {
      message: `Bạn đang hướng dẫn đủ ${deps.advisorMaxProjects} đề tài nên chưa nhận thêm được.`,
      hint: "Chờ một đề tài nghiệm thu xong rồi nhận, hoặc từ chối để sinh viên tìm đề tài khác.",
    });
  }
}

export function withdrawTopicApplicationRoute(deps: ResearchDeps) {
  return authorizedApiRoute(withdrawTopicApplicationEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id, applicationId } = await readParams();
    const where = { id: applicationId, topicId: id, applicantId: session.userId };
    const found = await prisma.researchTopicApplication.findFirst({ where, select: { id: true } });
    if (found === null) throw new ApiError("NOT_FOUND");

    return async () => {
      await runResearchTransaction(
        prisma,
        deps,
        session,
        TX_MESSAGES,
        async (tx, markWriteStarted) => {
          // Khóa đề tài để không rút giữa lúc giảng viên đang nhận đơn này.
          await lockTopic(tx, id);
          const now = await assertSession(tx, session, deps.now);
          markWriteStarted();
          const { count } = await tx.researchTopicApplication.updateMany({
            where: { ...where, status: "PENDING" },
            data: { status: "WITHDRAWN", decidedAt: now },
          });
          if (count === 0) throw applicationDecidedError();
        },
      );
      return Response.json({ id: applicationId, status: "WITHDRAWN" });
    };
  });
}
