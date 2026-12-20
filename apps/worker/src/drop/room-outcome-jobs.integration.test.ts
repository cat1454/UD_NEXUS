// Chốt kết quả phòng và gửi lựa chọn trên PostgreSQL thật (T-098): TC-16 → TC-19 của
// 06-phien-ghep-doi-test-cases.md. Cả hai chiều của mọi cặp lựa chọn, kiểm lại điều kiện lập/gia nhập
// đội, chạy lặp và đồng thời, quyền xem danh tính (QT5).
import {
  decideDropOutcome,
  isDropChoiceWindowOpen,
  isDropRoomDue,
  savedConnectionExpiresAt,
  type DropChoice,
} from "@ud-nexus/core";
import {
  findDropRoomOutcome,
  resolveDropRoom,
  submitDropChoice,
  type PrismaClient,
} from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDropRoomOutcomeJobs } from "./room-outcome-jobs";

const RULES = { isDue: isDropRoomDue, decide: decideDropOutcome, savedConnectionExpiresAt };
const WINDOW = { isChoiceWindowOpen: isDropChoiceWindowOpen };
const DISCUSSION_ENDS = new Date("2026-12-20T13:08:00.000Z");
const CHOICE_ENDS = new Date("2026-12-20T13:09:30.000Z");
const DUE = CHOICE_ENDS;
const PROMPT = "Làm sao giảm rác nhựa ký túc xá?";

let db: TestDatabase;
let prisma: PrismaClient;
let competitionId: string;
let creatorId: string;
const uni: Record<"A" | "B", string> = { A: "", B: "" };
let counter = 0;

