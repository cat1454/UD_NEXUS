import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import {
  DROP_EVENTS,
  RATE_LIMIT_RULES,
  channelMessageIdempotencyKey,
  dropRoomOutcomeSchema,
  dropRoomStateSchema,
  rateLimitKey,
  type DropChoice,
} from "@ud-nexus/core";
import { connectDrop, emit, join } from "../../apps/realtime/src/testing/drop-room";
import { nextEvent } from "../../apps/realtime/src/testing/harness";
import { api, at, startScenario, startSuite, stopSuite } from "./harness";
import { prompt, trial, uuid } from "./trial";

let suite: Awaited<ReturnType<typeof startSuite>>;
let s: Awaited<ReturnType<typeof startScenario>>;
beforeAll(async () => {
  suite = await startSuite();
}, 120_000);
afterAll(async () => {
  if (suite) await stopSuite(suite);
}, 30_000);
beforeEach(async () => {
  s = await startScenario(suite);
  return s.close;
}, 30_000);

type Trial = Awaited<ReturnType<typeof trial>>;
type Actor = Trial["a"];
async function choose(person: Actor, room: string, choice: DropChoice) {
  expect(await api(person, room + "/choice", "PUT", { choice })).toEqual({
    accepted: true,
    choice,
  });
}

async function checkChannel(t: Trial, id: string, peerAlias: string) {
  const { a, b, outside, anonymous } = t;
  const list = "/saved-connections";
  const channel = list + "/" + id;
  const messages = channel + "/messages";
  const entry = {
    savedConnectionId: id,
    peerAlias,
    status: "OPEN",
    expiresAt: at(720_000 + 7 * 86_400_000).toISOString(),
    unreadCount: 0,
    lastMessage: null,
  };
  expect(await api(a, list)).toEqual([entry]);
  await api(outside, messages, "GET", undefined, 404, "NOT_FOUND");
  const clientMsgId = randomUUID();
  const text = "Cùng tổng hợp số liệu sau buổi thử nghiệm nhé.";
  s.keys.push(
    channelMessageIdempotencyKey(b.userId, "SAVED", id, clientMsgId),
    rateLimitKey(RATE_LIMIT_RULES.savedChannelMessage, "user:" + b.userId),
  );
  const sent = await api(b, messages, "POST", { clientMsgId, text }, 201);
  expect(sent).toEqual({ messageId: uuid });
  const sentAt = at(720_001).toISOString();
  const updated = {
    ...entry,
    unreadCount: 1,
    lastMessage: { preview: text, sentAt, isMine: false },
  };
  expect(await api(a, list)).toEqual([updated]);
  const page = await api(a, messages);
  anonymous(page);
  expect(page).toMatchObject({
    data: [{ ...(sent as object), text, createdAt: sentAt, isMine: false, alias: peerAlias }],
    nextCursor: null,
  });
  expect(await api(b, channel + "/close", "POST")).toEqual({ status: "CLOSED" });
  expect(await api(a, list)).toEqual([{ ...updated, status: "CLOSED" }]);
}

