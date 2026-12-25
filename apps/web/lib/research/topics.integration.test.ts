// API-208 đến API-214: đề tài gợi ý và đơn ứng tuyển trên PostgreSQL thật (ADR-58).
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { defaultResearchDeps } from "./deps";
import { getResearchProjectRoute } from "./read";
import {
  applyToTopicRoute,
  createResearchTopicRoute,
  decideTopicApplicationRoute,
  listResearchTopicsRoute,
  listTopicApplicationsRoute,
  updateResearchTopicRoute,
  withdrawTopicApplicationRoute,
} from "./topics";

const URL_BASE = "http://localhost/api/v1/research-topics";
const MAX_PROJECTS = 2;

let db: IsolatedTestDatabase;
let factory: TestFactories;
const deps = { ...defaultResearchDeps, prisma: () => db.prisma, advisorMaxProjects: MAX_PROJECTS };

const LIST = listResearchTopicsRoute(deps);
const CREATE = createResearchTopicRoute(deps);
const UPDATE = updateResearchTopicRoute(deps);
const APPLICATIONS = listTopicApplicationsRoute(deps);
const APPLY = applyToTopicRoute(deps);
const DECIDE = decideTopicApplicationRoute(deps);
const WITHDRAW = withdrawTopicApplicationRoute(deps);

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_topics");
  factory = createTestFactories(db.prisma);
});
beforeEach(async () => {
  await db.reset();
});
afterAll(async () => {
  await db?.drop();
});

type Headers = Record<string, string>;
/** Phần thân phản hồi mà các test dưới đây đọc. */
interface Body {
  readonly id: string;
  readonly status: string;
  readonly projectId: string;
  readonly errorCode: string;
  readonly data: readonly { readonly myApplication: unknown }[];
  readonly meta: { readonly total: number };
}
type Params = Record<string, string>;

async function login(user: { id: string; systemRole: string }): Promise<Headers> {
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-topics",
    now: new Date(),
  });
  return { cookie: `${SESSION_COOKIE}=${token}`, [CSRF_HEADER]: deriveCsrfToken(token) };
}

