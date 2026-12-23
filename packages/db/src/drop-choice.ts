// Lựa chọn cuối phiên và chốt kết quả phòng (N04, QT3, QT5, T-098). REST (API-51, API-52), Socket.IO
// (WS-10) và Worker dùng chung các hàm này nên cùng một khóa và cùng một thứ tự khóa. Quy tắc nghiệp
// vụ là hàm thuần ở @ud-nexus/core, nơi gọi truyền vào qua `rules`: gói db không phụ thuộc core.
import { randomBytes } from "node:crypto";

import type { Prisma, PrismaClient } from "./generated/prisma/client";
import { cancelPendingApplications, settleJoinedMember } from "./team-recruitment";

type Tx = Prisma.TransactionClient;

export interface DropRoomTimingRow {
  readonly status: string;
  readonly discussionEndsAt: Date;
  readonly choiceEndsAt: Date;
  readonly closedAt: Date | null;
  readonly outcome: string | null;
}

export type DropChoiceValue = "REVEAL" | "SAVE_CONNECTION" | "END";

/** Cùng hình dạng với `DropOutcomeAccount` của core. */
export interface RecheckAccount {
  readonly userId: string;
  readonly accountStatus: string;
  readonly universityId: string | null;
  readonly hasActiveTeam: boolean;
}

export interface RecheckTeamMember {
  readonly userId: string;
  readonly universityId: string;
  readonly role: string;
}

export interface CompetitionRules {
  readonly minTeamSize: number;
  readonly maxTeamSize: number;
  readonly minUniversities: number;
}

/** Cùng hình dạng với `DropOutcomeFacts` của core. */
export type RecheckFacts =
  | {
      readonly kind: "ONE_ON_ONE";
      readonly competition: CompetitionRules;
      readonly accounts: readonly RecheckAccount[];
    }
  | {
      readonly kind: "TEAM_CANDIDATE";
      readonly competition: CompetitionRules;
      readonly team: {
        readonly status: string;
        readonly members: readonly RecheckTeamMember[];
      } | null;
      readonly leaderUserId: string;
      readonly leader: RecheckAccount;
      readonly candidate: RecheckAccount;
    };

/** Cùng hình dạng với `DropOutcomeDecision` của core. */
export interface OutcomeDecision {
  readonly outcome: "TEAM_FORMED" | "CANDIDATE_JOINED" | "CONNECTION_SAVED" | "ENDED";
  readonly teamStatus: "RECRUITING" | "ELIGIBLE" | null;
  readonly leaderUserId: string | null;
  readonly reasons: readonly string[];
}

export interface DropChoiceRules {
  readonly isChoiceWindowOpen: (room: DropRoomTimingRow, now: Date) => boolean;
}

export interface DropResolveRules {
  readonly isDue: (room: DropRoomTimingRow, now: Date) => boolean;
  readonly decide: (input: {
    isEndedEarly: boolean;
    choices: readonly (DropChoiceValue | null)[];
    facts: RecheckFacts | null;
  }) => OutcomeDecision;
  readonly savedConnectionExpiresAt: (createdAt: Date) => Date;
}

/** Cùng khóa với apps/web/lib/locks/team.ts, để gia nhập đội qua mã mời và chốt phòng chờ nhau. */
function advisoryKey(kind: "team" | "user" | "drop-session", id: string): string {
  return `ud_nexus:${kind}:${id.trim().toLowerCase()}`;
}

async function advisoryLock(
  tx: Tx,
  kind: "team" | "user" | "drop-session",
  id: string,
): Promise<void> {
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${advisoryKey(kind, id)}, 0))
  `;
}

/** Khóa dòng phòng tới hết transaction: gửi lựa chọn và chốt kết quả nối đuôi nhau. */
async function lockRoom(tx: Tx, roomId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM drop_rooms WHERE id = ${roomId}::uuid FOR UPDATE
  `;
  return rows.length > 0;
}

const TIMING = {
  status: true,
  discussionEndsAt: true,
  choiceEndsAt: true,
  closedAt: true,
  outcome: true,
} as const;

