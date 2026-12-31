import { createHash } from "node:crypto";

import {
  ApiError,
  ORGANIZER_MEMBER_ROLES,
  assertAccess,
  assertUnitNotSuspended,
  buildChildCompetitionPublishedEvent,
  pageMeta,
  transitionCompetition,
  toSkipTake,
  type Principal,
  unitUniversity,
} from "@ud-nexus/core";
import {
  appendAuditLog,
  enqueueEvent,
  toAuditCorrelationId,
  type Prisma,
  type PrismaClient,
} from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { unitLogoUrl } from "@/lib/organizer-units/files";
import {
  APPEARANCE_ASSET_COLUMNS,
  COMPETITION_APPEARANCE_SELECT,
  competitionAppearance,
} from "@/lib/competitions/appearance";
import { isAncestorUnitMember } from "@/lib/access/organizer-unit-parent";
import { requirePrincipal } from "@/lib/auth/guard";
import {
  assertCompetitionOrganizer,
  lockCompetitionForOrganizer,
} from "@/lib/access/competition-organizer";
import { isUniqueViolation } from "@/lib/prisma-errors";
import type {
  createOrganizerCompetitionEndpoint,
  listOrganizerCompetitionsEndpoint,
  archiveOrganizerCompetitionEndpoint,
  deleteOrganizerCompetitionEndpoint,
  getOrganizerCompetitionEndpoint,
  publishOrganizerCompetitionEndpoint,
  updateOrganizerCompetitionEndpoint,
} from "./endpoints";
import { assertPublishRequirements } from "./publish-requirements";
import {
  assertScheduleBeforeFirstDeadline,
  replaceDropSchedule,
  scheduledBatches,
} from "./drop-schedule";

export interface OrganizerCompetitionsDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly deleteObject?: (key: string) => Promise<void>;
}

const ITEM_SELECT = {
  id: true,
  slug: true,
  title: true,
  template: true,
  status: true,
  field: true,
  registrationDeadline: true,
  minTeamSize: true,
  maxTeamSize: true,
  minUniversities: true,
  organizerUnit: {
    select: {
      id: true,
      name: true,
      unitType: true,
      logoFileKey: true,
      university: { select: { id: true, code: true, name: true } },
    },
  },
} as const satisfies Prisma.CompetitionSelect;

type SelectedCompetition = Prisma.CompetitionGetPayload<{ select: typeof ITEM_SELECT }>;

function principalWithCurrentUnitRole(
  principal: Principal,
  unitId: string,
  role: string | null,
): Principal {
  const activeRole = ORGANIZER_MEMBER_ROLES.find((candidate) => candidate === role);
  return {
    ...principal,
    grants: {
      ...principal.grants,
      organizerUnits: [
        ...principal.grants.organizerUnits.filter((grant) => grant.organizerUnitId !== unitId),
        ...(activeRole === undefined ? [] : [{ organizerUnitId: unitId, role: activeRole }]),
      ],
    },
  };
}

