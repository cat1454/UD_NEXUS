// Cây đơn vị (T-431, ADR-44): chọn cấp trên khi đăng ký, danh sách chọn được và Quản trị gắn lần đầu.
// Cần DATABASE_URL.
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { organizerUnitDeps } from "@/lib/organizer/units/deps";
import { defaultAdminOrganizerUnitDeps } from "@/lib/admin/organizer-units/deps";
import { attachParentUnitEndpoint } from "@/lib/admin/organizer-units/endpoints";
import { createAttachParentUnitHandler } from "@/lib/admin/organizer-units/handlers";
import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import {
  createOrganizerUnitEndpoint,
  listParentUnitCandidatesEndpoint,
  updateOrganizerUnitEndpoint,
} from "@/lib/organizer/units/endpoints";
import {
  createCreateOrganizerUnitHandler,
  createListParentUnitCandidatesHandler,
  createUpdateOrganizerUnitHandler,
} from "@/lib/organizer/units/handlers";

const NOW = new Date("2026-12-15T12:00:00Z");
let db: IsolatedTestDatabase;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_unit_tree");
}, 120_000);
beforeEach(async () => db.reset());
afterAll(async () => {
  await db?.drop();
});

type Headers_ = Record<string, string>;
type Params = Record<string, string>;
type Route = (request: Request, context: { params: Promise<Params> }) => Promise<Response>;

const deps = { ...organizerUnitDeps, prisma: () => db.prisma, now: () => NOW };
const post = apiRoute(createOrganizerUnitEndpoint, createCreateOrganizerUnitHandler(deps));
const patch = apiRoute(updateOrganizerUnitEndpoint, createUpdateOrganizerUnitHandler(deps));
const candidates = apiRoute(
  listParentUnitCandidatesEndpoint,
  createListParentUnitCandidatesHandler(deps),
);
const attach = apiRoute(
  attachParentUnitEndpoint,
  createAttachParentUnitHandler({ ...defaultAdminOrganizerUnitDeps, ...deps }),
);