export type SubmitDropChoiceResult =
  | { readonly status: "ACCEPTED"; readonly choice: DropChoiceValue }
  | { readonly status: "NOT_FOUND" | "FORBIDDEN" | "WINDOW_CLOSED" };

/**
 * API-51 và WS-10. Người ngoài phòng hoặc đã rời: NOT_FOUND. Người không phải `is_decider`: FORBIDDEN.
 * Ngoài giai đoạn chọn hoặc phòng đã chốt: WINDOW_CLOSED. Đổi lựa chọn được tới hết hạn; gửi lại cùng
 * lựa chọn không tạo thêm bản ghi.
 */
export async function submitDropChoice(
  db: PrismaClient,
  input: {
    readonly roomId: string;
    readonly userId: string;
    readonly choice: DropChoiceValue;
    readonly now: Date;
  },
  rules: DropChoiceRules,
): Promise<SubmitDropChoiceResult> {
  return db.$transaction(async (tx) => {
    const participant = await tx.dropParticipant.findFirst({
      where: {
        roomId: input.roomId,
        userId: input.userId,
        leftAt: null,
        session: { status: { not: "MATCHING" } },
      },
      select: { id: true, isDecider: true },
    });
    if (participant === null || !(await lockRoom(tx, input.roomId))) {
      return { status: "NOT_FOUND" } as const;
    }
    if (!participant.isDecider) return { status: "FORBIDDEN" } as const;
    const room = await tx.dropRoom.findUniqueOrThrow({
      where: { id: input.roomId },
      select: TIMING,
    });
    if (!rules.isChoiceWindowOpen(room, input.now)) return { status: "WINDOW_CLOSED" } as const;
    await tx.dropRevealChoice.upsert({
      where: { roomId_participantId: { roomId: input.roomId, participantId: participant.id } },
      create: {
        roomId: input.roomId,
        participantId: participant.id,
        choice: input.choice,
        chosenAt: input.now,
      },
      update: { choice: input.choice, chosenAt: input.now },
    });
    return { status: "ACCEPTED", choice: input.choice } as const;
  });
}

/** Phòng đã đến hạn mà chưa có kết quả; Worker quét định kỳ. */
export async function findDueDropRoomIds(
  db: PrismaClient,
  now: Date,
  limit: number,
  excludeIds: readonly string[] = [],
): Promise<string[]> {
  const rooms = await db.dropRoom.findMany({
    where: {
      outcome: null,
      ...(excludeIds.length > 0 ? { id: { notIn: [...excludeIds] } } : {}),
      session: { status: { not: "MATCHING" } },
      OR: [{ status: "ENDED_EARLY" }, { choiceEndsAt: { lte: now } }],
    },
    select: { id: true },
    orderBy: [{ choiceEndsAt: "asc" }, { id: "asc" }],
    take: limit,
  });
  return rooms.map((room) => room.id);
}

export type ResolveDropRoomResult =
  | {
      readonly status: "RESOLVED";
      readonly outcome: OutcomeDecision["outcome"];
      readonly teamId: string | null;
      readonly savedConnectionId: string | null;
      /** Lý do hạ kết quả an toàn (QT5); nơi gọi ghi log bất thường. */
      readonly fallbackReasons: readonly string[];
    }
  | { readonly status: "ALREADY_RESOLVED" | "NOT_DUE" | "NOT_FOUND" };

function effectiveAccountStatus(
  user: { accountStatus: string; anonRestrictedUntil: Date | null },
  now: Date,
): string {
  const isExpired =
    user.accountStatus === "ANON_RESTRICTED" &&
    user.anonRestrictedUntil !== null &&
    user.anonRestrictedUntil <= now;
  return isExpired ? "ACTIVE" : user.accountStatus;
}

interface RoomParticipant {
  readonly id: string;
  readonly userId: string;
  readonly side: string;
  readonly alias: string;
  readonly isDecider: boolean;
  readonly joinedAt: Date;
  readonly registration: { readonly statement: string } | null;
  readonly user: {
    readonly accountStatus: string;
    readonly anonRestrictedUntil: Date | null;
    readonly universityId: string | null;
  };
}

