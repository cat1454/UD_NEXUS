// Bộ xử lý API-45 → API-49: đăng ký Phiên ghép đội (N01, QT1, QT3, QT4, QT12, T-067).
import {
  ApiError,
  DROP_COLLECTING_MS,
  filterStatement,
  resolveConfirmedAt,
  type DropAxis,
  type DropFilterReason,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";

import {
  assertDropParticipant,
  assertOpen,
  assertTeamCanRegister,
  findVisibleSession,
  lockVisibleSession,
  type VisibleDropSession,
} from "./access";
import type {
  createRegistrationEndpoint,
  deleteRegistrationEndpoint,
  getMyRegistrationEndpoint,
  listDropSessionsEndpoint,
  updateRegistrationEndpoint,
} from "./endpoints";

export interface DropDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

const UNIQUE_VIOLATION = "P2002";
const LIST_LIMIT = 100;
const DEFAULT_LIST_DAYS = 30;
const MS_PER_DAY = 86_400_000;

interface SavedRegistration {
  readonly id: string;
  readonly filterStatus: string;
  readonly rejectReason: readonly string[];
  readonly confirmedAt: Date | null;
}

function toResult(registration: SavedRegistration) {
  return {
    registrationId: registration.id,
    filterStatus: registration.filterStatus as "ACCEPTED" | "REJECTED",
    filterReasons: registration.rejectReason as DropFilterReason[],
    confirmedAt: registration.confirmedAt?.toISOString() ?? null,
  };
}

/** Đã lưu nhưng người dùng muốn xác nhận khi nhận định vẫn REJECTED (QT4). */
function rejectIfConfirmingRejected(confirm: boolean, saved: SavedRegistration): void {
  if (confirm && saved.filterStatus === "REJECTED") {
    throw new ApiError("STATEMENT_REJECTED", {
      details: { registrationId: saved.id, filterReasons: saved.rejectReason },
    });
  }
}

/**
 * Nhận định ACCEPTED của người khác trong phiên, để Cổng lọc bắt bản trùng (DUPLICATE). Bản REJECTED
 * không tính: bản sao đã bị loại không được làm bản gốc mất quyền xác nhận.
 */
async function otherStatements(
  tx: Prisma.TransactionClient,
  sessionId: string,
  userId: string,
): Promise<string[]> {
  const rows = await tx.dropRegistration.findMany({
    where: { sessionId, userId: { not: userId }, filterStatus: "ACCEPTED" },
    select: { statement: true },
  });
  return rows.map((row) => row.statement);
}

function runFilter(statement: string, session: VisibleDropSession, others: string[]) {
  return filterStatement({
    statement,
    promptSnapshot: session.promptSnapshot,
    otherStatements: others,
  });
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === UNIQUE_VIOLATION
  );
}