it.each([
  ["A", "ONE_ON_ONE", "REVEAL", "TEAM_FORMED", false],
  ["B", "ONE_ON_ONE", "SAVE_CONNECTION", "CONNECTION_SAVED", false],
  ["B", "ONE_ON_ONE", "không chọn", "ENDED", false],
  ["C", "TEAM_CANDIDATE", "REVEAL", "CANDIDATE_JOINED", false],
  ["D", "TEAM_CANDIDATE", "SAVE_CONNECTION", "CONNECTION_SAVED", false],
  ["D (đủ người khi chốt)", "TEAM_CANDIDATE", "REVEAL", "CONNECTION_SAVED", true],
] as const)(
  "%s · %s · REVEAL + %s → %s",
  async (_, kind, second, expected, full) => {
    const teamRoom = kind === "TEAM_CANDIDATE";
    const { prisma, advance, outcomes, node } = s;
    const t = await trial(s, teamRoom);
    const { a, b, mate, outside, teamId, anonymous } = t;
    const { room, roomId, state, right } = await t.open();
    const peer = await connectDrop(node, b);
    const sender = await connectDrop(node, a);
    const events: { event: string; body: unknown }[] = [];
    peer.onAny((event: string, body: unknown) => events.push({ event, body }));
    expect(await join(peer, roomId)).toEqual(await state(b));
    const [joined, ack] = await Promise.all([
      nextEvent(
        peer,
        DROP_EVENTS.roomState,
        (payload) =>
          dropRoomStateSchema.safeParse(payload).data?.participants.filter((p) => p.online)
            .length === 2,
      ),
      join(sender, roomId),
    ]);
    expect(ack).toEqual(await state(a));
    expect(joined).toMatchObject({ roomId, me: right.me, status: "DISCUSSING" });

    await advance(629_999);
    expect((await state(a)).status).toBe("DISCUSSING");
    await api(a, room + "/choice", "PUT", { choice: "REVEAL" }, 409, "CHOICE_WINDOW_CLOSED");
    await advance(630_000);
    const timing = {
      serverTime: at(630_000).toISOString(),
      phaseEndsAt: at(720_000).toISOString(),
    };
    expect(await state(b)).toMatchObject({ ...timing, status: "CHOOSING" });
    expect(await emit(peer, DROP_EVENTS.syncTime, { roomId })).toEqual({
      ...timing,
      remainingSeconds: 90,
    });
    if (teamRoom) await api(mate, room + "/choice", "PUT", { choice: "REVEAL" }, 403, "FORBIDDEN");
    expect(await emit(sender, DROP_EVENTS.submitChoice, { roomId, choice: "END" })).toEqual({
      accepted: true,
    });
    if (second !== "không chọn") await choose(b, room, second);
    // Một thành viên khác đã chiếm chỗ cuối cùng trước khi chốt.
    if (full)
      await prisma.$transaction([
        prisma.teamMember.create({ data: { ...t.member(outside), joinedAt: at(630_000) } }),
        prisma.team.update({ where: { id: teamId! }, data: { status: "ELIGIBLE" } }),
      ]);
    await advance(719_999);
    await choose(a, room, "REVEAL");
    expect(await prisma.dropRevealChoice.count()).toBe(second === "không chọn" ? 1 : 2);
    expect(await outcomes.sweep()).toBe(0);
    await api(b, room + "/outcome", "GET", undefined, 409, "CONFLICT");
    expect((await state(b)).status).toBe("CHOOSING");
    // Ack trên cùng kết nối sau PUT làm mốc quan sát, không chờ bằng sleep.
    expect(await emit(peer, DROP_EVENTS.syncTime, { roomId })).toMatchObject({
      remainingSeconds: 1,
    });
    anonymous(events);

    await advance(720_000);
    await api(b, room + "/choice", "PUT", { choice: "END" }, 409, "CHOICE_WINDOW_CLOSED");
    const pushed = nextEvent(peer, DROP_EVENTS.roomOutcome);
    const [count, message] = await Promise.all([outcomes.sweep(), pushed]);
    const published = events.findIndex(({ event }) => event === DROP_EVENTS.roomOutcome);
    expect(published).toBeGreaterThan(0);
    anonymous(events.slice(0, published));
    expect(count).toBe(1);
    await advance(720_001);
    await api(a, room + "/choice", "PUT", { choice: "END" }, 409, "CHOICE_WINDOW_CLOSED");
    expect(await outcomes.sweep()).toBe(0);
    expect(await outcomes.resolveRoom(roomId)).toBeNull();
    // API-52 cũng tự chốt phòng đến hạn. Kiểm tra Worker trước khi đọc API.
    expect(
      await prisma.dropSession.findUniqueOrThrow({ where: { id: t.sessionId } }),
    ).toMatchObject({ status: "CLOSED", closedAt: at(720_000) });
    expect(await prisma.dropRoom.findMany()).toMatchObject([
      { id: roomId, status: "CLOSED", outcome: expected },
    ]);
    const participants = teamRoom ? [a, mate, b] : [a, b];
    const saved = expected === "CONNECTION_SAVED";
    const reveal = expected === "TEAM_FORMED" || expected === "CANDIDATE_JOINED";
    const teams = await prisma.team.findMany({ include: { members: true } });
    const connections = await prisma.savedConnection.findMany();
    expect(connections).toHaveLength(saved ? 1 : 0);
    expect(teams).toHaveLength(teamRoom || reveal ? 1 : 0);
    expect(await prisma.takeawayCard.count()).toBe(participants.length);
    await api(outside, room + "/outcome", "GET", undefined, 404, "NOT_FOUND");
    for (const viewer of participants) {
      const result = await api(viewer, room + "/outcome");
      const parsed = dropRoomOutcomeSchema.parse(result);
      if (viewer === b) expect(message).toEqual(result);
      const others = participants
        .filter((p) => p !== viewer)
        .map(({ userId, fullName, universityName }) => ({ userId, fullName, universityName }));
      if (!reveal) anonymous(result);
      expect(result).toEqual({
        outcome: expected,
        teamId: reveal ? teams[0]!.id : null,
        takeawayCardId: uuid,
        savedConnectionId: saved ? connections[0]!.id : null,
        ...(reveal ? { revealedMembers: expect.arrayContaining(others) as unknown } : {}),
      });
      if (reveal) expect(parsed.revealedMembers).toHaveLength(others.length);
      expect(await api(viewer, "/me/takeaway-cards")).toMatchObject({
        data: [{ takeawayCardId: parsed.takeawayCardId, roomId, prompt, isPublic: false }],
      });
    }
    expect(await api(outside, "/me/takeaway-cards")).toMatchObject({ data: [] });
    if (teams.length) {
      const team = teams[0]!;
      expect(team).toMatchObject({
        id: teamId ?? uuid,
        source: teamRoom ? "DIRECT" : "DROP_SESSION",
        createdFromRoomId: teamRoom ? null : roomId,
        status: reveal || full ? "ELIGIBLE" : "RECRUITING",
      });
      const members = reveal ? participants : full ? [a, mate, outside] : [a, mate];
      expect(team.members).toHaveLength(members.length);
      expect(team.members.filter((m) => m.role === "LEADER")).toHaveLength(1);
      expect(new Set(team.members.map((m) => m.universityId)).size).toBe(reveal || full ? 2 : 1);
      for (const person of members)
        expect(team.members).toContainEqual(
          expect.objectContaining({
            userId: person.userId,
            universityId: person.universityId,
            ...(teamRoom ? { role: person === a ? "LEADER" : "MEMBER" } : {}),
            leftAt: null,
          }),
        );
      if (reveal)
        expect(await api(b, "/teams/" + team.id)).toMatchObject({
          teamId: team.id,
          status: "ELIGIBLE",
        });
    }
    if (saved && !teamRoom) await checkChannel(t, connections[0]!.id, right.me.alias);
  },
  30_000,
);