async function loadAccount(
  tx: Tx,
  competitionId: string,
  participant: RoomParticipant,
  now: Date,
): Promise<RecheckAccount> {
  const membership = await tx.teamMember.findFirst({
    where: { competitionId, userId: participant.userId, leftAt: null },
    select: { id: true },
  });
  // Đọc lại người dùng dưới khóa: trạng thái và trường có thể đã đổi từ lúc vào phòng.
  const user = await tx.user.findUniqueOrThrow({
    where: { id: participant.userId },
    select: {
      accountStatus: true,
      anonRestrictedUntil: true,
      universityId: true,
      verificationStatus: true,
      adminRejectedVersion: true,
    },
  });
  // Bị Quản trị viên từ chối xác minh sau khi đăng ký phiên: coi như chưa có trường nên không lập đội
  // (cùng điều kiện với `isStudentVerificationRejected` của core).
  const isRejected = user.verificationStatus === "UNVERIFIED" && user.adminRejectedVersion !== null;
  return {
    userId: participant.userId,
    accountStatus: effectiveAccountStatus(user, now),
    universityId: isRejected ? null : user.universityId,
    hasActiveTeam: membership !== null,
  };
}

async function loadFacts(
  tx: Tx,
  room: {
    readonly kind: string;
    readonly teamId: string | null;
    readonly session: { readonly competitionId: string };
    readonly competition: CompetitionRules;
  },
  deciders: readonly RoomParticipant[],
  now: Date,
): Promise<RecheckFacts | null> {
  const { competitionId } = room.session;
  // Thứ tự khóa: phòng (đã giữ) → đội → người dùng theo mã tăng dần, khớp luồng gia nhập đội của Web.
  if (room.kind === "TEAM_CANDIDATE") {
    if (room.teamId !== null) await advisoryLock(tx, "team", room.teamId);
  }
  for (const userId of deciders.map((d) => d.userId).sort()) {
    await advisoryLock(tx, "user", userId);
  }
  const accounts = new Map<string, RecheckAccount>();
  for (const decider of deciders) {
    accounts.set(decider.id, await loadAccount(tx, competitionId, decider, now));
  }
  if (room.kind === "ONE_ON_ONE") {
    return {
      kind: "ONE_ON_ONE",
      competition: room.competition,
      accounts: deciders.map((d) => accounts.get(d.id)).filter((a) => a !== undefined),
    };
  }
  const leader = deciders.find((d) => d.side === "TEAM");
  const candidate = deciders.find((d) => d.side === "CANDIDATE");
  const leaderAccount = leader && accounts.get(leader.id);
  const candidateAccount = candidate && accounts.get(candidate.id);
  if (leader === undefined || !leaderAccount || !candidateAccount) return null;
  const team =
    room.teamId === null
      ? null
      : await tx.team.findUnique({
          where: { id: room.teamId },
          select: {
            status: true,
            members: {
              where: { leftAt: null },
              select: { userId: true, universityId: true, role: true },
            },
          },
        });
  return {
    kind: "TEAM_CANDIDATE",
    competition: room.competition,
    team,
    leaderUserId: leader.userId,
    leader: leaderAccount,
    candidate: candidateAccount,
  };
}

/**
 * Chốt kết quả phòng một lần (QT3, QT5): khóa dòng phòng, đọc lựa chọn, kiểm lại điều kiện lập/gia nhập
 * đội dưới khóa đội và người dùng, ghi đội, kênh 7 ngày, Thẻ tổng kết và outcome trong cùng transaction.
 * REST, WS và Worker cùng gọi; ai vào sau khóa thấy outcome đã có và trả ALREADY_RESOLVED.
 */