export function createCreateRegistrationHandler(
  deps: DropDeps,
): ApiHandler<typeof createRegistrationEndpoint> {
  return async ({ params, body, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const auth = await requireSession(prisma, request, now);
    const universityId = await assertDropParticipant(prisma, auth, now);
    const primaryAxis = body.kind === "TEAM" ? body.neededAxis : body.strengthAxis;

    let saved: SavedRegistration;
    try {
      saved = await prisma.$transaction(async (tx) => {
        const session = await lockVisibleSession(tx, params.sessionId);
        assertOpen(session, deps.now());
        if (body.kind === "TEAM") {
          await assertTeamCanRegister(tx, {
            teamId: body.teamId,
            userId: auth.userId,
            competitionId: session.competitionId,
          });
        }
        const filter = runFilter(
          body.statement,
          session,
          await otherStatements(tx, session.id, auth.userId),
        );
        return tx.dropRegistration.create({
          data: {
            sessionId: session.id,
            userId: auth.userId,
            kind: body.kind,
            teamId: body.kind === "TEAM" ? body.teamId : null,
            universityId,
            statement: filter.statement,
            primaryAxis,
            secondaryAxis: body.secondaryAxis ?? null,
            filterStatus: filter.status,
            rejectReason: [...filter.reasons],
            confirmedAt: resolveConfirmedAt({
              confirm: body.confirm,
              filterStatus: filter.status,
              ...assertOpen(session, deps.now()),
              previous: null,
            }),
          },
          select: { id: true, filterStatus: true, rejectReason: true, confirmedAt: true },
        });
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      throw new ApiError("CONFLICT", {
        message:
          body.kind === "TEAM" ? "Bạn hoặc đội đã đăng ký phiên này." : "Bạn đã đăng ký phiên này.",
        hint: "Sửa bản đăng ký hiện có (API-47) hoặc hủy (API-48) rồi đăng ký lại.",
      });
    }

    rejectIfConfirmingRejected(body.confirm, saved);
    return Response.json(toResult(saved), { status: 201 });
  };
}

function axisField(field: "strengthAxis" | "neededAxis", message: string): ApiError {
  return new ApiError("VALIDATION_ERROR", {
    details: { fields: [{ location: "body", field, message }] },
  });
}

/** Mảng chính của bản sửa phải đúng loại đăng ký: INDIVIDUAL gửi strengthAxis, TEAM gửi neededAxis. */
function primaryAxisFor(
  kind: string,
  body: { strengthAxis?: DropAxis; neededAxis?: DropAxis },
): DropAxis {
  const [expected, other] =
    kind === "TEAM"
      ? (["neededAxis", "strengthAxis"] as const)
      : (["strengthAxis", "neededAxis"] as const);
  if (body[other] !== undefined) throw axisField(other, `Đăng ký ${kind} không dùng ${other}.`);
  const axis = body[expected];
  if (axis === undefined) throw axisField(expected, `Đăng ký ${kind} cần ${expected}.`);
  return axis;
}

export function createUpdateRegistrationHandler(
  deps: DropDeps,
): ApiHandler<typeof updateRegistrationEndpoint> {
  return async ({ params, body, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const auth = await requireSession(prisma, request, now);
    // Tài khoản có thể bị hạn chế hoặc đã rút CHAT_HISTORY từ lúc lưu nháp (QT1, QT12).
    await assertDropParticipant(prisma, auth, now);

    const saved = await prisma.$transaction(async (tx) => {
      const session = await lockVisibleSession(tx, params.sessionId);
      const current = await findOwnRegistration(tx, session.id, auth);
      assertOpen(session, deps.now());
      if (current.kind === "TEAM" && current.teamId !== null) {
        // Đội có thể đã đổi trạng thái, đủ người hoặc đổi Trưởng nhóm từ lúc lưu nháp (QT3).
        await assertTeamCanRegister(tx, {
          teamId: current.teamId,
          userId: auth.userId,
          competitionId: session.competitionId,
        });
      }
      const primaryAxis = primaryAxisFor(current.kind, body);
      const secondaryAxis =
        body.secondaryAxis === undefined ? current.secondaryAxis : body.secondaryAxis;
      if (secondaryAxis === primaryAxis) {
        throw new ApiError("VALIDATION_ERROR", {
          details: {
            fields: [
              {
                location: "body",
                field: "secondaryAxis",
                message: "Mảng dự phòng phải khác mảng chính.",
              },
            ],
          },
        });
      }
      const filter = runFilter(
        body.statement,
        session,
        await otherStatements(tx, session.id, auth.userId),
      );
      return tx.dropRegistration.update({
        where: { id: current.id },
        data: {
          statement: filter.statement,
          primaryAxis,
          secondaryAxis,
          filterStatus: filter.status,
          rejectReason: [...filter.reasons],
          confirmedAt: resolveConfirmedAt({
            confirm: body.confirm,
            filterStatus: filter.status,
            ...assertOpen(session, deps.now()),
            previous: current.confirmedAt,
          }),
        },
        select: { id: true, filterStatus: true, rejectReason: true, confirmedAt: true },
      });
    });

    rejectIfConfirmingRejected(body.confirm, saved);
    return Response.json(toResult(saved));
  };
}

async function findOwnRegistration(
  db: PrismaClient | Prisma.TransactionClient,
  sessionId: string,
  auth: ActiveSession,
) {
  const registration = await db.dropRegistration.findUnique({
    where: { sessionId_userId: { sessionId, userId: auth.userId } },
  });
  if (registration === null) throw new ApiError("NOT_FOUND");
  return registration;
}

export function createDeleteRegistrationHandler(
  deps: DropDeps,
): ApiHandler<typeof deleteRegistrationEndpoint> {
  return async ({ params, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const auth = await requireSession(prisma, request, now);

    await prisma.$transaction(async (tx) => {
      const session = await lockVisibleSession(tx, params.sessionId);
      const current = await findOwnRegistration(tx, session.id, auth);
      assertOpen(session, deps.now());
      await tx.dropRegistration.delete({ where: { id: current.id } });
    });
    return new Response(null, { status: 204 });
  };
}

export function createGetMyRegistrationHandler(
  deps: DropDeps,
): ApiHandler<typeof getMyRegistrationEndpoint> {
  return async ({ params, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const auth = await requireSession(prisma, request, now);
    const session = await findVisibleSession(prisma, params.sessionId);
    const registration = await findOwnRegistration(prisma, session.id, auth);
    const participant = ["DISCUSSING", "CHOOSING", "CLOSED"].includes(session.status)
      ? await prisma.dropParticipant.findUnique({
          where: { sessionId_userId: { sessionId: session.id, userId: auth.userId } },
          select: { roomId: true },
        })
      : null;
    const isTeam = registration.kind === "TEAM";

    return Response.json({
      ...toResult(registration),
      kind: registration.kind as "INDIVIDUAL" | "TEAM",
      teamId: registration.teamId,
      statement: registration.statement,
      strengthAxis: isTeam ? null : (registration.primaryAxis as DropAxis),
      neededAxis: isTeam ? (registration.primaryAxis as DropAxis) : null,
      secondaryAxis: registration.secondaryAxis as DropAxis | null,
      sessionStatus: session.status,
      roomId: participant?.roomId ?? null,
      priorityNextSession: registration.hasPriority,
    });
  };
}

/** Khách vẫn xem được danh sách; cookie cũ hay hết hạn cũng coi là khách thay vì trả 401. */
async function optionalSession(
  prisma: PrismaClient,
  request: Request,
  now: Date,
): Promise<ActiveSession | null> {
  try {
    return await requireSession(prisma, request, now);
  } catch (error) {
    if (error instanceof ApiError && error.errorCode === "UNAUTHENTICATED") return null;
    throw error;
  }
}

export function createListDropSessionsHandler(
  deps: DropDeps,
): ApiHandler<typeof listDropSessionsEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const auth = await optionalSession(prisma, request, now);
    const from =
      query.from === undefined
        ? new Date(now.getTime() - DROP_COLLECTING_MS)
        : new Date(query.from);
    const to =
      query.to === undefined
        ? new Date(from.getTime() + DEFAULT_LIST_DAYS * MS_PER_DAY)
        : new Date(query.to);

    const sessions = await prisma.dropSession.findMany({
      where: {
        isTrial: false,
        startsAt: { gte: from, lte: to },
        competition: { status: { not: "DRAFT" } },
        ...(query.competitionId === undefined ? {} : { competitionId: query.competitionId }),
      },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: LIST_LIMIT,
      select: {
        id: true,
        competitionId: true,
        startsAt: true,
        status: true,
        promptSnapshot: true,
        registrations:
          auth === null
            ? false
            : {
                where: { userId: auth.userId },
                select: { id: true, kind: true, filterStatus: true, confirmedAt: true },
              },
      },
    });

    return Response.json(
      sessions.map((session) => {
        const mine = session.registrations?.[0];
        return {
          sessionId: session.id,
          competitionId: session.competitionId,
          startsAt: session.startsAt.toISOString(),
          status: session.status,
          prompt: auth === null ? null : session.promptSnapshot,
          myRegistration:
            mine === undefined
              ? null
              : {
                  registrationId: mine.id,
                  kind: mine.kind as "INDIVIDUAL" | "TEAM",
                  filterStatus: mine.filterStatus as "ACCEPTED" | "REJECTED",
                  confirmedAt: mine.confirmedAt?.toISOString() ?? null,
                },
        };
      }),
      { headers: { "X-Server-Time": now.toISOString() } },
    );
  };
}
