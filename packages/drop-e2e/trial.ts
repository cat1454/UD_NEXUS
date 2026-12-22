import { expect } from "vitest";
import { CONSENT_POLICY_VERSION, dropRoomDetailSchema } from "@ud-nexus/core";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { createSession } from "../../apps/web/lib/auth/session";
import { api, at, type startScenario } from "./harness";

type Scenario = Awaited<ReturnType<typeof startScenario>>;
export const prompt = "Làm sao giảm lượng thực phẩm bị bỏ phí trong căng tin sinh viên?";
const first =
  "Tôi muốn khảo sát thói quen ăn trưa để thử bán phần ăn nhỏ hơn với giá phù hợp cho sinh viên.";
const second =
  "Dữ liệu số suất đã bán từ các tuần trước giúp bếp dự báo nhu cầu và điều chỉnh nguyên liệu mỗi ngày.";
const question = "Bạn sẽ đo hiệu quả của thử nghiệm đầu tiên như thế nào?";
export const uuid: unknown = expect.stringMatching(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);

export async function trial(s: Scenario, teamRoom = false) {
  const { prisma } = s;
  const f = createTestFactories(prisma);
  const school = await f.university();
  const otherSchool = await f.university();
  async function login(university = school, systemRole = "STUDENT") {
    const user = await f.user({
      universityId: university.id,
      verificationStatus: "DOMAIN_VERIFIED",
      systemRole,
    });
    const { token } = await createSession(prisma, {
      userId: user.id,
      systemRole,
      userAgent: "T-116",
      now: at(0),
    });
    await f.consentRecord({
      userId: user.id,
      purpose: "CHAT_HISTORY",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: at(0),
    });
    return {
      token,
      sessionId: (await prisma.authSession.findFirstOrThrow({ where: { userId: user.id } })).id,
      userId: user.id,
      universityId: university.id,
      email: user.email,
      fullName: user.fullName,
      universityName: university.name,
    };
  }
  const staff = await login(school, "STAFF");
  const unit = await f.organizerUnit({ universityId: school.id, contactUserId: staff.userId });
  await prisma.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: staff.userId, role: "LEAD" },
  });
  const { id: competitionId } = await f.competition({
    organizerUnitId: unit.id,
    createdById: staff.userId,
    status: "PUBLISHED",
    registrationDeadline: at(86_400_000),
    dropPrompt: prompt,
    dropPromptQuestions: [question],
    minTeamSize: teamRoom ? 3 : 2,
    maxTeamSize: 3,
    minUniversities: 2,
  });
  const a = await login();
  const b = await login(otherSchool);
  const mate = await login();
  const outside = await login(otherSchool);

  const created = await api(
    staff,
    "/organizer/competitions/" + competitionId + "/drop-sessions",
    "POST",
    { isTrial: true },
    201,
  );
  expect(created).toEqual({
    sessionId: uuid,
    isTrial: true,
    status: "COLLECTING",
    startsAt: at(0).toISOString(),
  });
  const { sessionId } = created as { sessionId: string };
  expect(await prisma.dropSession.findUniqueOrThrow({ where: { id: sessionId } })).toMatchObject({
    isTrial: true,
    competitionId,
    startsAt: at(0),
  });
  const path = "/drop-sessions/" + sessionId + "/registrations";
  const me = path + "/me";
  const teamId = teamRoom
    ? (
        await prisma.team.create({
          data: { competitionId, source: "DIRECT", name: "Bếp xanh", status: "RECRUITING" },
        })
      ).id
    : null;
  function member(person: typeof a, role = "MEMBER") {
    return {
      competitionId,
      teamId: teamId!,
      userId: person.userId,
      universityId: person.universityId,
      role,
      joinedAt: at(0),
    };
  }
  if (teamId) await prisma.teamMember.createMany({ data: [member(a, "LEADER"), member(mate)] });
  const individual = { kind: "INDIVIDUAL", statement: second, strengthAxis: "TECH_DATA" };
  async function register(person: typeof a) {
    const team = person === a && teamId !== null;
    const fields = team
      ? { neededAxis: "TECH_DATA" }
      : { strengthAxis: person === a ? "BUSINESS_MODEL" : "TECH_DATA" };
    const statement = person === a ? first : second;
    const kind = team ? { kind: "TEAM", teamId } : { kind: "INDIVIDUAL" };
    const saved = await api(person, path, "POST", { ...kind, ...fields, statement }, 201);
    expect(saved).toEqual({
      registrationId: uuid,
      filterStatus: "ACCEPTED",
      filterReasons: [],
      confirmedAt: null,
    });
    const confirmed = await api(person, me, "PATCH", { ...fields, statement, confirm: true });
    expect(confirmed).toEqual({ ...(saved as object), confirmedAt: at(0).toISOString() });
    expect(await api(person, me)).toMatchObject({
      ...(confirmed as object),
      ...kind,
      ...fields,
      statement,
      roomId: null,
      sessionStatus: "COLLECTING",
    });
  }
  async function match() {
    await s.advance(120_000);
    await expect(s.match(sessionId)).rejects.toMatchObject({ runAt: at(150_000) });
    expect(await api(a, me)).toMatchObject({ sessionStatus: "MATCHING", roomId: null });
    await s.advance(149_999);
    await expect(s.match(sessionId)).rejects.toMatchObject({ runAt: at(150_000) });
    await s.advance(150_000);
    await s.match(sessionId);
    await s.match(sessionId);
  }
  function anonymous(payload: unknown) {
    const json = JSON.stringify(payload);
    for (const person of [a, b, mate]) {
      for (const value of [
        person.userId,
        person.fullName,
        person.email,
        person.universityId,
        person.universityName,
      ]) {
        expect(json).not.toContain(value);
      }
    }
    expect(json).not.toMatch(
      /"(?:userId|email|fullName|universityName|universityId|revealedMembers|choice|REVEAL|SAVE_CONNECTION|END)"/,
    );
  }
  async function open() {
    await register(a);
    await register(b);
    await match();
    const kind = teamId ? "TEAM_CANDIDATE" : "ONE_ON_ONE";
    const rooms = await prisma.dropRoom.findMany();
    expect(rooms).toMatchObject([
      {
        kind,
        sessionId,
        teamId,
        discussionEndsAt: at(630_000),
        choiceEndsAt: at(720_000),
        outcome: null,
      },
    ]);
    const roomId = rooms[0]!.id;
    const room = "/drop-rooms/" + roomId;
    for (const person of [a, b]) {
      expect(await api(person, me)).toMatchObject({
        roomId,
        sessionStatus: "DISCUSSING",
        priorityNextSession: false,
      });
    }
    async function state(actor: typeof a) {
      const data = await api(actor, room);
      anonymous(data);
      const detail = dropRoomDetailSchema.parse(data);
      expect(data).toEqual(detail);
      return detail;
    }
    const left = await state(a);
    const right = await state(b);
    expect(left).toMatchObject({
      kind,
      roomId,
      status: "DISCUSSING",
      serverTime: at(150_000).toISOString(),
      phaseEndsAt: at(630_000).toISOString(),
      me: { side: teamId ? "TEAM" : "SOLO", isDecider: true },
      candidateStatement: second,
      teamIntro: null,
    });
    expect(right).toMatchObject({
      kind,
      roomId,
      me: { side: teamId ? "CANDIDATE" : "SOLO", isDecider: true },
      candidateStatement: teamId ? null : first,
      teamIntro: teamId ? first : null,
    });
    expect(new Set(left.participants.map((p) => p.alias)).size).toBe(teamId ? 3 : 2);
    expect(left.me.alias).not.toBe(right.me.alias);
    if (teamId)
      expect(await state(mate)).toMatchObject({
        me: { side: "TEAM", isDecider: false },
        candidateStatement: second,
      });
    await api(outside, room, "GET", undefined, 404, "NOT_FOUND");
    return { room, roomId, state, right };
  }
  return {
    a,
    b,
    mate,
    outside,
    competitionId,
    sessionId,
    teamId,
    member,
    individual,
    path,
    me,
    open,
    match,
    register,
    anonymous,
    question,
  };
}