export async function resolveDropRoom(
  db: PrismaClient,
  input: { readonly roomId: string; readonly now: Date },
  rules: DropResolveRules,
): Promise<ResolveDropRoomResult> {
  return db.$transaction(async (tx) => {
    if (!(await lockRoom(tx, input.roomId))) return { status: "NOT_FOUND" } as const;
    const room = await tx.dropRoom.findUniqueOrThrow({
      where: { id: input.roomId },
      select: {
        ...TIMING,
        id: true,
        sessionId: true,
        kind: true,
        teamId: true,
        session: {
          select: {
            competitionId: true,
            matchedAt: true,
            promptSnapshot: true,
            competition: {
              select: { minTeamSize: true, maxTeamSize: true, minUniversities: true },
            },
          },
        },
        participants: {
          orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            userId: true,
            side: true,
            alias: true,
            isDecider: true,
            joinedAt: true,
            registration: { select: { statement: true } },
            user: {
              select: { accountStatus: true, anonRestrictedUntil: true, universityId: true },
            },
          },
        },
        revealChoices: { select: { participantId: true, choice: true } },
        messages: {
          where: { isPinned: true, isHidden: false, piiFlagged: false, kind: "USER" },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { body: true, participant: { select: { alias: true } } },
        },
      },
    });
    if (room.outcome !== null) return { status: "ALREADY_RESOLVED" } as const;
    if (!rules.isDue(room, input.now)) return { status: "NOT_DUE" } as const;

    const isEndedEarly = room.status === "ENDED_EARLY";
    // Người từng kết nối Socket.IO thật có `joinedAt > matchedAt`; người chưa từng vào phòng giữ
    // `joinedAt === matchedAt` và luôn đứng sau để không chiếm quyền Trưởng nhóm của người vào trước.
    const matchedAtMs = room.session.matchedAt?.getTime() ?? null;
    const deciders = room.participants
      .filter((p) => p.isDecider)
      .sort((a, b) => {
        if (matchedAtMs !== null) {
          const aJoined = a.joinedAt.getTime() > matchedAtMs;
          const bJoined = b.joinedAt.getTime() > matchedAtMs;
          if (aJoined !== bJoined) return aJoined ? -1 : 1;
        }
        const timeDiff = a.joinedAt.getTime() - b.joinedAt.getTime();
        return timeDiff !== 0 ? timeDiff : a.id.localeCompare(b.id);
      });
    const chosen = new Map(room.revealChoices.map((c) => [c.participantId, c.choice]));
    const choices = deciders.map((d) => (chosen.get(d.id) as DropChoiceValue | undefined) ?? null);
    // Mọi lựa chọn có thể mở kênh đều phải kiểm lại hai tài khoản sau khi khóa.
    const needsRecheck =
      !isEndedEarly &&
      choices.length === 2 &&
      choices.every((c) => c === "REVEAL" || c === "SAVE_CONNECTION");
    const facts = needsRecheck
      ? await loadFacts(tx, { ...room, competition: room.session.competition }, deciders, input.now)
      : null;
    const decision = rules.decide({ isEndedEarly, choices, facts });

    const outcome = await applyDecision(tx, room, decision, facts, input.now, rules);
    await writeTakeawayCards(tx, room, input.now);
    await tx.dropRoom.update({
      where: { id: room.id },
      data: {
        outcome: decision.outcome,
        createdTeamId: outcome.createdTeamId,
        ...(isEndedEarly ? {} : { status: "CLOSED", closedAt: input.now }),
      },
    });
    await closeSessionIfDone(tx, room.sessionId, input.now);
    return {
      status: "RESOLVED",
      outcome: decision.outcome,
      teamId: outcome.teamId,
      savedConnectionId: outcome.savedConnectionId,
      fallbackReasons: decision.reasons,
    } as const;
  });
}

interface AppliedOutcome {
  readonly teamId: string | null;
  readonly createdTeamId: string | null;
  readonly savedConnectionId: string | null;
}

interface RoomForApply {
  readonly id: string;
  readonly teamId: string | null;
  readonly session: { readonly competitionId: string; readonly promptSnapshot: string };
  readonly messages: readonly { readonly body: string }[];
}

/** Bản nháp đầu của đội lập từ phòng: đề bài và các ý đã ghim của phòng (hai bên cùng đã thấy). */
function teamDraft(room: RoomForApply): string {
  const pinned = room.messages.map((m, index) => `${index + 1}. ${m.body}`);
  return [
    room.session.promptSnapshot,
    ...(pinned.length > 0 ? ["", "Ý đã ghim:", ...pinned] : []),
  ].join("\n");
}

