import {
  ApiError,
  ORGANIZER_MEMBER_ROLES,
  assertAccess,
  pageMeta,
  toSkipTake,
  type Principal,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import type {
  createOrganizerCompetitionEndpoint,
  listOrganizerCompetitionsEndpoint,
  updateOrganizerCompetitionEndpoint,
} from "./endpoints";

export interface OrganizerCompetitionsDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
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

async function lockUnitForUpdate(tx: Prisma.TransactionClient, unitId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
    SELECT id, status FROM organizer_units WHERE id = ${unitId}::uuid FOR UPDATE
  `;
  const unit = rows[0];
  if (unit === undefined) throw new ApiError("NOT_FOUND");
  return unit.status;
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

function assertUnitMember(principal: Principal, unitId: string, role: string | null): void {
  assertAccess(principalWithCurrentUnitRole(principal, unitId, role), {
    scope: "organizerUnit",
    organizerUnitId: unitId,
    roles: ORGANIZER_MEMBER_ROLES,
  });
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
      university: row.organizerUnit.university,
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
        assertUnitMember(principal, query.unitId, role);

        const where: Prisma.CompetitionWhereInput = {
          organizerUnitId: query.unitId,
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

export function createCreateOrganizerCompetitionHandler(
  deps: OrganizerCompetitionsDeps,
): ApiHandler<typeof createOrganizerCompetitionEndpoint> {
  return async ({ request, body }) => {
    const prisma = deps.prisma();
    const { session, principal } = await requirePrincipal(prisma, request, deps.now());

    try {
      const created = await prisma.$transaction(async (tx) => {
        const unitStatus = await lockUnitForUpdate(tx, body.unitId);
        const role = await lockMemberForUpdate(tx, body.unitId, principal.userId);
        assertUnitMember(principal, body.unitId, role);
        if (unitStatus !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");

        const competition = await tx.competition.create({
          data: {
            organizerUnitId: body.unitId,
            createdById: session.user.id,
            slug: body.slug,
            title: body.title,
            template: body.template,
            field: body.field,
            registrationDeadline: new Date(body.registrationDeadline),
            minTeamSize: body.teamSizeMin,
            maxTeamSize: body.teamSizeMax,
            minUniversities: body.minUniversities,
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
          const sessions = starts.flatMap(({ startsAt }) => {
            const start = new Date(startsAt);
            return [
              { startsAt: start, batch: 0 },
              { startsAt: new Date(start.getTime() + 5 * 60_000), batch: 1 },
            ].map(({ startsAt: at, batch }) => ({
              competitionId: competition.id,
              startsAt: at,
              batch,
              isTrial: false,
              status: "SCHEDULED",
              promptSnapshot: body.dropPrompt,
            }));
          });
          await tx.dropSession.createMany({ data: sessions, skipDuplicates: true });
        }

        return competition;
      });
      return Response.json(created, { status: 201 });
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2002"
      ) {
        throw new ApiError("CONFLICT", {
          hint: "Chọn slug khác hoặc kiểm tra cuộc thi đã được tạo.",
        });
      }
      throw error;
    }
  };
}

export function createUpdateOrganizerCompetitionHandler(
  deps: OrganizerCompetitionsDeps,
): ApiHandler<typeof updateOrganizerCompetitionEndpoint> {
  return async ({ request, params, body }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const scope = await tx.competition.findUnique({
          where: { id: params.competitionId },
          select: { organizerUnitId: true },
        });
        if (scope === null) throw new ApiError("NOT_FOUND");

        await lockUnitForUpdate(tx, scope.organizerUnitId);
        const role = await lockMemberForUpdate(tx, scope.organizerUnitId, principal.userId);
        assertUnitMember(principal, scope.organizerUnitId, role);

        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM competitions WHERE id = ${params.competitionId}::uuid FOR UPDATE
        `;
        if (locked.length !== 1) throw new ApiError("NOT_FOUND");
        const current = await tx.competition.findUniqueOrThrow({
          where: { id: params.competitionId },
          select: {
            status: true,
            minTeamSize: true,
            maxTeamSize: true,
            minUniversities: true,
          },
        });
        if (current.status !== "DRAFT") throw new ApiError("CONFLICT");

        const minTeamSize = body.teamSizeMin ?? current.minTeamSize;
        const maxTeamSize = body.teamSizeMax ?? current.maxTeamSize;
        const minUniversities = body.minUniversities ?? current.minUniversities;
        if (minTeamSize > maxTeamSize || minUniversities > maxTeamSize) {
          throw new ApiError("VALIDATION_ERROR", {
            hint: "Kiá»ƒm tra quy mÃ´ Ä‘á»™i vÃ  sá»‘ trÆ°á»ng tá»‘i thiá»ƒu.",
          });
        }

        return tx.competition.update({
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
            ...(body.dropPrompt === undefined ? {} : { dropPrompt: body.dropPrompt }),
          },
          select: { id: true, slug: true, title: true, template: true, status: true },
        });
      });
      return Response.json(updated);
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2002"
      ) {
        throw new ApiError("CONFLICT", {
          hint: "Chá»n slug khÃ¡c hoáº·c kiá»ƒm tra cuá»™c thi Ä‘Ã£ Ä‘Æ°á»£c táº¡o.",
        });
      }
      throw error;
    }
  };
}