async function send(
  route: Route,
  method: string,
  headers: Headers_,
  options: { params?: Params; body?: unknown; query?: string } = {},
) {
  const response = await route(
    new Request(`http://localhost/api/v1/test${options.query ?? ""}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    { params: Promise.resolve(options.params ?? {}) },
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function loginAs(systemRole: "STUDENT" | "ADMIN"): Promise<Headers_> {
  const user = await createTestFactories(db.prisma).user({ systemRole });
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole,
    userAgent: "vitest",
    now: NOW,
  });
  await db.prisma.consentRecord.create({
    data: {
      userId: user.id,
      purpose: "CORE_PROCESSING",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: NOW,
    },
  });
  return {
    cookie: `${SESSION_COOKIE}=${token}`,
    [CSRF_HEADER]: deriveCsrfToken(token),
    "content-type": "application/json",
  };
}

async function setup() {
  const factories = createTestFactories(db.prisma);
  const [dut, due] = [await factories.university(), await factories.university()];
  const contact = await factories.user();
  let seq = 0;
  const unit = (unitType: string, universityId: string | null, status = "APPROVED") =>
    db.prisma.organizerUnit.create({
      data: {
        name: `${unitType} ${++seq}`,
        unitType,
        universityId,
        status,
        contactUserId: contact.id,
        contactName: "Đại diện",
        contactEmail: contact.email,
        evidenceUrl: "https://example.test/proof",
        reviewNote: "Ghi chú",
      },
    });
  return {
    dut,
    due,
    unit,
    udnUnion: await unit("YOUTH_UNION", null),
    dutUnion: await unit("YOUTH_UNION", dut.id),
    dutAssociation: await unit("STUDENT_ASSOCIATION", dut.id),
    dueUnion: await unit("YOUTH_UNION", due.id),
    dueAssociation: await unit("STUDENT_ASSOCIATION", due.id),
    pendingUnion: await unit("YOUTH_UNION", dut.id, "PENDING"),
  };
}

const profile = (universityId: string | null, unitType = "CLUB") => ({
  name: "Đơn vị mới",
  unitType,
  universityId,
  contactName: "Đại diện",
  contactEmail: "contact@example.test",
  evidenceUrl: "https://example.test/proof",
});

describe("API-77 chọn đơn vị quản lý khi đăng ký", () => {
  it("CLB gắn được Hội trường mình, kèm hạn tự duyệt; bỏ trống thì bị chặn", async () => {
    const f = await setup();
    const headers = await loginAs("STUDENT");
    const withParent = await send(post, "POST", headers, {
      body: { ...profile(f.dut.id), parentUnitId: f.dutAssociation.id },
    });
    expect(withParent).toMatchObject({
      status: 201,
      body: {
        parentUnitId: f.dutAssociation.id,
        autoApproveAt: new Date(NOW.getTime() + 15 * 86_400_000).toISOString(),
      },
    });

    for (const parentUnitId of [undefined, null])
      expect(
        await send(post, "POST", headers, { body: { ...profile(f.due.id), parentUnitId } }),
      ).toMatchObject({ status: 400, body: { errorCode: "VALIDATION_ERROR" } });
  });

  it("đơn vị do Quản trị cấp không tự đăng ký được", async () => {
    const f = await setup();
    const headers = await loginAs("STUDENT");
    // Đoàn, Hội đứng đầu nhánh không có cấp trên nên bị chặn ở ô đơn vị quản lý.
    const attempts = [
      profile(null, "YOUTH_UNION"),
      profile(null, "STUDENT_ASSOCIATION"),
      ...["FACULTY", "UNIVERSITY", "EQUIVALENT_UNIT"].map((unitType) => ({
        ...profile(f.dut.id, unitType),
        parentUnitId: f.dutAssociation.id,
      })),
    ];
    for (const body of attempts)
      expect((await send(post, "POST", headers, { body })).status).toBe(400);
    expect(await db.prisma.organizerUnit.count({ where: { name: "Đơn vị mới" } })).toBe(0);
  });

  it("chặn cấp trên khác trường, chưa duyệt hoặc không có và không lưu hồ sơ", async () => {
    const f = await setup();
    const headers = await loginAs("STUDENT");
    const submit = (parentUnitId: string) =>
      send(post, "POST", headers, { body: { ...profile(f.dut.id), parentUnitId } });

    const pendingAssociation = await f.unit("STUDENT_ASSOCIATION", f.dut.id, "PENDING");
    for (const wrong of [f.dueAssociation, f.dutUnion])
      expect((await submit(wrong.id)).body).toMatchObject({ errorCode: "VALIDATION_ERROR" });
    expect((await submit(pendingAssociation.id)).body).toMatchObject({ errorCode: "CONFLICT" });
    expect((await submit(f.dut.id)).body).toMatchObject({ errorCode: "NOT_FOUND" });
    expect(await db.prisma.organizerUnit.count({ where: { name: "Đơn vị mới" } })).toBe(0);
  });

  it("Đoàn Cơ quan ĐHĐN đăng ký được dưới Đoàn ĐHĐN; CLB bỏ trống trường bị chặn", async () => {
    const f = await setup();
    const headers = await loginAs("STUDENT");
    const office = { ...profile(null, "YOUTH_UNION"), parentUnitId: f.udnUnion.id };
    expect(await send(post, "POST", headers, { body: office })).toMatchObject({
      status: 201,
      body: { universityId: null, parentUnitId: f.udnUnion.id },
    });
    const club = { ...profile(null), parentUnitId: f.dutAssociation.id };
    expect((await send(post, "POST", headers, { body: club })).body).toMatchObject({
      errorCode: "VALIDATION_ERROR",
    });
  });

  it("tên đơn vị cấp ĐHĐN không được trùng, không phân biệt hoa thường", async () => {
    const f = await setup();
    const headers = await loginAs("STUDENT");
    const result = await send(post, "POST", headers, {
      body: {
        ...profile(null, "YOUTH_UNION"),
        parentUnitId: f.udnUnion.id,
        name: f.udnUnion.name.toLowerCase(),
      },
    });
    expect(result.body).toMatchObject({ errorCode: "CONFLICT" });
  });
});

describe("API-78 bổ sung hồ sơ", () => {
  it("CLB cũ thuộc Đoàn trường giữ được cấp trên khi bổ sung hồ sơ", async () => {
    const f = await setup();
    const headers = await loginAs("STUDENT");
    const created = await send(post, "POST", headers, {
      body: { ...profile(f.dut.id), parentUnitId: f.dutAssociation.id },
    });
    const unitId = String(created.body.id);
    await db.prisma.organizerUnit.update({
      where: { id: unitId },
      data: { status: "NEEDS_INFO", reviewNote: "Bổ sung", parentId: f.dutUnion.id },
    });

    expect(
      await send(patch, "PATCH", headers, {
        params: { unitId },
        body: { contactName: "Người mới", parentUnitId: f.dutUnion.id },
      }),
    ).toMatchObject({ status: 200, body: { status: "PENDING", parentUnitId: f.dutUnion.id } });
  });

  it("hồ sơ cũ chưa có cấp trên phải chọn cấp trên mới gửi lại được", async () => {
    const f = await setup();
    const headers = await loginAs("STUDENT");
    const created = await send(post, "POST", headers, {
      body: { ...profile(f.dut.id), parentUnitId: f.dutAssociation.id },
    });
    const unitId = String(created.body.id);
    await db.prisma.organizerUnit.update({
      where: { id: unitId },
      data: { status: "NEEDS_INFO", reviewNote: "Bổ sung", parentId: null },
    });
    const update = (body: unknown) => send(patch, "PATCH", headers, { params: { unitId }, body });
    expect(await update({ contactName: "Người mới" })).toMatchObject({ status: 400 });
    expect(await update({ parentUnitId: f.dutAssociation.id })).toMatchObject({ status: 200 });
  });

  it("đổi trường làm cấp trên cũ sai trường thì bị chặn; đổi cả hai thì được", async () => {
    const f = await setup();
    const headers = await loginAs("STUDENT");
    const created = await send(post, "POST", headers, {
      body: { ...profile(f.dut.id), parentUnitId: f.dutAssociation.id },
    });
    const unitId = String(created.body.id);
    await db.prisma.organizerUnit.update({
      where: { id: unitId },
      data: { status: "NEEDS_INFO", reviewNote: "Bổ sung" },
    });
    const update = (body: unknown) => send(patch, "PATCH", headers, { params: { unitId }, body });

    expect((await update({ universityId: f.due.id })).body).toMatchObject({
      errorCode: "VALIDATION_ERROR",
    });
    expect(
      await update({ universityId: f.due.id, parentUnitId: f.dueAssociation.id }),
    ).toMatchObject({
      status: 200,
      body: { status: "PENDING", universityId: f.due.id, parentUnitId: f.dueAssociation.id },
    });
  });
});

describe("API-197 danh sách đơn vị quản lý chọn được", () => {
  it("lọc theo loại, trường và chỉ trả đơn vị đã duyệt, không kèm thông tin liên hệ", async () => {
    const f = await setup();
    const headers = await loginAs("STUDENT");
    const ids = async (query: string) => {
      const { status, body } = await send(candidates, "GET", headers, { query });
      expect(status).toBe(200);
      expect(JSON.stringify(body)).not.toContain("contact");
      return (body.data as { id: string }[]).map(({ id }) => id).sort();
    };
    const sorted = (...units: { id: string }[]) => units.map(({ id }) => id).sort();

    expect(await ids(`?unitType=CLUB&universityId=${f.dut.id}`)).toEqual(sorted(f.dutAssociation));
    expect(await ids(`?unitType=YOUTH_UNION_BRANCH&universityId=${f.dut.id}`)).toEqual(
      sorted(f.dutUnion),
    );
    expect(await ids(`?unitType=EQUIVALENT_UNIT&universityId=${f.dut.id}`)).toEqual([]);
    expect(await ids(`?unitType=YOUTH_UNION&universityId=${f.due.id}`)).toEqual(
      sorted(f.udnUnion, f.dueUnion),
    );
    expect(await ids("?unitType=YOUTH_UNION")).toEqual(sorted(f.udnUnion));
    expect(await ids(`?unitType=FACULTY&universityId=${f.dut.id}`)).toEqual([]);
  });
});

describe("API-198 Quản trị gắn cấp trên lần đầu", () => {
  const attachTo = (headers: Headers_, unitId: string, parentUnitId: string) =>
    send(attach, "PUT", headers, { params: { unitId }, body: { parentUnitId } });

  it("gắn được một lần, ghi nhật ký; lần hai và người không phải Quản trị bị chặn", async () => {
    const f = await setup();
    const admin = await loginAs("ADMIN");
    expect((await attachTo(await loginAs("STUDENT"), f.dutUnion.id, f.udnUnion.id)).status).toBe(
      403,
    );

    expect(await attachTo(admin, f.dutUnion.id, f.udnUnion.id)).toMatchObject({
      status: 200,
      body: { parentUnit: { id: f.udnUnion.id, name: f.udnUnion.name } },
    });
    expect((await attachTo(admin, f.dutUnion.id, f.udnUnion.id)).body).toMatchObject({
      errorCode: "CONFLICT",
    });

    const audits = await db.prisma.auditLog.findMany({ where: { targetId: f.dutUnion.id } });
    expect(audits.map(({ action, afterData }) => ({ action, afterData }))).toEqual([
      { action: "ORGANIZER_UNIT_PARENT_ATTACHED", afterData: { parentUnitId: f.udnUnion.id } },
    ]);
  });

  it("hồ sơ đang chờ được tính hạn 15 ngày từ lúc gắn cấp trên", async () => {
    const f = await setup();
    const admin = await loginAs("ADMIN");
    const old = new Date("2026-01-01T00:00:00.000Z");
    const waiting = await f.unit("STUDENT_ASSOC_BRANCH", f.dut.id, "PENDING");
    const submit = (id: string) =>
      db.prisma.organizerUnit.update({ where: { id }, data: { submittedAt: old } });
    await submit(waiting.id);
    await submit(f.dutUnion.id);

    const deadline = new Date(NOW.getTime() + 15 * 86_400_000).toISOString();
    expect(await attachTo(admin, waiting.id, f.dutAssociation.id)).toMatchObject({
      status: 200,
      body: { submittedAt: NOW.toISOString(), autoApproveAt: deadline },
    });
    expect(await attachTo(admin, f.dutUnion.id, f.udnUnion.id)).toMatchObject({
      status: 200,
      body: { submittedAt: old.toISOString(), autoApproveAt: null },
    });
  });

  it("chặn vòng lặp nhiều cấp và tự chọn chính mình", async () => {
    const f = await setup();
    const admin = await loginAs("ADMIN");
    const [top, middle, bottom] = [
      f.dutUnion,
      await f.unit("YOUTH_UNION", f.dut.id),
      await f.unit("YOUTH_UNION", f.dut.id),
    ];
    expect((await attachTo(admin, bottom.id, middle.id)).status).toBe(200);
    expect((await attachTo(admin, middle.id, top.id)).status).toBe(200);

    expect((await attachTo(admin, top.id, bottom.id)).body).toMatchObject({
      errorCode: "CONFLICT",
    });
    expect((await attachTo(admin, top.id, top.id)).body).toMatchObject({ errorCode: "CONFLICT" });
  });

  it("hai lượt gắn ngược chiều cùng lúc chỉ một lượt được", async () => {
    const f = await setup();
    const admin = await loginAs("ADMIN");
    const other = await f.unit("YOUTH_UNION", f.dut.id);
    const results = await Promise.all([
      attachTo(admin, f.dutUnion.id, other.id),
      attachTo(admin, other.id, f.dutUnion.id),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
  });
});