async function applyDecision(
  tx: Tx,
  room: RoomForApply,
  decision: OutcomeDecision,
  facts: RecheckFacts | null,
  now: Date,
  rules: DropResolveRules,
): Promise<AppliedOutcome> {
  const none = { teamId: null, createdTeamId: null, savedConnectionId: null } as const;
  const { competitionId } = room.session;
  if (decision.outcome === "TEAM_FORMED" && facts?.kind === "ONE_ON_ONE") {
    const teamName = await allocateUniqueDropTeamName(tx, competitionId, room.id);
    const team = await tx.team.create({
      data: {
        competitionId,
        name: teamName,
        status: decision.teamStatus ?? "RECRUITING",
        source: "DROP_SESSION",
        createdFromRoomId: room.id,
        projectSummary: teamDraft(room),
        createdAt: now,
        updatedAt: now,
      },
      select: { id: true },
    });
    await tx.teamMember.createMany({
      data: facts.accounts.map((account) => ({
        teamId: team.id,
        competitionId,
        userId: account.userId,
        universityId: account.universityId ?? "",
        role: account.userId === decision.leaderUserId ? "LEADER" : "MEMBER",
        joinedAt: now,
      })),
    });
    await cancelPendingApplications(
      tx,
      competitionId,
      facts.accounts.map((account) => account.userId),
      now,
    );
    return { teamId: team.id, createdTeamId: team.id, savedConnectionId: null };
  }
  if (decision.outcome === "CANDIDATE_JOINED" && facts?.kind === "TEAM_CANDIDATE" && room.teamId) {
    await tx.teamMember.create({
      data: {
        teamId: room.teamId,
        competitionId,
        userId: facts.candidate.userId,
        universityId: facts.candidate.universityId ?? "",
        role: "MEMBER",
        joinedAt: now,
      },
    });
    await tx.team.update({
      where: { id: room.teamId },
      data: { status: decision.teamStatus ?? "RECRUITING", updatedAt: now },
    });
    await settleJoinedMember(tx, {
      teamId: room.teamId,
      competitionId,
      userId: facts.candidate.userId,
      now,
    });
    return { teamId: room.teamId, createdTeamId: null, savedConnectionId: null };
  }
  if (decision.outcome === "CONNECTION_SAVED") {
    const connection = await tx.savedConnection.create({
      data: { roomId: room.id, createdAt: now, expiresAt: rules.savedConnectionExpiresAt(now) },
      select: { id: true },
    });
    return { ...none, savedConnectionId: connection.id };
  }
  return none;
}

/** Mỗi người trong phòng một Thẻ tổng kết riêng tư: đề bài, nhận định của chính mình, ý đã ghim kèm bí danh. */
async function writeTakeawayCards(
  tx: Tx,
  room: {
    readonly id: string;
    readonly session: { readonly promptSnapshot: string };
    readonly participants: readonly RoomParticipant[];
    readonly messages: readonly {
      readonly body: string;
      readonly participant: { readonly alias: string } | null;
    }[];
  },
  now: Date,
): Promise<void> {
  const pinnedPoints = room.messages.map((m) => ({
    alias: m.participant?.alias ?? null,
    body: m.body,
  }));
  const sideStatement = (participant: RoomParticipant): string => {
    const own = participant.registration?.statement;
    if (own !== undefined) return own;
    // Thành viên đội không có đăng ký riêng: dùng nhận định của đội do Trưởng nhóm đăng ký.
    const leader = room.participants.find(
      (p) => p.side === participant.side && p.registration !== null,
    );
    return leader?.registration?.statement ?? "";
  };
  await tx.takeawayCard.createMany({
    data: room.participants.map((participant) => ({
      userId: participant.userId,
      roomId: room.id,
      prompt: room.session.promptSnapshot,
      ownStatement: sideStatement(participant),
      pinnedPoints,
      createdAt: now,
    })),
    skipDuplicates: true,
  });
}