async function lockUnitForShare(tx: Prisma.TransactionClient, unitId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM organizer_units WHERE id = ${unitId}::uuid FOR SHARE
  `;
  if (rows.length !== 1) throw new ApiError("NOT_FOUND");
}

async function lockMemberForShare(
  tx: Prisma.TransactionClient,
  unitId: string,
  userId: string,
): Promise<string | null> {
  await tx.$queryRaw`
    SELECT user_id FROM organizer_members
    WHERE organizer_unit_id = ${unitId}::uuid AND user_id = ${userId}::uuid
    FOR SHARE
  `;
  const member = await tx.organizerMember.findUnique({
    where: { organizerUnitId_userId: { organizerUnitId: unitId, userId } },
    select: { role: true, revokedAt: true },
  });
  return member?.revokedAt === null ? member.role : null;
}

async function lockUnitForUpdate(tx: Prisma.TransactionClient, unitId: string) {
  const [unit] = await tx.$queryRaw<{ status: string; suspendedAt: Date | null }[]>`
    SELECT status, suspended_at AS "suspendedAt"
    FROM organizer_units WHERE id = ${unitId}::uuid FOR UPDATE`;
  if (unit === undefined) throw new ApiError("NOT_FOUND");
  return unit;
}

async function lockMemberForUpdate(
  tx: Prisma.TransactionClient,
  unitId: string,
  userId: string,
): Promise<string | null> {
  await tx.$queryRaw`
    SELECT user_id FROM organizer_members
    WHERE organizer_unit_id = ${unitId}::uuid AND user_id = ${userId}::uuid
    FOR UPDATE
  `;
  const member = await tx.organizerMember.findUnique({
    where: { organizerUnitId_userId: { organizerUnitId: unitId, userId } },
    select: { role: true, revokedAt: true },
  });
  return member?.revokedAt === null ? member.role : null;
}

function serializeItem(row: SelectedCompetition, nextDropSessionAt: Date | null) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    template: row.template,
    status: row.status,
    field: row.field,
    registrationDeadline: row.registrationDeadline.toISOString(),
    interSchoolRequirement: {
      minTeamSize: row.minTeamSize,
      maxTeamSize: row.maxTeamSize,
      minUniversities: row.minUniversities,
    },
    nextDropSessionAt: nextDropSessionAt?.toISOString() ?? null,
    organizerUnit: {
      id: row.organizerUnit.id,
      name: row.organizerUnit.name,
      unitType: row.organizerUnit.unitType,
      university: unitUniversity(row.organizerUnit.university),
      logoUrl: unitLogoUrl(row.organizerUnit),
    },
  };
}

export function createListOrganizerCompetitionsHandler(
  deps: OrganizerCompetitionsDeps,
): ApiHandler<typeof listOrganizerCompetitionsEndpoint> {
  return async ({ request, query }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());

    return prisma.$transaction(
      async (tx) => {
        await lockUnitForShare(tx, query.unitId);
        const role = await lockMemberForShare(tx, query.unitId, principal.userId);
        const isAncestorMember = await isAncestorUnitMember(tx, principal.userId, query.unitId);
        // Chủ trì đơn vị và đơn vị cấp trên thấy mọi cuộc thi; người khác chỉ thấy cuộc thi được giao (T-436).
        const assigned: Prisma.CompetitionWhereInput = {
          organizerUnitId: query.unitId,
          organizers: { some: { userId: principal.userId, revokedAt: null } },
        };
        const isUnitMember = ORGANIZER_MEMBER_ROLES.some((candidate) => candidate === role);
        if (
          !isUnitMember &&
          !isAncestorMember &&
          (await tx.competition.count({ where: assigned })) === 0
        ) {
          throw new ApiError("NOT_FOUND");
        }

        const where: Prisma.CompetitionWhereInput = {
          ...(role === "LEAD" || isAncestorMember ? { organizerUnitId: query.unitId } : assigned),
          ...(query.status === undefined ? {} : { status: query.status }),
        };
        const { skip, take } = toSkipTake(query);
        const [rows, total] = await Promise.all([
          tx.competition.findMany({
            where,
            select: ITEM_SELECT,
            orderBy: [{ registrationDeadline: "asc" }, { createdAt: "desc" }, { id: "asc" }],
            skip,
            take,
          }),
          tx.competition.count({ where }),
        ]);

        const nextDropByCompetition = new Map<string, Date>();
        if (rows.length > 0) {
          const grouped = await tx.dropSession.groupBy({
            by: ["competitionId"],
            where: {
              competitionId: { in: rows.map((row) => row.id) },
              isTrial: false,
              startsAt: { gte: deps.now() },
              status: { notIn: ["CLOSED", "POSTPONED"] },
            },
            _min: { startsAt: true },
          });
          for (const entry of grouped) {
            if (entry._min.startsAt !== null)
              nextDropByCompetition.set(entry.competitionId, entry._min.startsAt);
          }
        }

        return Response.json({
          data: rows.map((row) => serializeItem(row, nextDropByCompetition.get(row.id) ?? null)),
          meta: pageMeta(query, total),
        });
      },
      { isolationLevel: "RepeatableRead" },
    );
  };
}

export function createGetOrganizerCompetitionHandler(
  deps: OrganizerCompetitionsDeps,
): ApiHandler<typeof getOrganizerCompetitionEndpoint> {
  return async ({ request, params }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());

    const detail = await prisma.$transaction(
      async (tx) => {
        const scope = await tx.competition.findUnique({
          where: { id: params.competitionId },
          select: { organizerUnitId: true },
        });
        if (scope === null) throw new ApiError("NOT_FOUND");

        await lockUnitForShare(tx, scope.organizerUnitId);
        // Đơn vị cấp trên chỉ được xem; mọi API ghi vẫn kiểm vai trò BTC của chính cuộc thi (T-432).
        if (!(await isAncestorUnitMember(tx, principal.userId, scope.organizerUnitId))) {
          await assertCompetitionOrganizer(tx, {
            principal,
            competition: { id: params.competitionId, organizerUnitId: scope.organizerUnitId },
            roles: ORGANIZER_MEMBER_ROLES,
          });
        }

        const competition = await tx.competition.findFirst({
          where: { id: params.competitionId, organizerUnitId: scope.organizerUnitId },
          select: {
            councilRequired: true,
            id: true,
            slug: true,
            title: true,
            template: true,
            status: true,
            field: true,
            registrationDeadline: true,
            minTeamSize: true,
            maxTeamSize: true,
            minUniversities: true,
            contactEmail: true,
            prizeStructure: true,
            eligibilitySummary: true,
            dropPrompt: true,
            dropPromptQuestions: true,
            rulesFileKey: true,
            bannerFileKey: true,
            ...COMPETITION_APPEARANCE_SELECT,
            rounds: {
              orderBy: { seq: "asc" },
              select: {
                id: true,
                seq: true,
                name: true,
                status: true,
                opensAt: true,
                submissionDeadline: true,
                judgingDeadline: true,
                resultsPublishedAt: true,
                mentoringEnabled: true,
                mentorSessionsPerTeam: true,
              },
            },
            rubricCriteria: {
              orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
              select: {
                id: true,
                name: true,
                description: true,
                tieBreakPriority: true,
                displayOrder: true,
              },
            },
            dropSessions: {
              where: { isTrial: false },
              orderBy: [{ startsAt: "asc" }, { batch: "asc" }],
              select: { id: true, startsAt: true, batch: true, status: true },
            },
          },
        });
        if (competition === null) throw new ApiError("NOT_FOUND");

        return {
          id: competition.id,
          slug: competition.slug,
          title: competition.title,
          template: competition.template,
          status: competition.status,
          field: competition.field,
          registrationDeadline: competition.registrationDeadline.toISOString(),
          teamSizeMin: competition.minTeamSize,
          teamSizeMax: competition.maxTeamSize,
          minUniversities: competition.minUniversities,
          contactEmail: competition.contactEmail,
          prizeStructure: competition.prizeStructure,
          eligibilitySummary: competition.eligibilitySummary,
          dropPrompt: competition.dropPrompt,
          dropQuestions: Array.isArray(competition.dropPromptQuestions)
            ? competition.dropPromptQuestions.filter(
                (value): value is string => typeof value === "string",
              )
            : [],
          rulesFileUploaded: competition.rulesFileKey !== null,
          bannerUploaded: competition.bannerFileKey !== null,
          appearance: competitionAppearance(competition),
          ...(competition.councilRequired ? { councilRequired: true } : {}),
          rounds: competition.rounds.map((round) => ({
            id: round.id,
            seq: round.seq,
            name: round.name,
            status: round.status,
            opensAt: round.opensAt.toISOString(),
            deadlineAt: round.submissionDeadline.toISOString(),
            judgingDeadlineAt: round.judgingDeadline?.toISOString() ?? null,
            resultsPublishedAt: round.resultsPublishedAt?.toISOString() ?? null,
            mentoringEnabled: round.mentoringEnabled,
            mentorSessionsPerTeam: round.mentorSessionsPerTeam,
          })),
          rubric: competition.rubricCriteria.map((criterion) => ({
            id: criterion.id,
            name: criterion.name,
            description: criterion.description,
            priority: criterion.tieBreakPriority,
            displayOrder: criterion.displayOrder,
          })),
          dropSchedule: competition.dropSessions.map((session) => ({
            id: session.id,
            startsAt: session.startsAt.toISOString(),
            batch: session.batch,
            status: session.status,
          })),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );

    return Response.json(detail);
  };
}

export function createCreateOrganizerCompetitionHandler(
  deps: OrganizerCompetitionsDeps,
): ApiHandler<typeof createOrganizerCompetitionEndpoint> {
  return async ({ request, body }) => {
    const prisma = deps.prisma();
    const { session, principal } = await requirePrincipal(prisma, request, deps.now());

    try {
      const created = await prisma.$transaction(async (tx) => {
        const unit = await lockUnitForUpdate(tx, body.unitId);
        const role = await lockMemberForUpdate(tx, body.unitId, principal.userId);
        // Chỉ Chủ trì đơn vị tạo cuộc thi; Cộng tác viên nhận 403 (ADR-44).
        assertAccess(principalWithCurrentUnitRole(principal, body.unitId, role), {
          scope: "organizerUnit",
          organizerUnitId: body.unitId,
          roles: ["LEAD"],
        });
        if (unit.status !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");
        assertUnitNotSuspended(unit.suspendedAt);

        const competition = await tx.competition.create({
          data: {
            organizerUnitId: body.unitId,
            councilRequired: true,
            createdById: session.user.id,
            // Người tạo là Chủ trì đầu tiên của cuộc thi (T-435).
            organizers: {
              create: { userId: session.user.id, role: "LEAD", addedById: session.user.id },
            },
            slug: body.slug,
            title: body.title,
            template: body.template,
            field: body.field,
            registrationDeadline: new Date(body.registrationDeadline),
            minTeamSize: body.teamSizeMin,
            maxTeamSize: body.teamSizeMax,
            minUniversities: body.minUniversities,
            contactEmail: body.contactEmail ?? null,
            prizeStructure: body.prizeStructure ?? null,
            eligibilitySummary: body.eligibilitySummary ?? null,
            dropPrompt: body.dropPrompt,
            dropPromptQuestions: body.dropQuestions,
            rounds: {
              create: body.rounds.map((round, index) => ({
                seq: index + 1,
                name: round.name,
                opensAt: new Date(round.opensAt),
                submissionDeadline: new Date(round.deadlineAt),
                judgingDeadline:
                  round.judgingDeadlineAt === null ? null : new Date(round.judgingDeadlineAt),
              })),
            },
            rubricCriteria: {
              create: body.rubric.map((criterion, index) => ({
                name: criterion.name,
                description: criterion.description,
                tieBreakPriority: criterion.priority,
                displayOrder: index + 1,
              })),
            },
          },
          select: { id: true, slug: true, title: true, template: true, status: true },
        });

        const starts = body.dropSchedule ?? [];
        if (starts.length > 0) {
          assertScheduleBeforeFirstDeadline(
            starts,
            body.rounds[0] && new Date(body.rounds[0].deadlineAt),
          );
          const sessions = scheduledBatches(starts).map((batch) => ({
            competitionId: competition.id,
            ...batch,
            isTrial: false,
            status: "SCHEDULED",
            promptSnapshot: body.dropPrompt,
          }));
          await tx.dropSession.createMany({ data: sessions, skipDuplicates: true });
        }

        return competition;
      });
      return Response.json(created, { status: 201 });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError("CONFLICT", {
          hint: "Đổi mục Đường dẫn ngắn, hoặc kiểm tra xem cuộc thi đã được tạo chưa.",
        });
      }
      throw error;
    }
  };
}

/** Bản nháp sửa được mọi trường; đã phát hành chỉ dời được lịch Phiên ghép đội, kèm lý do (API-84). */
function assertEditable(status: string, body: Readonly<Record<string, unknown>>): void {
  if (status === "DRAFT") return;
  const isScheduleOnly = Object.keys(body).every((key) => ["dropSchedule", "reason"].includes(key));
  if (status !== "PUBLISHED" || !isScheduleOnly) {
    throw new ApiError("CONFLICT", {
      message: "Cuộc thi đã phát hành nên không sửa được thông tin này.",
      hint: "Sau khi phát hành chỉ đổi được lịch Phiên ghép đội chưa có người đăng ký.",
    });
  }
  if (body.reason === undefined) {
    throw new ApiError("VALIDATION_ERROR", {
      message: "Cần ghi lý do khi đổi lịch cuộc thi đã phát hành.",
      hint: "Nhập lý do rồi lưu lại.",
    });
  }
}

export function createUpdateOrganizerCompetitionHandler(
  deps: OrganizerCompetitionsDeps,
): ApiHandler<typeof updateOrganizerCompetitionEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const { role } = await lockCompetitionForOrganizer(tx, principal, params.competitionId);
        const current = await tx.competition.findUniqueOrThrow({
          where: { id: params.competitionId },
          select: {
            status: true,
            title: true,
            slug: true,
            template: true,
            field: true,
            registrationDeadline: true,
            minTeamSize: true,
            maxTeamSize: true,
            minUniversities: true,
          },
        });
        assertEditable(current.status, body);

        const minTeamSize = body.teamSizeMin ?? current.minTeamSize;
        const maxTeamSize = body.teamSizeMax ?? current.maxTeamSize;
        const minUniversities = body.minUniversities ?? current.minUniversities;
        if (minTeamSize > maxTeamSize || minUniversities > maxTeamSize) {
          throw new ApiError("VALIDATION_ERROR", {
            hint: "Kiểm tra quy mô đội và số trường tối thiểu.",
          });
        }

        if (body.rounds !== undefined) {
          const old = await tx.round.findMany({
            where: { competitionId: params.competitionId },
            orderBy: { seq: "asc" },
            include: {
              _count: {
                select: { submissions: true, judgeAssignments: true, competitionResults: true },
              },
            },
          });
          const oldById = new Map(old.map((round) => [round.id, round]));
          const retainedIds = new Set(
            body.rounds.flatMap((round) => (round.id === undefined ? [] : [round.id])),
          );
          if ([...retainedIds].some((id) => !oldById.has(id))) throw new ApiError("NOT_FOUND");
          const removed = old.filter((round) => !retainedIds.has(round.id));
          for (const round of removed) {
            if (
              round._count.submissions > 0 ||
              round._count.judgeAssignments > 0 ||
              round._count.competitionResults > 0 ||
              round.mentoringEnabled ||
              round.mentorSessionsPerTeam !== null
            )
              throw new ApiError("RESOURCE_IN_USE");
            if (round.status !== "UPCOMING") throw new ApiError("CONFLICT");
          }
          if (removed.length > 0) {
            await tx.round.deleteMany({ where: { id: { in: removed.map((round) => round.id) } } });
          }

          const retained = body.rounds.flatMap((item, index) => {
            if (item.id === undefined) return [];
            const round = oldById.get(item.id);
            if (round === undefined) throw new ApiError("NOT_FOUND");
            return [{ item, index, round }];
          });
          const needsResequence = retained.some(({ index, round }) => round.seq !== index + 1);
          if (needsResequence) {
            const temporaryBase =
              Math.max(0, ...old.map((round) => round.seq)) + body.rounds.length + 1;
            if (temporaryBase + body.rounds.length - 1 > 32767) throw new ApiError("CONFLICT");
            for (const { index, round } of retained) {
              await tx.round.update({
                where: { id: round.id },
                data: { seq: temporaryBase + index },
              });
            }
          }

          for (const [index, item] of body.rounds.entries()) {
            const data = {
              seq: index + 1,
              name: item.name,
              opensAt: new Date(item.opensAt),
              submissionDeadline: new Date(item.deadlineAt),
              judgingDeadline:
                item.judgingDeadlineAt === null ? null : new Date(item.judgingDeadlineAt),
            };
            if (item.id !== undefined) {
              const existing = oldById.get(item.id);
              if (existing === undefined) throw new ApiError("NOT_FOUND");
              await tx.round.update({ where: { id: existing.id }, data });
            } else {
              await tx.round.create({
                data: { competitionId: params.competitionId, ...data },
              });
            }
          }
        }
        if (body.rubric !== undefined) {
          const old = await tx.rubricCriterion.findMany({
            where: { competitionId: params.competitionId },
            orderBy: { tieBreakPriority: "asc" },
            include: { _count: { select: { scoreItems: true } } },
          });
          const oldById = new Map(old.map((criterion) => [criterion.id, criterion]));
          const retainedIds = new Set(
            body.rubric.flatMap((criterion) => (criterion.id === undefined ? [] : [criterion.id])),
          );
          if ([...retainedIds].some((id) => !oldById.has(id))) throw new ApiError("NOT_FOUND");
          for (const criterion of old) {
            if (retainedIds.has(criterion.id)) continue;
            if (criterion._count.scoreItems > 0) throw new ApiError("CONFLICT");
            await tx.rubricCriterion.delete({ where: { id: criterion.id } });
          }
          const reordering = body.rubric.some((item) => {
            if (item.id === undefined) return false;
            const existing = oldById.get(item.id);
            return existing !== undefined && existing.tieBreakPriority !== item.priority;
          });
          if (reordering) {
            if (
              body.rubric.some((item) => {
                if (item.id === undefined) return false;
                const existing = oldById.get(item.id);
                return (
                  existing !== undefined &&
                  existing._count.scoreItems > 0 &&
                  existing.tieBreakPriority !== item.priority
                );
              })
            ) {
              throw new ApiError("CONFLICT");
            }
            const temporaryBase =
              Math.max(0, ...old.map((criterion) => criterion.tieBreakPriority)) + 6;
            if (temporaryBase + body.rubric.length - 1 > 32767) throw new ApiError("CONFLICT");
            for (const [index, item] of body.rubric.entries()) {
              if (item.id !== undefined && oldById.has(item.id)) {
                await tx.rubricCriterion.update({
                  where: { id: item.id },
                  data: { tieBreakPriority: temporaryBase + index },
                });
              }
            }
          }
          for (const [index, item] of body.rubric.entries()) {
            const data = {
              name: item.name,
              description: item.description,
              tieBreakPriority: item.priority,
              displayOrder: index + 1,
            };
            if (item.id !== undefined) {
              const existing = oldById.get(item.id);
              if (existing === undefined) throw new ApiError("NOT_FOUND");
              if (
                existing._count.scoreItems > 0 &&
                (existing.name !== data.name ||
                  existing.description !== data.description ||
                  existing.tieBreakPriority !== data.tieBreakPriority ||
                  existing.displayOrder !== data.displayOrder)
              )
                throw new ApiError("CONFLICT");
              await tx.rubricCriterion.update({ where: { id: existing.id }, data });
            } else {
              await tx.rubricCriterion.create({
                data: { competitionId: params.competitionId, ...data },
              });
            }
          }
        }
        if (body.dropSchedule !== undefined) {
          const [firstRound] = await tx.round.findMany({
            where: { competitionId: params.competitionId },
            orderBy: { seq: "asc" },
            take: 1,
            select: { submissionDeadline: true },
          });
          assertScheduleBeforeFirstDeadline(body.dropSchedule, firstRound?.submissionDeadline);
          await replaceDropSchedule(tx, {
            competitionId: params.competitionId,
            schedule: body.dropSchedule,
            prompt: body.dropPrompt,
            isPublished: current.status === "PUBLISHED",
            now: deps.now(),
          });
        }
        if (body.dropPrompt !== undefined) {
          await tx.dropSession.updateMany({
            where: { competitionId: params.competitionId, isTrial: false, status: "SCHEDULED" },
            data: { promptSnapshot: body.dropPrompt },
          });
        }
        const updated = await tx.competition.update({
          where: { id: params.competitionId },
          data: {
            ...(body.template === undefined ? {} : { template: body.template }),
            ...(body.title === undefined ? {} : { title: body.title }),
            ...(body.slug === undefined ? {} : { slug: body.slug }),
            ...(body.field === undefined ? {} : { field: body.field }),
            ...(body.registrationDeadline === undefined
              ? {}
              : { registrationDeadline: new Date(body.registrationDeadline) }),
            ...(body.teamSizeMin === undefined ? {} : { minTeamSize: body.teamSizeMin }),
            ...(body.teamSizeMax === undefined ? {} : { maxTeamSize: body.teamSizeMax }),
            ...(body.minUniversities === undefined
              ? {}
              : { minUniversities: body.minUniversities }),
            ...(body.contactEmail === undefined ? {} : { contactEmail: body.contactEmail }),
            ...(body.prizeStructure === undefined ? {} : { prizeStructure: body.prizeStructure }),
            ...(body.eligibilitySummary === undefined
              ? {}
              : { eligibilitySummary: body.eligibilitySummary }),
            ...(body.dropPrompt === undefined ? {} : { dropPrompt: body.dropPrompt }),
            ...(body.dropQuestions === undefined
              ? {}
              : { dropPromptQuestions: body.dropQuestions }),
          },
          select: {
            id: true,
            slug: true,
            title: true,
            template: true,
            status: true,
            field: true,
            registrationDeadline: true,
            minTeamSize: true,
            maxTeamSize: true,
            minUniversities: true,
          },
        });
        await appendAuditLog(tx, {
          actorId: principal.userId,
          actorRole: role,
          action: "COMPETITION_UPDATED",
          targetType: "COMPETITION",
          targetId: updated.id,
          beforeData: {
            status: current.status,
            title: current.title,
            slug: current.slug,
            template: current.template,
            field: current.field,
            registrationDeadline: current.registrationDeadline.toISOString(),
            minTeamSize: current.minTeamSize,
            maxTeamSize: current.maxTeamSize,
            minUniversities: current.minUniversities,
          },
          afterData: {
            status: updated.status,
            title: updated.title,
            slug: updated.slug,
            template: updated.template,
            field: updated.field,
            registrationDeadline: updated.registrationDeadline.toISOString(),
            minTeamSize: updated.minTeamSize,
            maxTeamSize: updated.maxTeamSize,
            minUniversities: updated.minUniversities,
            changedFields: Object.keys(body)
              .filter((key) => key !== "reason")
              .sort(),
          },
          ...(body.reason === undefined ? {} : { reason: body.reason }),
          correlationId: toAuditCorrelationId(correlationId),
        });
        return updated;
      });
      return Response.json(updated);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError("CONFLICT", {
          hint: "Đổi mục Đường dẫn ngắn, hoặc kiểm tra xem cuộc thi đã được tạo chưa.",
        });
      }
      throw error;
    }
  };
}

export function createArchiveOrganizerCompetitionHandler(
  deps: OrganizerCompetitionsDeps,
): ApiHandler<typeof archiveOrganizerCompetitionEndpoint> {
  return async ({ request, params, correlationId }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const archived = await prisma.$transaction(async (tx) => {
      const { role } = await lockCompetitionForOrganizer(tx, principal, params.competitionId, [
        "LEAD",
      ]);

      const current = await tx.competition.findUniqueOrThrow({
        where: { id: params.competitionId },
        select: { status: true },
      });
      const activeDropSessions = await tx.dropSession.count({
        where: {
          competitionId: params.competitionId,
          status: { notIn: ["CLOSED", "POSTPONED"] },
        },
      });
      if (activeDropSessions > 0) throw new ApiError("CONFLICT");
      const status = transitionCompetition({
        currentStatus: current.status as Parameters<
          typeof transitionCompetition
        >[0]["currentStatus"],
        targetStatus: "ARCHIVED",
        action: "archive",
        requirementsMet: true,
      });
      const updated = await tx.competition.update({
        where: { id: params.competitionId },
        data: { status },
        select: { id: true, slug: true, title: true, template: true, status: true },
      });
      await appendAuditLog(tx, {
        actorId: principal.userId,
        actorRole: role,
        action: "COMPETITION_ARCHIVED",
        targetType: "COMPETITION",
        targetId: updated.id,
        beforeData: { status: current.status },
        afterData: { status: updated.status },
        correlationId: toAuditCorrelationId(correlationId),
      });
      return updated;
    });
    return Response.json(archived);
  };
}

interface ParentUnitNotice {
  readonly name: string;
  readonly parentId: string | null;
  readonly competition: { readonly id: string; readonly slug: string; readonly title: string };
  readonly correlationId: string;
}

/** Báo Chủ trì của đơn vị quản lý trực tiếp khi cuộc thi phát hành; họ không phải duyệt (ADR-44). */
async function notifyParentUnit(
  tx: Prisma.TransactionClient,
  { name, parentId, competition, correlationId }: ParentUnitNotice,
): Promise<void> {
  if (parentId === null) return;
  const leads = await tx.organizerMember.findMany({
    where: {
      organizerUnitId: parentId,
      role: "LEAD",
      revokedAt: null,
      organizerUnit: { status: "APPROVED" },
    },
    select: { userId: true },
    orderBy: { userId: "asc" },
  });
  if (leads.length === 0) return;
  await enqueueEvent(tx, {
    ...buildChildCompetitionPublishedEvent({
      competitionId: competition.id,
      slug: competition.slug,
      title: competition.title,
      unitName: name,
      recipientIds: leads.map(({ userId }) => userId),
    }),
    correlationId,
  });
}

export function createPublishOrganizerCompetitionHandler(
  deps: OrganizerCompetitionsDeps,
): ApiHandler<typeof publishOrganizerCompetitionEndpoint> {
  return async ({ request, params, correlationId }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const published = await prisma.$transaction(async (tx) => {
      const { role, unitStatus, unitSuspendedAt } = await lockCompetitionForOrganizer(
        tx,
        principal,
        params.competitionId,
        ["LEAD"],
      );
      if (unitStatus !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");
      assertUnitNotSuspended(unitSuspendedAt);

      const current = await tx.competition.findUniqueOrThrow({
        where: { id: params.competitionId },
        select: {
          status: true,
          minTeamSize: true,
          maxTeamSize: true,
          minUniversities: true,
          dropPrompt: true,
          rulesFileKey: true,
          rounds: { orderBy: { seq: "asc" }, select: { id: true, submissionDeadline: true } },
          rubricCriteria: { select: { id: true } },
          organizerUnit: { select: { name: true, parentId: true } },
        },
      });
      const scheduledSessions = await tx.dropSession.findMany({
        where: {
          competitionId: params.competitionId,
          isTrial: false,
          batch: 0,
          status: "SCHEDULED",
          ...(current.rounds[0] && { startsAt: { lt: current.rounds[0].submissionDeadline } }),
        },
        select: { id: true },
      });
      // Sai trạng thái thì để máy trạng thái báo; chỉ bản nháp mới cần nêu mục còn thiếu.
      if (current.status === "DRAFT") {
        assertPublishRequirements({
          roundCount: current.rounds.length,
          criterionCount: current.rubricCriteria.length,
          minTeamSize: current.minTeamSize,
          maxTeamSize: current.maxTeamSize,
          minUniversities: current.minUniversities,
          dropPrompt: current.dropPrompt,
          scheduledSessionCount: scheduledSessions.length,
          hasRulesFile: (current.rulesFileKey ?? "").trim() !== "",
        });
      }

      const status = transitionCompetition({
        currentStatus: current.status as Parameters<
          typeof transitionCompetition
        >[0]["currentStatus"],
        targetStatus: "PUBLISHED",
        action: "publish",
        requirementsMet: true,
      });
      const updated = await tx.competition.update({
        where: { id: params.competitionId },
        data: { status },
        select: { id: true, slug: true, title: true, template: true, status: true },
      });
      await appendAuditLog(tx, {
        actorId: principal.userId,
        actorRole: role,
        action: "COMPETITION_PUBLISHED",
        targetType: "COMPETITION",
        targetId: updated.id,
        beforeData: { status: current.status },
        afterData: { status: updated.status },
        correlationId: toAuditCorrelationId(correlationId),
      });
      await notifyParentUnit(tx, { ...current.organizerUnit, competition: updated, correlationId });
      return updated;
    });
    return Response.json(published);
  };
}

export function createDeleteOrganizerCompetitionHandler(
  deps: OrganizerCompetitionsDeps,
): ApiHandler<typeof deleteOrganizerCompetitionEndpoint> {
  return async ({ request, params, correlationId }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const objectKeys: string[] = [];
    try {
      await prisma.$transaction(async (tx) => {
        const { role } = await lockCompetitionForOrganizer(tx, principal, params.competitionId, [
          "LEAD",
        ]);

        const competition = await tx.competition.findUniqueOrThrow({
          where: { id: params.competitionId },
          select: {
            status: true,
            rulesFileKey: true,
            bannerFileKey: true,
            ...COMPETITION_APPEARANCE_SELECT,
            _count: {
              select: {
                teams: true,
                teamMembers: true,
                invitations: true,
                judgeAssignments: true,
                judgeConflicts: true,
                competitionResults: true,
                feedPostCompetitionRows: true,
              },
            },
          },
        });
        if (competition.status !== "DRAFT") throw new ApiError("CONFLICT");
        if (
          competition._count.teams > 0 ||
          competition._count.teamMembers > 0 ||
          competition._count.invitations > 0 ||
          competition._count.judgeAssignments > 0 ||
          competition._count.judgeConflicts > 0 ||
          competition._count.competitionResults > 0 ||
          competition._count.feedPostCompetitionRows > 0
        ) {
          throw new ApiError("RESOURCE_IN_USE");
        }
        if (competition.rulesFileKey) objectKeys.push(competition.rulesFileKey);
        if (competition.bannerFileKey) objectKeys.push(competition.bannerFileKey);
        for (const column of Object.values(APPEARANCE_ASSET_COLUMNS)) {
          const key = competition[column];
          if (key) objectKeys.push(key);
        }

        const rounds = await tx.round.findMany({
          where: { competitionId: params.competitionId },
          select: {
            id: true,
            mentoringEnabled: true,
            mentorSessionsPerTeam: true,
            _count: {
              select: { submissions: true, judgeAssignments: true, competitionResults: true },
            },
          },
        });
        if (
          rounds.some(
            (round) =>
              round.mentoringEnabled ||
              round.mentorSessionsPerTeam !== null ||
              round._count.submissions > 0 ||
              round._count.judgeAssignments > 0 ||
              round._count.competitionResults > 0,
          )
        ) {
          throw new ApiError("RESOURCE_IN_USE");
        }

        const sessions = await tx.dropSession.findMany({
          where: { competitionId: params.competitionId },
          include: {
            _count: { select: { registrations: true, rooms: true, participants: true } },
          },
        });
        if (
          sessions.some(
            (session) =>
              session.isTrial ||
              session.status !== "SCHEDULED" ||
              session._count.registrations > 0 ||
              session._count.rooms > 0 ||
              session._count.participants > 0,
          )
        ) {
          throw new ApiError("RESOURCE_IN_USE");
        }

        await appendAuditLog(tx, {
          actorId: principal.userId,
          actorRole: role,
          action: "COMPETITION_DELETED",
          targetType: "COMPETITION",
          targetId: params.competitionId,
          beforeData: { status: competition.status },
          afterData: { deleted: true },
          correlationId: toAuditCorrelationId(correlationId),
        });
        await tx.dropSession.deleteMany({ where: { competitionId: params.competitionId } });
        await tx.round.deleteMany({ where: { competitionId: params.competitionId } });
        await tx.rubricCriterion.deleteMany({ where: { competitionId: params.competitionId } });
        await tx.competition.delete({ where: { id: params.competitionId } });
      });
      for (const key of objectKeys) {
        await bestEffortDeleteObject(key, params.competitionId, deps.deleteObject);
      }
      return new Response(null, { status: 204 });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "P2003")
        throw new ApiError("RESOURCE_IN_USE");
      throw error;
    }
  };
}

async function bestEffortDeleteObject(
  objectKey: string,
  competitionId: string,
  deleteObject?: (key: string) => Promise<void>,
): Promise<void> {
  const remove =
    deleteObject ??
    (async (key: string) => {
      const { deleteS3Object } = await import("@/lib/competitions/storage");
      await deleteS3Object(key);
    });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await remove(objectKey);
      return;
    } catch {
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
    }
  }
  console.error("[API-85] competition object cleanup failed after retries", {
    competitionId,
    objectKeySha256Prefix: createHash("sha256").update(objectKey).digest("hex").slice(0, 12),
  });
}