it("E · hủy, lọc, thiếu xác nhận và quá hạn → POSTPONED, chỉ ưu tiên người hợp lệ", async () => {
  const { prisma, advance, match } = s;
  const t = await trial(s);
  const { a, b, mate, outside, path, me, individual, sessionId, competitionId } = t;
  const official = await prisma.dropSession.create({
    data: { competitionId, startsAt: at(3_600_000), promptSnapshot: prompt, status: "SCHEDULED" },
  });
  expect(await api(a, "/drop-sessions?competitionId=" + competitionId)).toEqual([
    {
      sessionId: official.id,
      competitionId,
      startsAt: official.startsAt.toISOString(),
      status: "SCHEDULED",
      prompt,
      myRegistration: null,
    },
  ]);
  await api(outside, path, "POST", individual, 201);
  await api(outside, me, "DELETE", undefined, 204);
  await api(outside, me, "GET", undefined, 404, "NOT_FOUND");
  await prisma.consentRecord.updateMany({
    where: { userId: outside.userId },
    data: { withdrawnAt: at(0) },
  });
  await api(outside, path, "POST", individual, 403, "CONSENT_REQUIRED");
  await t.register(a);
  await api(
    mate,
    path,
    "POST",
    { ...individual, statement: "Ý ngắn", confirm: true },
    422,
    "STATEMENT_REJECTED",
  );
  expect(await api(mate, me)).toMatchObject({
    confirmedAt: null,
    filterStatus: "REJECTED",
    filterReasons: ["TOO_SHORT"],
  });
  await advance(119_999);
  await expect(match(sessionId)).rejects.toMatchObject({ runAt: at(120_000) });
  expect(await api(b, path, "POST", individual, 201)).toMatchObject({
    filterStatus: "ACCEPTED",
    confirmedAt: null,
  });
  await advance(120_000);
  await api(
    b,
    me,
    "PATCH",
    { statement: individual.statement, strengthAxis: individual.strengthAxis, confirm: true },
    409,
    "DROP_REGISTRATION_CLOSED",
  );
  await api(a, me, "DELETE", undefined, 409, "DROP_REGISTRATION_CLOSED");
  await t.match();
  await api(b, path, "POST", individual, 409, "DROP_REGISTRATION_CLOSED");
  expect(await prisma.dropRoom.count()).toBe(0);
  expect(await prisma.dropSession.findUniqueOrThrow({ where: { id: sessionId } })).toMatchObject({
    status: "POSTPONED",
    postponedReason: "NO_ROOM_MATCHED",
    randomSeed: 42n,
  });
  for (const actor of [a, b, mate])
    expect(await api(actor, me)).toMatchObject({
      sessionStatus: "POSTPONED",
      roomId: null,
      priorityNextSession: actor === a,
    });
}, 30_000);