async function send(
  route: typeof LIST | typeof UPDATE,
  method: string,
  headers: Headers,
  options: { params?: Params; body?: unknown; query?: string } = {},
) {
  const request = new Request(`${URL_BASE}${options.query ?? ""}`, {
    method,
    headers: { ...headers, "content-type": "application/json" },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const response = await (
    route as (request: Request, context: { params: Promise<Params> }) => Promise<Response>
  )(request, { params: Promise.resolve(options.params ?? {}) });
  return { status: response.status, body: (await response.json()) as Body };
}

async function actors() {
  const university = await factory.university();
  const verified = { universityId: university.id, verificationStatus: "DOMAIN_VERIFIED" } as const;
  const lecturer = await factory.user({ systemRole: "STAFF", fullName: "Trần Văn Minh" });
  const student = await factory.user({ ...verified, fullName: "Phạm Minh Anh" });
  const other = await factory.user({ ...verified, fullName: "Lê Bình" });
  return {
    lecturer,
    student,
    other,
    asLecturer: await login(lecturer),
    asStudent: await login(student),
    asOther: await login(other),
  };
}

async function postTopic(headers: Headers, title = "Cảm biến giá rẻ"): Promise<string> {
  const { status, body } = await send(CREATE, "POST", headers, {
    body: { title, summary: "Đo ngập đô thị bằng cảm biến." },
  });
  expect(status).toBe(201);
  return body.id;
}

async function apply(headers: Headers, id: string): Promise<string> {
  const { status, body } = await send(APPLY, "POST", headers, {
    params: { id },
    body: { message: "Em đã học vi điều khiển." },
  });
  expect(status).toBe(201);
  return body.id;
}

const notices = async () =>
  (await db.prisma.outboxEvent.findMany({ where: { aggregateType: "RESEARCH_TOPIC" } })).map(
    ({ payload }) => {
      const { type, recipientIds } = payload as { type: string; recipientIds: string[] };
      return `${type}:${recipientIds.join(",")}`;
    },
  );

describe("API-208, 209: đăng và xem đề tài gợi ý", () => {
  it("giảng viên đăng, sinh viên thấy; số đơn chờ chỉ người đăng thấy", async () => {
    const { asLecturer, asStudent } = await actors();
    const id = await postTopic(asLecturer);
    await apply(asStudent, id);

    const open = await send(LIST, "GET", asStudent, { query: "?q=minh" });
    expect(open.body.data).toEqual([
      expect.objectContaining({
        id,
        advisorName: "Trần Văn Minh",
        pendingCount: null,
        myApplication: expect.objectContaining({ status: "PENDING" }) as unknown,
      }),
    ]);
    const mine = await send(LIST, "GET", asLecturer, { query: "?scope=mine" });
    expect(mine.body.data).toEqual([expect.objectContaining({ pendingCount: 1 })]);
    const applied = await send(LIST, "GET", asStudent, { query: "?scope=applied" });
    expect(applied.body.meta.total).toBe(1);
  });

  it("sinh viên không đăng được", async () => {
    const { asStudent } = await actors();
    const { status } = await send(CREATE, "POST", asStudent, {
      body: { title: "A", summary: "B" },
    });
    expect(status).toBe(403);
  });

  it("đề tài của người không còn là giảng viên không hiện và không ứng tuyển được", async () => {
    const { lecturer, asLecturer, asStudent } = await actors();
    const id = await postTopic(asLecturer);
    await db.prisma.user.update({ where: { id: lecturer.id }, data: { systemRole: "STUDENT" } });
    expect((await send(LIST, "GET", asStudent)).body.data).toEqual([]);
    const applied = await send(APPLY, "POST", asStudent, {
      params: { id },
      body: { message: "Em xin tham gia." },
    });
    expect(applied.status).toBe(409);
  });
});

describe("API-212, 214: ứng tuyển và rút đơn", () => {
  it("một đơn mỗi đề tài; rút rồi gửi lại được", async () => {
    const { lecturer, asLecturer, asStudent } = await actors();
    const id = await postTopic(asLecturer);
    const applicationId = await apply(asStudent, id);
    const again = { params: { id }, body: { message: "Gửi lại" } };
    expect((await send(APPLY, "POST", asStudent, again)).status).toBe(409);

    const params = { id, applicationId };
    expect((await send(WITHDRAW, "DELETE", asStudent, { params })).body.status).toBe("WITHDRAWN");
    expect((await send(WITHDRAW, "DELETE", asStudent, { params })).status).toBe(409);
    await apply(asStudent, id);
    expect(await notices()).toEqual(Array(2).fill(`RESEARCH_TOPIC_APPLIED:${lecturer.id}`));
  });

  it("chặn tài khoản chưa định danh, giảng viên, đề tài đã đóng và rút đơn của người khác", async () => {
    const { asLecturer, asStudent, asOther } = await actors();
    const id = await postTopic(asLecturer);
    const unverified = await login(await factory.user({ verificationStatus: "UNVERIFIED" }));
    const request = { params: { id }, body: { message: "Em xin tham gia." } };
    expect((await send(APPLY, "POST", unverified, request)).body.errorCode).toBe(
      "STUDENT_IDENTITY_REQUIRED",
    );
    expect((await send(APPLY, "POST", asLecturer, request)).status).toBe(403);

    const applicationId = await apply(asStudent, id);
    const params = { id, applicationId };
    expect((await send(WITHDRAW, "DELETE", asOther, { params })).status).toBe(404);
    await send(UPDATE, "PATCH", asLecturer, { params: { id }, body: { status: "CLOSED" } });
    expect((await send(APPLY, "POST", asOther, request)).status).toBe(409);
  });
});

describe("API-210, 211, 213: xử lý đơn", () => {
  it("nhận: tạo bản nháp do sinh viên chủ nhiệm, đóng đề tài và từ chối đơn còn lại", async () => {
    const { lecturer, student, other, asLecturer, asStudent, asOther } = await actors();
    const id = await postTopic(asLecturer);
    const applicationId = await apply(asStudent, id);
    await apply(asOther, id);
    const listed = await send(APPLICATIONS, "GET", asLecturer, { params: { id } });
    expect(listed.body.data).toEqual([
      expect.objectContaining({ applicantName: "Phạm Minh Anh", status: "PENDING" }),
      expect.objectContaining({ applicantName: "Lê Bình", status: "PENDING" }),
    ]);

    const params = { id, applicationId };
    const { status, body } = await send(DECIDE, "PATCH", asLecturer, {
      params,
      body: { accept: true },
    });
    expect(status).toBe(200);
    const project = await db.prisma.researchProject.findUniqueOrThrow({
      where: { id: body.projectId },
    });
    expect(project).toMatchObject({
      leadId: student.id,
      advisorId: lecturer.id,
      status: "DRAFT",
      title: "Cảm biến giá rẻ",
    });
    expect((await send(LIST, "GET", asOther)).body.data).toEqual([]);
    const result = await send(LIST, "GET", asOther, { query: "?scope=applied" });
    expect(result.body.data[0]?.myApplication).toMatchObject({
      status: "DECLINED",
      decisionReason: "Giảng viên đã nhận sinh viên khác cho đề tài này.",
    });
    expect(await notices()).toEqual(
      expect.arrayContaining([
        `RESEARCH_TOPIC_ACCEPTED:${student.id}`,
        `RESEARCH_TOPIC_DECLINED:${other.id}`,
      ]),
    );
    const again = await send(DECIDE, "PATCH", asLecturer, { params, body: { accept: false } });
    expect(again.status).toBe(409);
  });

  it("nhận nhiều hơn số suất thì chủ nhiệm được báo ngay trên bản nháp", async () => {
    const { lecturer, student, other, asLecturer, asStudent, asOther } = await actors();
    const unit = await factory.organizerUnit({ status: "APPROVED" });
    const advised = (leadId: string) =>
      db.prisma.researchProject.create({
        data: {
          leadId,
          advisorId: lecturer.id,
          unitId: unit.id,
          title: "Đề tài khác",
          summary: "S",
          question: "Q",
          objective: "O",
          method: "M",
          status: "ACTIVE",
        },
      });
    await advised(other.id);
    const accept = async (headers: Headers, title: string) => {
      const id = await postTopic(asLecturer, title);
      const applicationId = await apply(headers, id);
      const decided = await send(DECIDE, "PATCH", asLecturer, {
        params: { id, applicationId },
        body: { accept: true },
      });
      return decided.body.projectId;
    };
    const capacity = async (id: string) => {
      const response = await getResearchProjectRoute(deps)(
        new Request(`http://localhost/api/v1/research-projects/${id}`, { headers: asStudent }),
        { params: Promise.resolve({ id }) },
      );
      return ((await response.json()) as { advisorCapacity: string | null }).advisorCapacity;
    };

    const projectId = await accept(asStudent, "Đề tài một");
    expect(await capacity(projectId)).toBeNull();
    await accept(asOther, "Đề tài hai");
    expect(await capacity(projectId)).toBe("CROWDED");
    await advised(student.id);
    expect(await capacity(projectId)).toBe("FULL");
  });

  it("nhận hai đơn cùng lúc chỉ tạo một đề tài", async () => {
    const { asLecturer, asStudent, asOther } = await actors();
    const id = await postTopic(asLecturer);
    const ids = [await apply(asStudent, id), await apply(asOther, id)];
    const results = await Promise.all(
      ids.map((applicationId) =>
        send(DECIDE, "PATCH", asLecturer, {
          params: { id, applicationId },
          body: { accept: true },
        }),
      ),
    );
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(await db.prisma.researchProject.count()).toBe(1);
  });

  it("đủ giới hạn hướng dẫn thì không nhận được, đơn vẫn chờ", async () => {
    const { lecturer, other, asLecturer, asStudent } = await actors();
    const id = await postTopic(asLecturer);
    const applicationId = await apply(asStudent, id);
    const unit = await factory.organizerUnit({ status: "APPROVED" });
    await db.prisma.researchProject.createMany({
      data: Array.from({ length: MAX_PROJECTS }, (_, index) => ({
        leadId: other.id,
        advisorId: lecturer.id,
        unitId: unit.id,
        title: `Đề tài ${index}`,
        summary: "S",
        question: "Q",
        objective: "O",
        method: "M",
        status: "ACTIVE",
      })),
    });
    const { status } = await send(DECIDE, "PATCH", asLecturer, {
      params: { id, applicationId },
      body: { accept: true },
    });
    expect(status).toBe(409);
    expect(await db.prisma.researchTopicApplication.findFirst()).toMatchObject({
      status: "PENDING",
    });
  });

  it("người ngoài không xem, sửa hay trả lời được; bị từ chối thì không gửi lại", async () => {
    const { asLecturer, asStudent } = await actors();
    const stranger = await login(await factory.user({ systemRole: "STAFF" }));
    const id = await postTopic(asLecturer);
    const applicationId = await apply(asStudent, id);
    const params = { id, applicationId };
    for (const headers of [stranger, asStudent]) {
      expect((await send(APPLICATIONS, "GET", headers, { params: { id } })).status).toBe(404);
      const patch = { params: { id }, body: { title: "Đổi" } };
      expect((await send(UPDATE, "PATCH", headers, patch)).status).toBe(404);
      expect(
        (await send(DECIDE, "PATCH", headers, { params, body: { accept: true } })).status,
      ).toBe(404);
    }
    const body = { accept: false, reason: "Cần người biết C" };
    expect((await send(DECIDE, "PATCH", asLecturer, { params, body })).status).toBe(200);
    const again = { params: { id }, body: { message: "Gửi lại" } };
    expect((await send(APPLY, "POST", asStudent, again)).status).toBe(409);
  });
});