beforeAll(async () => {
  db = await createTestDatabase("it_t098");
  prisma = db.prisma;
  for (const code of ["A", "B"] as const) {
    uni[code] = (await prisma.university.create({ data: { code, name: `Trường ${code}` } })).id;
  }
  creatorId = await createUser("A");
  const unit = await prisma.organizerUnit.create({
    data: {
      universityId: uni.A,
      name: "CLB",
      unitType: "CLUB",
      contactUserId: creatorId,
      contactName: "Đại diện",
      contactEmail: "clb@udn.vn",
    },
  });
  competitionId = (
    await prisma.competition.create({
      data: {
        organizerUnitId: unit.id,
        slug: "khoi-nghiep-xanh",
        title: "Khởi nghiệp Xanh",
        template: "HACKATHON_48H",
        registrationDeadline: new Date("2027-01-01T12:00:00Z"),
        minTeamSize: 2,
        maxTeamSize: 4,
        minUniversities: 2,
        createdById: creatorId,
      },
    })
  ).id;
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

async function createUser(university: "A" | "B", status = "ACTIVE") {
  counter += 1;
  const user = await prisma.user.create({
    data: {
      email: `u${counter}@example.com`,
      fullName: `Người dùng ${counter}`,
      authProvider: "GOOGLE",
      providerSubject: `sub-${counter}`,
      verificationStatus: "DOMAIN_VERIFIED",
      universityId: uni[university],
      accountStatus: status,
    },
  });
  return user.id;
}

async function createSession() {
  counter += 1;
  return prisma.dropSession.create({
    data: {
      competitionId,
      startsAt: new Date(DISCUSSION_ENDS.getTime() - 600_000 + counter * 86_400_000),
      status: "DISCUSSING",
      promptSnapshot: PROMPT,
    },
  });
}

interface Seat {
  userId: string;
  participantId: string;
}

async function seat(
  sessionId: string,
  roomId: string,
  userId: string,
  side: "SOLO" | "TEAM" | "CANDIDATE",
  isDecider: boolean,
  statement?: string,
): Promise<Seat> {
  counter += 1;
  let registrationId: string | null = null;
  if (statement !== undefined) {
    registrationId = (
      await prisma.dropRegistration.create({
        data: {
          sessionId,
          userId,
          kind: "INDIVIDUAL",
          universityId: uni.A,
          statement,
          primaryAxis: "TECH_DATA",
          filterStatus: "ACCEPTED",
          confirmedAt: DISCUSSION_ENDS,
        },
      })
    ).id;
  }
  const participant = await prisma.dropParticipant.create({
    data: {
      sessionId,
      roomId,
      userId,
      registrationId,
      side,
      alias: `Bí danh ${counter}`,
      isDecider,
    },
  });
  return { userId, participantId: participant.id };
}

async function oneOnOne(universities: ["A" | "B", "A" | "B"] = ["A", "B"]) {
  const session = await createSession();
  const room = await prisma.dropRoom.create({
    data: {
      sessionId: session.id,
      kind: "ONE_ON_ONE",
      discussionEndsAt: DISCUSSION_ENDS,
      choiceEndsAt: CHOICE_ENDS,
    },
  });
  const a = await seat(
    session.id,
    room.id,
    await createUser(universities[0]),
    "SOLO",
    true,
    "Nhận định của A",
  );
  const b = await seat(
    session.id,
    room.id,
    await createUser(universities[1]),
    "SOLO",
    true,
    "Nhận định của B",
  );
  return { session, room, a, b };
}

async function teamRoom() {
  const session = await createSession();
  counter += 1;
  const team = await prisma.team.create({
    data: { competitionId, name: `Đội ${counter}`, source: "DIRECT", status: "RECRUITING" },
  });
  const leaderId = await createUser("A");
  const memberId = await createUser("A");
  for (const [userId, role] of [
    [leaderId, "LEADER"],
    [memberId, "MEMBER"],
  ] as const) {
    await prisma.teamMember.create({
      data: { teamId: team.id, competitionId, userId, universityId: uni.A, role },
    });
  }
  const room = await prisma.dropRoom.create({
    data: {
      sessionId: session.id,
      kind: "TEAM_CANDIDATE",
      teamId: team.id,
      discussionEndsAt: DISCUSSION_ENDS,
      choiceEndsAt: CHOICE_ENDS,
    },
  });
  const leader = await seat(session.id, room.id, leaderId, "TEAM", true, "Nhận định của đội");
  const member = await seat(session.id, room.id, memberId, "TEAM", false);
  const candidate = await seat(
    session.id,
    room.id,
    await createUser("B"),
    "CANDIDATE",
    true,
    "Nhận định ứng viên",
  );
  return { session, room, team, leader, member, candidate };
}

async function choose(roomId: string, seat: Seat, choice: DropChoice | null) {
  if (choice === null) return;
  await prisma.dropRevealChoice.create({
    data: { roomId, participantId: seat.participantId, choice },
  });
}

const resolve = (roomId: string, now = DUE) => resolveDropRoom(prisma, { roomId, now }, RULES);

const CHOICES: (DropChoice | null)[] = ["REVEAL", "SAVE_CONNECTION", "END", null];
const rank = (c: DropChoice | null) => (c === "REVEAL" ? 2 : c === "SAVE_CONNECTION" ? 1 : 0);

describe("TC-19: kết quả = lựa chọn thấp hơn, mọi cặp ở cả hai chiều", () => {
  const pairs = CHOICES.flatMap((a) => CHOICES.map((b) => [a, b] as const));
  it.each(pairs)("A=%s, B=%s", async (a, b) => {
    const { room, a: seatA, b: seatB, session } = await oneOnOne();
    await choose(room.id, seatA, a);
    await choose(room.id, seatB, b);

    const result = await resolve(room.id);

    const low = Math.min(rank(a), rank(b));
    const expected = low === 2 ? "TEAM_FORMED" : low === 1 ? "CONNECTION_SAVED" : "ENDED";
    expect(result).toMatchObject({ status: "RESOLVED", outcome: expected, fallbackReasons: [] });
    const stored = await prisma.dropRoom.findUniqueOrThrow({
      where: { id: room.id },
      include: { savedConnection: true },
    });
    expect(stored).toMatchObject({ outcome: expected, status: "CLOSED" });
    expect(stored.savedConnection !== null).toBe(expected === "CONNECTION_SAVED");
    expect(stored.createdTeamId !== null).toBe(expected === "TEAM_FORMED");
    expect(await prisma.takeawayCard.count({ where: { roomId: room.id } })).toBe(2);
    expect((await prisma.dropSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe(
      "CLOSED",
    );
  });

  it("đảo vai hai bên cho cùng kết quả: REVEAL + SAVE_CONNECTION chỉ lưu kết nối, không lộ danh tính", async () => {
    for (const order of [
      ["REVEAL", "SAVE_CONNECTION"],
      ["SAVE_CONNECTION", "REVEAL"],
    ] as const) {
      const { room, a, b } = await oneOnOne();
      await choose(room.id, a, order[0]);
      await choose(room.id, b, order[1]);
      await resolve(room.id);
      const view = await findDropRoomOutcome(prisma, room.id, a.userId);
      expect(view?.result).toMatchObject({
        outcome: "CONNECTION_SAVED",
        teamId: null,
        revealedMembers: [],
      });
      expect(view?.result?.savedConnectionId).not.toBeNull();
    }
  });

  it("SAVE_CONNECTION vs không chọn: ENDED, không đội, không kênh, mỗi người có Thẻ riêng", async () => {
    const { room, a, b } = await oneOnOne();
    await choose(room.id, a, "SAVE_CONNECTION");
    await resolve(room.id);
    const cards = await prisma.takeawayCard.findMany({ where: { roomId: room.id } });
    expect(cards.map((c) => c.userId).sort()).toEqual([a.userId, b.userId].sort());
    expect(await prisma.savedConnection.count({ where: { roomId: room.id } })).toBe(0);
    const own = cards.find((c) => c.userId === a.userId);
    expect(own?.ownStatement).toBe("Nhận định của A");
    expect(JSON.stringify(own)).not.toContain("Nhận định của B");
    expect(JSON.stringify(own)).not.toContain("@example.com");
  });
});

describe("TC-17: ONE_ON_ONE REVEAL + REVEAL", () => {
  it("(a) khác trường: TEAM_FORMED, đội ELIGIBLE nguồn DROP_SESSION, một LEADER, lộ họ tên và trường", async () => {
    const { room, a, b } = await oneOnOne(["A", "B"]);
    for (const [index, participant] of [b, a].entries()) {
      await prisma.dropParticipant.update({
        where: { id: participant.participantId },
        data: { joinedAt: new Date(Date.UTC(2027, 0, 1, 0, 0, index)) },
      });
    }
    await prisma.dropMessage.create({
      data: {
        roomId: room.id,
        participantId: a.participantId,
        kind: "USER",
        body: "Ý tưởng thu gom chai",
        isPinned: true,
        purgeAfter: new Date("2027-03-01"),
      },
    });
    await choose(room.id, a, "REVEAL");
    await choose(room.id, b, "REVEAL");

    const result = await resolve(room.id);

    expect(result).toMatchObject({ status: "RESOLVED", outcome: "TEAM_FORMED" });
    const team = await prisma.team.findFirstOrThrow({
      where: { formedInDropRooms: { some: { id: room.id } } },
      include: { members: true },
    });
    expect(team).toMatchObject({
      source: "DROP_SESSION",
      status: "ELIGIBLE",
      competitionId,
      createdFromRoomId: room.id,
    });
    expect(team.members.map((m) => m.role).sort()).toEqual(["LEADER", "MEMBER"]);
    expect(team.members.find((m) => m.role === "LEADER")?.userId).toBe(b.userId);
    expect(team.projectSummary).toContain(PROMPT);
    expect(team.projectSummary).toContain("Ý tưởng thu gom chai");

    const view = await findDropRoomOutcome(prisma, room.id, a.userId);
    expect(view?.result?.teamId).toBe(team.id);
    expect(view?.result?.revealedMembers).toEqual([
      {
        userId: b.userId,
        fullName: expect.stringContaining("Người dùng") as string,
        universityName: "Trường B",
      },
    ]);
    expect(JSON.stringify(view)).not.toContain("@example.com");
    const card = await prisma.takeawayCard.findFirstOrThrow({
      where: { roomId: room.id, userId: a.userId },
    });
    expect(view?.result?.takeawayCardId).toBe(card.id);
  });

  it("vào phòng cùng mốc: người có mã participant nhỏ hơn làm LEADER", async () => {
    const { room, a, b } = await oneOnOne(["A", "B"]);
    const sameJoinedAt = new Date(Date.UTC(2027, 0, 1));
    await prisma.dropParticipant.updateMany({
      where: { id: { in: [a.participantId, b.participantId] } },
      data: { joinedAt: sameJoinedAt },
    });
    await choose(room.id, a, "REVEAL");
    await choose(room.id, b, "REVEAL");

    await resolve(room.id);

    const leader = await prisma.teamMember.findFirstOrThrow({
      where: { team: { formedInDropRooms: { some: { id: room.id } } }, role: "LEADER" },
    });
    // Postgres so uuid theo byte, trùng thứ tự chuỗi hex chữ thường.
    const expected = a.participantId < b.participantId ? a : b;
    expect(leader.userId).toBe(expected.userId);
  });

  it("(b) cùng trường: TEAM_FORMED nhưng RECRUITING và gắn createdFromRoomId", async () => {
    const { room, a, b } = await oneOnOne(["A", "A"]);
    await choose(room.id, a, "REVEAL");
    await choose(room.id, b, "REVEAL");
    await resolve(room.id);
    const team = await prisma.team.findFirstOrThrow({
      where: { formedInDropRooms: { some: { id: room.id } } },
    });
    expect(team.status).toBe("RECRUITING");
    expect(team.createdFromRoomId).toBe(room.id);
  });

  it("(c) khác trường nhưng chưa đủ min_team_size: TEAM_FORMED nhưng RECRUITING (QT3, T-099)", async () => {
    await prisma.competition.update({ where: { id: competitionId }, data: { minTeamSize: 3 } });
    try {
      const { room, a, b } = await oneOnOne(["A", "B"]);
      await choose(room.id, a, "REVEAL");
      await choose(room.id, b, "REVEAL");

      const result = await resolve(room.id);

      expect(result).toMatchObject({ status: "RESOLVED", outcome: "TEAM_FORMED" });
      const team = await prisma.team.findFirstOrThrow({
        where: { createdFromRoomId: room.id },
        include: { members: true },
      });
      expect(team).toMatchObject({
        source: "DROP_SESSION",
        status: "RECRUITING",
        createdFromRoomId: room.id,
      });
      expect(team.members).toHaveLength(2);
    } finally {
      await prisma.competition.update({ where: { id: competitionId }, data: { minTeamSize: 2 } });
    }
  });

  it("(d) một bên đã vào đội khác: không lập đội, hạ xuống CONNECTION_SAVED, không lộ danh tính", async () => {
    const { room, a, b } = await oneOnOne();
    await choose(room.id, a, "REVEAL");
    await choose(room.id, b, "REVEAL");
    const other = await prisma.team.create({
      data: { competitionId, name: `Đội khác ${counter}`, source: "DIRECT" },
    });
    await prisma.teamMember.create({
      data: {
        teamId: other.id,
        competitionId,
        userId: a.userId,
        universityId: uni.A,
        role: "LEADER",
      },
    });

    const result = await resolve(room.id);

    expect(result).toMatchObject({
      outcome: "CONNECTION_SAVED",
      fallbackReasons: ["ALREADY_IN_TEAM"],
    });
    expect(await prisma.team.count({ where: { createdFromRoomId: room.id } })).toBe(0);
    expect(await prisma.teamMember.count({ where: { userId: b.userId, competitionId } })).toBe(0);
    expect(
      (await prisma.dropRoom.findUniqueOrThrow({ where: { id: room.id } })).createdTeamId,
    ).toBeNull();
    const mine = await findDropRoomOutcome(prisma, room.id, b.userId);
    expect(mine?.result).toMatchObject({
      outcome: "CONNECTION_SAVED",
      teamId: null,
      revealedMembers: [],
    });
  });

  it("(d) một bên bị đình chỉ trong lúc thảo luận: ENDED, không mở kênh", async () => {
    const { room, a, b } = await oneOnOne();
    await choose(room.id, a, "REVEAL");
    await choose(room.id, b, "REVEAL");
    await prisma.user.update({ where: { id: b.userId }, data: { accountStatus: "SUSPENDED" } });
    const result = await resolve(room.id);
    expect(result).toMatchObject({ outcome: "ENDED" });
    expect(await prisma.savedConnection.count({ where: { roomId: room.id } })).toBe(0);
  });

  it("hạn chế ẩn danh đã hết hạn tính là ACTIVE", async () => {
    const { room, a, b } = await oneOnOne();
    await choose(room.id, a, "REVEAL");
    await choose(room.id, b, "REVEAL");
    await prisma.user.update({
      where: { id: b.userId },
      data: {
        accountStatus: "ANON_RESTRICTED",
        anonRestrictedUntil: new Date(DUE.getTime() - 1000),
      },
    });
    expect(await resolve(room.id)).toMatchObject({ outcome: "TEAM_FORMED" });
  });
});

describe("TC-18: TEAM_CANDIDATE REVEAL + REVEAL", () => {
  it("(a) còn chỗ: CANDIDATE_JOINED, thêm MEMBER, tính lại status; thành viên thường cũng thấy danh tính", async () => {
    const { room, team, leader, member, candidate } = await teamRoom();
    await choose(room.id, leader, "REVEAL");
    await choose(room.id, candidate, "REVEAL");

    const result = await resolve(room.id);

    expect(result).toMatchObject({ outcome: "CANDIDATE_JOINED", teamId: team.id });
    const members = await prisma.teamMember.findMany({ where: { teamId: team.id, leftAt: null } });
    expect(members).toHaveLength(3);
    expect(members.find((m) => m.userId === candidate.userId)?.role).toBe("MEMBER");
    expect((await prisma.team.findUniqueOrThrow({ where: { id: team.id } })).status).toBe(
      "ELIGIBLE",
    );
    const viewForMember = await findDropRoomOutcome(prisma, room.id, member.userId);
    expect(viewForMember?.result?.revealedMembers.map((m) => m.userId).sort()).toEqual(
      [leader.userId, candidate.userId].sort(),
    );
  });

  it("(b) đội vừa đủ max_team_size trong lúc thảo luận: CONNECTION_SAVED, không ghi team_members", async () => {
    const { room, team, leader, candidate } = await teamRoom();
    await choose(room.id, leader, "REVEAL");
    await choose(room.id, candidate, "REVEAL");
    for (let i = 0; i < 2; i += 1) {
      await prisma.teamMember.create({
        data: {
          teamId: team.id,
          competitionId,
          userId: await createUser("A"),
          universityId: uni.A,
          role: "MEMBER",
        },
      });
    }
    const result = await resolve(room.id);
    expect(result).toMatchObject({ outcome: "CONNECTION_SAVED", fallbackReasons: ["TEAM_FULL"] });
    expect(
      await prisma.teamMember.count({ where: { teamId: team.id, userId: candidate.userId } }),
    ).toBe(0);
  });

  it("(b) đổi Trưởng nhóm: hạ xuống CONNECTION_SAVED", async () => {
    const { room, team, leader, member, candidate } = await teamRoom();
    await choose(room.id, leader, "REVEAL");
    await choose(room.id, candidate, "REVEAL");
    await prisma.teamMember.updateMany({
      where: { teamId: team.id, userId: leader.userId },
      data: { role: "MEMBER" },
    });
    await prisma.teamMember.updateMany({
      where: { teamId: team.id, userId: member.userId },
      data: { role: "LEADER" },
    });
    expect(await resolve(room.id)).toMatchObject({
      outcome: "CONNECTION_SAVED",
      fallbackReasons: ["LEADER_CHANGED"],
    });
  });

  it("(b) đội đã rút: ENDED; ứng viên bị đình chỉ: ENDED", async () => {
    const withdrawn = await teamRoom();
    await choose(withdrawn.room.id, withdrawn.leader, "REVEAL");
    await choose(withdrawn.room.id, withdrawn.candidate, "REVEAL");
    await prisma.team.update({ where: { id: withdrawn.team.id }, data: { status: "WITHDRAWN" } });
    expect(await resolve(withdrawn.room.id)).toMatchObject({ outcome: "ENDED" });

    const suspended = await teamRoom();
    await choose(suspended.room.id, suspended.leader, "REVEAL");
    await choose(suspended.room.id, suspended.candidate, "REVEAL");
    await prisma.user.update({
      where: { id: suspended.candidate.userId },
      data: { accountStatus: "SUSPENDED" },
    });
    expect(await resolve(suspended.room.id)).toMatchObject({ outcome: "ENDED" });
  });

  it("(b) ứng viên đã vào đội khác: CONNECTION_SAVED", async () => {
    const { room, leader, candidate } = await teamRoom();
    await choose(room.id, leader, "REVEAL");
    await choose(room.id, candidate, "REVEAL");
    const other = await prisma.team.create({
      data: { competitionId, name: `Đội khác ${counter}`, source: "DIRECT" },
    });
    await prisma.teamMember.create({
      data: {
        teamId: other.id,
        competitionId,
        userId: candidate.userId,
        universityId: uni.B,
        role: "LEADER",
      },
    });
    expect(await resolve(room.id)).toMatchObject({
      outcome: "CONNECTION_SAVED",
      fallbackReasons: ["ALREADY_IN_TEAM"],
    });
  });

  it("T-099: nhận ứng viên giữ nguyên source, createdFromRoomId, projectSummary và bản nháp hồ sơ đã có; chưa đủ QT3 giữ RECRUITING", async () => {
    const { room: originRoom, a: founderA, b: founderB } = await oneOnOne(["A", "A"]);
    await choose(originRoom.id, founderA, "REVEAL");
    await choose(originRoom.id, founderB, "REVEAL");
    const formed = await resolve(originRoom.id);
    if (formed.status !== "RESOLVED" || !formed.teamId) throw new Error("Thiếu đội gốc");

    const customSummary = "Bản tóm tắt đội đã chỉnh sửa thủ công";
    await prisma.team.update({
      where: { id: formed.teamId },
      data: { projectSummary: customSummary },
    });
    const round = await prisma.round.create({
      data: {
        competitionId,
        seq: 1,
        name: "Vòng 1",
        status: "OPEN",
        opensAt: new Date("2026-12-01T00:00:00Z"),
        submissionDeadline: new Date("2027-02-01T00:00:00Z"),
      },
    });
    const submission = await prisma.submission.create({
      data: { teamId: formed.teamId, roundId: round.id, currentVersionNo: 1 },
    });
    await prisma.submissionVersion.create({
      data: {
        submissionId: submission.id,
        versionNo: 1,
        content: { fields: { problemStatement: "Bản nháp đội đang soạn" }, links: [] },
        source: "MANUAL",
        createdById: founderA.userId,
      },
    });

    const teamCountBefore = await prisma.team.count();
    const session = await createSession();
    const recruitRoom = await prisma.dropRoom.create({
      data: {
        sessionId: session.id,
        kind: "TEAM_CANDIDATE",
        teamId: formed.teamId,
        discussionEndsAt: DISCUSSION_ENDS,
        choiceEndsAt: CHOICE_ENDS,
      },
    });
    const existingLeader = await prisma.teamMember.findFirstOrThrow({
      where: { teamId: formed.teamId, role: "LEADER", leftAt: null },
    });
    const leaderSeat = await seat(
      session.id,
      recruitRoom.id,
      existingLeader.userId,
      "TEAM",
      true,
      "Tìm bạn chung chí hướng",
    );
    // Ứng viên cùng trường A -> đội vẫn chưa đủ min_universities = 2 => phải giữ RECRUITING.
    const sameSchoolCandidate = await seat(
      session.id,
      recruitRoom.id,
      await createUser("A"),
      "CANDIDATE",
      true,
      "Nhận định ứng viên",
    );
    await choose(recruitRoom.id, leaderSeat, "REVEAL");
    await choose(recruitRoom.id, sameSchoolCandidate, "REVEAL");

    const joined = await resolve(recruitRoom.id);

    expect(joined).toMatchObject({
      status: "RESOLVED",
      outcome: "CANDIDATE_JOINED",
      teamId: formed.teamId,
    });
    expect(await prisma.team.count()).toBe(teamCountBefore);
    const refreshed = await prisma.team.findUniqueOrThrow({ where: { id: formed.teamId } });
    expect(refreshed).toMatchObject({
      source: "DROP_SESSION",
      createdFromRoomId: originRoom.id,
      projectSummary: customSummary,
      status: "RECRUITING",
    });
    expect(
      await prisma.teamMember.count({
        where: { teamId: formed.teamId, userId: sameSchoolCandidate.userId, leftAt: null },
      }),
    ).toBe(1);
    const savedVersion = await prisma.submissionVersion.findUniqueOrThrow({
      where: { submissionId_versionNo: { submissionId: submission.id, versionNo: 1 } },
    });
    expect(savedVersion.content).toEqual({
      fields: { problemStatement: "Bản nháp đội đang soạn" },
      links: [],
    });
  });
});

describe("chốt đúng một lần", () => {
  it("chưa đến hạn thì không chốt; kết thúc sớm thì chốt ENDED dù đã chọn REVEAL", async () => {
    const early = await oneOnOne();
    await choose(early.room.id, early.a, "REVEAL");
    await choose(early.room.id, early.b, "REVEAL");
    expect(await resolve(early.room.id, new Date(CHOICE_ENDS.getTime() - 1))).toEqual({
      status: "NOT_DUE",
    });
    await prisma.dropRoom.update({
      where: { id: early.room.id },
      data: { status: "ENDED_EARLY", closedAt: DISCUSSION_ENDS },
    });
    expect(await resolve(early.room.id, DISCUSSION_ENDS)).toMatchObject({ outcome: "ENDED" });
    expect((await prisma.dropRoom.findUniqueOrThrow({ where: { id: early.room.id } })).status).toBe(
      "ENDED_EARLY",
    );
  });

  it("nhiều lượt chốt đồng thời (REST, WS, Worker) chỉ tạo một kết quả", async () => {
    const { room, a, b } = await oneOnOne();
    await choose(room.id, a, "REVEAL");
    await choose(room.id, b, "REVEAL");

    const results = await Promise.all(Array.from({ length: 6 }, () => resolve(room.id)));

    expect(results.filter((r) => r.status === "RESOLVED")).toHaveLength(1);
    expect(results.filter((r) => r.status === "ALREADY_RESOLVED")).toHaveLength(5);
    expect(
      await prisma.team.count({ where: { formedInDropRooms: { some: { id: room.id } } } }),
    ).toBe(1);
    expect(await prisma.teamMember.count({ where: { userId: { in: [a.userId, b.userId] } } })).toBe(
      2,
    );
    expect(await prisma.takeawayCard.count({ where: { roomId: room.id } })).toBe(2);
  });

  it("hai phòng dùng chung một người không tạo hai đội cho người đó", async () => {
    const first = await oneOnOne();
    const second = await oneOnOne();
    // Cùng một người ngồi ở phòng thứ hai (hai phiên khác nhau).
    await prisma.dropParticipant.update({
      where: { id: second.a.participantId },
      data: { userId: first.a.userId },
    });
    for (const r of [first, second]) {
      await choose(r.room.id, r.a, "REVEAL");
      await choose(r.room.id, r.b, "REVEAL");
    }
    const results = await Promise.all([resolve(first.room.id), resolve(second.room.id)]);
    expect(results.map((r) => (r.status === "RESOLVED" ? r.outcome : r.status)).sort()).toEqual([
      "CONNECTION_SAVED",
      "TEAM_FORMED",
    ]);
    expect(await prisma.teamMember.count({ where: { userId: first.a.userId, leftAt: null } })).toBe(
      1,
    );
  });

  it("job quét chốt phòng đến hạn, báo Realtime một lần, chạy lại không làm gì thêm", async () => {
    const { room, a, b } = await oneOnOne();
    await choose(room.id, a, "SAVE_CONNECTION");
    await choose(room.id, b, "REVEAL");
    const published: string[] = [];
    const errors: string[] = [];
    const jobs = createDropRoomOutcomeJobs({
      prisma: () => prisma,
      logger: { info: () => {}, error: (m) => errors.push(m) },
      publish: (id) => {
        published.push(id);
        return Promise.resolve();
      },
      now: () => DUE,
    });

    await jobs.sweep();
    await jobs.sweep();

    expect(published.filter((id) => id === room.id)).toHaveLength(1);
    expect(await prisma.savedConnection.count({ where: { roomId: room.id } })).toBe(1);
    expect(errors).toEqual([]);
  });

  it("báo Realtime lỗi không làm mất kết quả đã commit", async () => {
    const { room } = await oneOnOne();
    const errors: string[] = [];
    const jobs = createDropRoomOutcomeJobs({
      prisma: () => prisma,
      logger: { info: () => {}, error: (m) => errors.push(m) },
      publish: () => Promise.reject(new Error("redis down")),
      now: () => DUE,
    });
    expect(await jobs.resolveRoom(room.id)).toBe("ENDED");
    expect((await prisma.dropRoom.findUniqueOrThrow({ where: { id: room.id } })).outcome).toBe(
      "ENDED",
    );
    expect(errors[0]).toContain("Realtime");
  });

  it("kênh kết nối hết hạn đúng 7 ngày sau lúc chốt", async () => {
    const { room, a, b } = await oneOnOne();
    await choose(room.id, a, "SAVE_CONNECTION");
    await choose(room.id, b, "SAVE_CONNECTION");
    await resolve(room.id);
    const connection = await prisma.savedConnection.findUniqueOrThrow({
      where: { roomId: room.id },
    });
    expect(connection.expiresAt.getTime() - connection.createdAt.getTime()).toBe(7 * 86_400_000);
    expect(connection.status).toBe("OPEN");
  });

  it("T-099: lỗi giữa transaction sau khi tạo Team rollback toàn bộ, không để lại đội, thành viên hay thẻ tổng kết dở dang", async () => {
    const { room, a, b } = await oneOnOne(["A", "B"]);
    await choose(room.id, a, "REVEAL");
    await choose(room.id, b, "REVEAL");
    // Tạo đội khác chứa a để bước tx.team.create thành công rồi bước tx.teamMember.createMany vướng
    // ux_one_team_per_competition giữa transaction, chứng minh Team vừa tạo bị rollback hoàn toàn.
    const blockingTeam = await prisma.team.create({
      data: { competitionId, name: `Đội chặn rollback ${counter}`, source: "DIRECT" },
    });
    await prisma.teamMember.create({
      data: {
        teamId: blockingTeam.id,
        competitionId,
        userId: a.userId,
        universityId: uni.A,
        role: "LEADER",
      },
    });
    const teamCountBefore = await prisma.team.count();
    await expect(
      resolveDropRoom(
        prisma,
        { roomId: room.id, now: DUE },
        {
          ...RULES,
          decide: () => ({
            outcome: "TEAM_FORMED",
            teamStatus: "ELIGIBLE",
            leaderUserId: a.userId,
            reasons: [],
          }),
        },
      ),
    ).rejects.toThrow(/ux_one_team_per_competition|Unique constraint/);

    expect(await prisma.team.count()).toBe(teamCountBefore);
    expect(await prisma.team.count({ where: { createdFromRoomId: room.id } })).toBe(0);
    expect(await prisma.teamMember.count({ where: { userId: b.userId } })).toBe(0);
    expect(await prisma.takeawayCard.count({ where: { roomId: room.id } })).toBe(0);
    expect(
      (await prisma.dropRoom.findUniqueOrThrow({ where: { id: room.id } })).outcome,
    ).toBeNull();
  });
});

describe("TC-16: gửi lựa chọn (API-51, WS-10)", () => {
  const submit = (roomId: string, userId: string, choice: DropChoice, now: Date) =>
    submitDropChoice(prisma, { roomId, userId, choice, now }, WINDOW);
  const inWindow = new Date(DISCUSSION_ENDS.getTime() + 30_000);

  it("thành viên thường của đội nhận FORBIDDEN, người ngoài nhận NOT_FOUND", async () => {
    const { room, member } = await teamRoom();
    expect(await submit(room.id, member.userId, "REVEAL", inWindow)).toEqual({
      status: "FORBIDDEN",
    });
    const outsider = await createUser("A");
    expect(await submit(room.id, outsider, "REVEAL", inWindow)).toEqual({ status: "NOT_FOUND" });
  });

  it("Trưởng nhóm đổi được lựa chọn, vẫn một bản ghi; gửi lặp không nhân bản", async () => {
    const { room, leader } = await teamRoom();
    expect(await submit(room.id, leader.userId, "REVEAL", inWindow)).toEqual({
      status: "ACCEPTED",
      choice: "REVEAL",
    });
    expect(await submit(room.id, leader.userId, "SAVE_CONNECTION", inWindow)).toEqual({
      status: "ACCEPTED",
      choice: "SAVE_CONNECTION",
    });
    await submit(room.id, leader.userId, "SAVE_CONNECTION", inWindow);
    const rows = await prisma.dropRevealChoice.findMany({ where: { roomId: room.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.choice).toBe("SAVE_CONNECTION");
  });

  it("chỉ nhận trong [discussion_ends_at, choice_ends_at): biên đúng mốc", async () => {
    const { room, a } = await oneOnOne();
    const at = (ms: number) => new Date(ms);
    expect((await submit(room.id, a.userId, "END", at(DISCUSSION_ENDS.getTime() - 1))).status).toBe(
      "WINDOW_CLOSED",
    );
    expect((await submit(room.id, a.userId, "END", DISCUSSION_ENDS)).status).toBe("ACCEPTED");
    expect((await submit(room.id, a.userId, "END", at(CHOICE_ENDS.getTime() - 1))).status).toBe(
      "ACCEPTED",
    );
    expect((await submit(room.id, a.userId, "REVEAL", CHOICE_ENDS)).status).toBe("WINDOW_CLOSED");
    expect(
      (await prisma.dropRevealChoice.findMany({ where: { roomId: room.id } })).map((c) => c.choice),
    ).toEqual(["END"]);
  });

  it("phòng đã chốt hoặc kết thúc sớm không nhận lựa chọn nữa", async () => {
    const done = await oneOnOne();
    await resolve(done.room.id);
    expect((await submit(done.room.id, done.a.userId, "REVEAL", inWindow)).status).toBe(
      "WINDOW_CLOSED",
    );
    const early = await oneOnOne();
    await prisma.dropRoom.update({ where: { id: early.room.id }, data: { status: "ENDED_EARLY" } });
    expect((await submit(early.room.id, early.a.userId, "REVEAL", inWindow)).status).toBe(
      "WINDOW_CLOSED",
    );
  });

  it("người đã rời phòng không gửi được", async () => {
    const { room, a } = await oneOnOne();
    await prisma.dropParticipant.update({
      where: { id: a.participantId },
      data: { leftAt: DISCUSSION_ENDS },
    });
    expect(await submit(room.id, a.userId, "REVEAL", inWindow)).toEqual({ status: "NOT_FOUND" });
  });

  it("kết quả trước khi chốt: API-52 chưa có outcome và không lộ lựa chọn của bên kia", async () => {
    const { room, a, b } = await oneOnOne();
    await submit(room.id, a.userId, "REVEAL", inWindow);
    const view = await findDropRoomOutcome(prisma, room.id, b.userId);
    expect(view?.result).toBeNull();
    expect(JSON.stringify(view)).not.toContain("REVEAL");
    expect(await findDropRoomOutcome(prisma, room.id, await createUser("A"))).toBeNull();
  });
});