it("F · vào lại ở giây 60, khôi phục qua API-50, mất kết nối quá hạn → ENDED_EARLY", async () => {
  const { node, advance, outcomes, prisma } = s;
  const { a, b, outside, open, anonymous, question } = await trial(s);
  const { roomId, state, right, room } = await open();
  const observer = await connectDrop(node, a);
  const peer = await connectDrop(node, b);
  const stranger = await connectDrop(node, outside);
  expect(await join(stranger, roomId)).toMatchObject({ errorCode: "NOT_FOUND" });
  const events: unknown[] = [];
  observer.onAny((event: string, body: unknown) => events.push({ event, body }));
  expect(await join(observer, roomId)).toMatchObject({ roomId });
  expect(await join(peer, roomId)).toEqual(await state(b));
  const generated = nextEvent(observer, DROP_EVENTS.messageCreated);
  await advance(241_000);
  expect(await generated).toMatchObject({
    kind: "SYSTEM_PROMPT",
    text: question,
    alias: "Hệ thống",
  });
  const left = nextEvent(observer, DROP_EVENTS.participantLeft);
  peer.disconnect();
  expect(await left).toEqual({
    alias: right.me.alias,
    reconnectDeadline: at(301_000).toISOString(),
  });
  await advance(301_000);
  const back = await connectDrop(node, b);
  const rejoined = nextEvent(observer, DROP_EVENTS.participantRejoined);
  const detail = await join(back, roomId);
  expect(await rejoined).toEqual({ alias: right.me.alias, reconnectDeadline: null });
  expect(detail).toEqual(await state(b));
  expect(detail).toMatchObject({
    me: right.me,
    messages: [{ kind: "SYSTEM_PROMPT", text: question }],
  });
  const gone = nextEvent(observer, DROP_EVENTS.participantLeft);
  back.disconnect();
  await gone;
  const early = nextEvent(observer, DROP_EVENTS.roomEndedEarly);
  await advance(361_001);
  expect(await early).toEqual({ reason: "PEER_LEFT" });
  expect((await state(a)).status).toBe("ENDED_EARLY");
  anonymous(events);
  expect(await outcomes.sweep()).toBe(1);
  expect(await api(a, room + "/outcome")).toEqual({
    outcome: "ENDED",
    teamId: null,
    savedConnectionId: null,
    takeawayCardId: uuid,
  });
  expect(await prisma.team.count()).toBe(0);
}, 30_000);