/** Sinh tên đội mặc định không đụng UNIQUE (competition_id, LOWER(name)) để tránh kẹt phòng poison-pill. */
async function allocateUniqueDropTeamName(
  tx: Tx,
  competitionId: string,
  roomId: string,
): Promise<string> {
  const base = `Đội ghép ${roomId.replaceAll("-", "").slice(-8)}`;
  const existing = await tx.team.findFirst({
    where: { competitionId, name: { equals: base, mode: "insensitive" } },
    select: { id: true },
  });
  if (existing === null) return base;
  return `${base}-${randomBytes(3).toString("hex")}`;
}

async function closeSessionIfDone(tx: Tx, sessionId: string, now: Date): Promise<void> {
  // Tuần tự hóa bước kiểm tra đóng phiên giữa các phòng cuối cùng chốt song song (tránh write-skew READ COMMITTED).
  await advisoryLock(tx, "drop-session", sessionId);
  const pending = await tx.dropRoom.count({ where: { sessionId, outcome: null } });
  if (pending > 0) return;
  await tx.dropSession.updateMany({
    where: { id: sessionId, status: { in: ["DISCUSSING", "CHOOSING"] } },
    data: { status: "CLOSED", closedAt: now },
  });
}

export interface DropRoomOutcomeRow {
  readonly outcome: OutcomeDecision["outcome"];
  readonly teamId: string | null;
  readonly savedConnectionId: string | null;
  readonly takeawayCardId: string | null;
  /** Thành viên đang hoạt động của đội kết quả trừ người xem; rỗng nếu kết quả không lộ danh tính. */
  readonly revealedMembers: readonly {
    readonly userId: string;
    readonly fullName: string;
    readonly universityName: string;
  }[];
}

/**
 * Kết quả phòng nhìn từ `userId` (API-52, WS-11); `null` khi không phải thành viên. `outcome` null khi
 * phòng chưa chốt. Chỉ đọc họ tên và tên trường của đội kết quả, không đọc email, MSSV hay liên hệ (QT5).
 */
export async function findDropRoomOutcome(db: PrismaClient, roomId: string, userId: string) {
  // Không lọc `leftAt: null`: người mất kết nối > 60s vẫn nhận Thẻ tổng kết và (nếu còn trong đội) đọc được kết quả.
  const viewer = await db.dropParticipant.findFirst({
    where: { roomId, userId, session: { status: { not: "MATCHING" } } },
    select: { id: true },
  });
  if (viewer === null) return null;
  const room = await db.dropRoom.findUniqueOrThrow({
    where: { id: roomId },
    select: {
      ...TIMING,
      teamId: true,
      createdTeamId: true,
      savedConnection: { select: { id: true } },
      takeawayCards: { where: { userId }, select: { id: true } },
    },
  });
  const { savedConnection, takeawayCards, teamId, createdTeamId, ...timing } = room;
  if (room.outcome === null) return { room: timing, result: null };

  const outcome = room.outcome as OutcomeDecision["outcome"];
  const resultTeamId =
    outcome === "TEAM_FORMED" ? createdTeamId : outcome === "CANDIDATE_JOINED" ? teamId : null;
  let revealedMembers: DropRoomOutcomeRow["revealedMembers"] = [];
  if (resultTeamId !== null) {
    const members = await db.teamMember.findMany({
      where: { teamId: resultTeamId, leftAt: null },
      orderBy: { id: "asc" },
      select: {
        userId: true,
        user: { select: { fullName: true } },
        university: { select: { name: true } },
      },
    });
    // Người đã rời đội thì không còn được xem danh tính các thành viên.
    if (members.some((member) => member.userId === userId)) {
      revealedMembers = members
        .filter((member) => member.userId !== userId)
        .map((member) => ({
          userId: member.userId,
          fullName: member.user.fullName,
          universityName: member.university.name,
        }));
    }
  }
  const result: DropRoomOutcomeRow = {
    outcome,
    teamId: resultTeamId,
    savedConnectionId: savedConnection?.id ?? null,
    takeawayCardId: takeawayCards[0]?.id ?? null,
    revealedMembers,
  };
  return { room: timing, result };
}
