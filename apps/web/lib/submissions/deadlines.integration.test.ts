// API-174 (T-368): hạn nộp bài của các đội người dùng đang tham gia.
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, expect, it } from "vitest";

import { SESSION_COOKIE, createSession } from "@/lib/auth/session";

import { submissionDeadlineRoutes } from "./deadline-handlers";

const NOW = new Date("2026-12-21T05:00:00.000Z");
const HOUR = 3_600_000;
let db: IsolatedTestDatabase;
let factories: TestFactories;
let list: ReturnType<typeof submissionDeadlineRoutes>;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t368");
  factories = createTestFactories(db.prisma);
  list = submissionDeadlineRoutes(
    () => db.prisma,
    () => NOW,
  );
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

type Item = { teamName: string; roundName: string; submissionDeadline: string; state: string };

async function cookieFor(userId: string): Promise<string> {
  const { token } = await createSession(db.prisma, {
    userId,
    systemRole: "STUDENT",
    userAgent: "test",
    now: NOW,
  });
  return `${SESSION_COOKIE}=${token}`;
}

async function fetchDeadlines(cookie?: string, query = ""): Promise<Response> {
  return list(
    new Request(
      `http://localhost/api/v1/me/submission-deadlines${query}`,
      cookie ? { headers: { cookie } } : {},
    ),
  );
}

async function setup() {
  const uni = await factories.university();
  const student = (name: string) =>
    factories.user({ fullName: name, universityId: uni.id, verificationStatus: "DOMAIN_VERIFIED" });
  const [me, other, staff] = await Promise.all([
    student("Tôi"),
    student("Đội khác"),
    student("BTC"),
  ]);
  const unit = await factories.organizerUnit({
    universityId: uni.id,
    contactUserId: staff.id,
    status: "APPROVED",
  });
  const competition = (title: string, status = "PUBLISHED") =>
    factories.competition({ organizerUnitId: unit.id, createdById: staff.id, status, title });
  const round = (
    competitionId: string,
    seq: number,
    name: string,
    deadlineInHours: number,
    status = "OPEN",
  ) =>
    db.prisma.round.create({
      data: {
        competitionId,
        seq,
        name,
        status,
        opensAt: new Date(NOW.getTime() - 48 * HOUR),
        submissionDeadline: new Date(NOW.getTime() + deadlineInHours * HOUR),
      },
    });
  const team = async (competitionId: string, name: string, userId: string, status = "ELIGIBLE") => {
    const created = await db.prisma.team.create({
      data: { competitionId, name, status, source: "DIRECT" },
    });
    await db.prisma.teamMember.create({
      data: { teamId: created.id, competitionId, userId, universityId: uni.id, role: "LEADER" },
    });
    return created;
  };

  // Cuộc thi A: vòng 1 mở, hạn 30 giờ, đội của tôi có bản nháp.
  const a = await competition("Cuộc thi A");
  const a1 = await round(a.id, 1, "A vòng 1", 30);
  const teamA = await team(a.id, "Đội A", me.id);
  await db.prisma.submission.create({
    data: { teamId: teamA.id, roundId: a1.id, status: "DRAFT" },
  });
  // Đội khác cùng cuộc thi A: không được hiện cho tôi.
  await team(a.id, "Đội người khác", other.id);

  // Cuộc thi B: vòng 1 đã hết hạn, vòng 2 mở hạn 5 giờ; đội tôi đi tiếp và đã nộp.
  const b = await competition("Cuộc thi B");
  const b1 = await round(b.id, 1, "B vòng 1", -10, "DONE");
  const b2 = await round(b.id, 2, "B vòng 2", 5);
  const teamB = await team(b.id, "Đội B", me.id);
  await db.prisma.competitionResult.create({
    data: {
      competitionId: b.id,
      roundId: b1.id,
      teamId: teamB.id,
      status: "PUBLISHED",
      outcome: "ADVANCED",
      publishedAt: NOW,
    },
  });
  await db.prisma.submission.create({
    data: { teamId: teamB.id, roundId: b2.id, status: "SUBMITTED" },
  });

  // Cuộc thi C: vòng 2 mở nhưng đội tôi không đi tiếp → không hiện.
  const c = await competition("Cuộc thi C");
  await round(c.id, 1, "C vòng 1", -10, "DONE");
  await round(c.id, 2, "C vòng 2", 10);
  await team(c.id, "Đội C", me.id);

  // Cuộc thi D: vòng mở nhưng tôi đã rời đội → không hiện.
  const d = await competition("Cuộc thi D");
  await round(d.id, 1, "D vòng 1", 12);
  const teamD = await team(d.id, "Đội D", me.id);
  await db.prisma.teamMember.updateMany({ where: { teamId: teamD.id }, data: { leftAt: NOW } });

  // Cuộc thi E: đội đã rút → không hiện. Cuộc thi F: vòng chưa mở → không hiện.
  const e = await competition("Cuộc thi E");
  await round(e.id, 1, "E vòng 1", 8);
  await team(e.id, "Đội E", me.id, "WITHDRAWN");
  const f = await competition("Cuộc thi F");
  await round(f.id, 1, "F vòng 1", 6, "UPCOMING");
  await team(f.id, "Đội F", me.id);

  return { me, other };
}

it("trả đúng hạn của đội mình, còn hạn, sắp theo hạn gần nhất, kèm trạng thái bài", async () => {
  const { me, other } = await setup();
  const res = await fetchDeadlines(await cookieFor(me.id));
  expect(res.status).toBe(200);
  const { data } = (await res.json()) as { data: Item[] };
  expect(data.map(({ teamName, roundName, state }) => ({ teamName, roundName, state }))).toEqual([
    { teamName: "Đội B", roundName: "B vòng 2", state: "SUBMITTED" },
    { teamName: "Đội A", roundName: "A vòng 1", state: "DRAFT" },
  ]);
  expect(data[0]!.submissionDeadline).toBe(new Date(NOW.getTime() + 5 * HOUR).toISOString());

  const limited = (await (await fetchDeadlines(await cookieFor(me.id), "?limit=1")).json()) as {
    data: Item[];
  };
  expect(limited.data.map((i) => i.teamName)).toEqual(["Đội B"]);

  const others = (await (await fetchDeadlines(await cookieFor(other.id))).json()) as {
    data: Item[];
  };
  expect(others.data).toEqual([
    expect.objectContaining({ teamName: "Đội người khác", state: "NOT_STARTED" }),
  ]);
});

it("khách nhận 401, limit ngoài khoảng nhận 400", async () => {
  expect((await fetchDeadlines()).status).toBe(401);
  const user = await factories.user();
  expect((await fetchDeadlines(await cookieFor(user.id), "?limit=0")).status).toBe(400);
  expect((await fetchDeadlines(await cookieFor(user.id), "?limit=21")).status).toBe(400);
  expect(await (await fetchDeadlines(await cookieFor(user.id))).json()).toEqual({ data: [] });
});
