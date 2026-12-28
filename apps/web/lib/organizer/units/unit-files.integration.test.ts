// Tệp minh chứng và logo của đơn vị tổ chức trên PostgreSQL; kho tệp thay bằng Map (API-77, 78, 222-225).
import { randomUUID } from "node:crypto";

import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { ACTIVE_PDF, SAFE_PDF } from "@/lib/uploads/pdf-fixtures";

import {
  createOrganizerUnitEndpoint,
  organizerUnitItemSchema,
  updateOrganizerUnitEndpoint,
} from "./endpoints";
import {
  deleteUnitLogoEndpoint,
  getUnitEvidenceEndpoint,
  getUnitLogoEndpoint,
  uploadUnitLogoEndpoint,
} from "./file-endpoints";
import {
  createDeleteUnitLogoHandler,
  createGetUnitEvidenceHandler,
  createGetUnitLogoHandler,
  createUploadUnitLogoHandler,
} from "./file-handlers";
import { createCreateOrganizerUnitHandler, createUpdateOrganizerUnitHandler } from "./handlers";

const NOW = new Date("2026-12-15T12:00:00Z");
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const URL_BASE = "http://localhost/api/v1/organizer/units";

let db: IsolatedTestDatabase;
const objects = new Map<string, Uint8Array>();
const deps = {
  prisma: () => db.prisma,
  now: () => NOW,
  putObject: (key: string, bytes: Uint8Array) => {
    objects.set(key, bytes);
    return Promise.resolve();
  },
  deleteObject: (key: string) => {
    objects.delete(key);
    return Promise.resolve();
  },
  readObject: (key: string) => Promise.resolve(objects.get(key) ?? null),
};
const post = apiRoute(createOrganizerUnitEndpoint, createCreateOrganizerUnitHandler(deps));
const patch = apiRoute(updateOrganizerUnitEndpoint, createUpdateOrganizerUnitHandler(deps));
const evidence = apiRoute(getUnitEvidenceEndpoint, createGetUnitEvidenceHandler(deps));
const putLogo = apiRoute(uploadUnitLogoEndpoint, createUploadUnitLogoHandler(deps));
const deleteLogo = apiRoute(deleteUnitLogoEndpoint, createDeleteUnitLogoHandler(deps));
const getLogo = apiRoute(getUnitLogoEndpoint, createGetUnitLogoHandler(deps));
const context = (unitId: string) => ({ params: Promise.resolve({ unitId }) });

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_unit_files");
}, 120_000);
beforeEach(async () => {
  await db.reset();
  objects.clear();
});
afterAll(async () => {
  await db?.drop();
});

type Headers = Record<string, string>;

async function signIn(user: {
  readonly id: string;
  readonly systemRole: string;
}): Promise<Headers> {
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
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
  return { cookie: `${SESSION_COOKIE}=${token}`, [CSRF_HEADER]: deriveCsrfToken(token) };
}

async function fixture() {
  const factories = createTestFactories(db.prisma);
  const university = await factories.university();
  const parent = await factories.organizerUnit({
    universityId: university.id,
    unitType: "STUDENT_ASSOCIATION",
  });
  const newMember = async (unitId: string, role: string, revokedAt: Date | null = null) => {
    const user = await factories.user();
    await db.prisma.organizerMember.create({
      data: { organizerUnitId: unitId, userId: user.id, addedById: user.id, role, revokedAt },
    });
    return signIn(user);
  };
  const profile = {
    universityId: university.id,
    parentUnitId: parent.id,
    name: "CLB Tin học",
    unitType: "CLUB",
    contactName: "Đại diện",
    contactEmail: "contact@example.test",
  };
  const user = await factories.user();
  return { factories, parent, profile, newMember, headers: await signIn(user) };
}

function dossier(profile: object, file?: File) {
  const form = new FormData();
  form.set("profile", JSON.stringify(profile));
  if (file) form.set("evidence", file);
  return form;
}
const pdf = (content = SAFE_PDF, name = "Quyết định thành lập.pdf") =>
  new File([content], name, { type: "application/pdf" });
const send = (method: string, headers: Headers, body?: BodyInit) =>
  new Request(URL_BASE, { method, headers, ...(body === undefined ? {} : { body }) });

async function registered() {
  const f = await fixture();
  const response = await post(send("POST", f.headers, dossier(f.profile, pdf())));
  expect(response.status).toBe(201);
  return { ...f, unit: organizerUnitItemSchema.parse(await response.json()) };
}

function logoForm(bytes: Uint8Array<ArrayBuffer> = PNG) {
  const form = new FormData();
  form.set("file", new File([bytes], "logo.png", { type: "image/png" }));
  return form;
}

describe("tệp minh chứng của đơn vị", () => {
  it("lưu cùng hồ sơ và không lộ khóa tệp nội bộ", async () => {
    const { unit } = await registered();
    expect(unit).toMatchObject({
      status: "PENDING",
      evidenceUrl: null,
      evidenceFile: {
        name: "Quyết định thành lập.pdf",
        url: `/api/v1/organizer/units/${unit.id}/evidence`,
      },
    });
    expect(objects.size).toBe(1);
    expect(JSON.stringify(unit)).not.toContain([...objects.keys()][0]);
  });

  it("từ chối PDF có mã chạy, tệp giả định dạng và hồ sơ thiếu minh chứng, không sót tệp", async () => {
    const f = await fixture();
    const cases = [
      { form: dossier(f.profile, pdf(ACTIVE_PDF)), status: 400 },
      { form: dossier(f.profile, pdf("<html></html>")), status: 400 },
      { form: dossier(f.profile), status: 400 },
      { form: dossier({ ...f.profile, evidenceUrl: "https://a.test" }, pdf()), status: 400 },
    ];
    for (const { form, status } of cases) {
      expect((await post(send("POST", f.headers, form))).status).toBe(status);
    }
    expect(objects.size).toBe(0);
    expect(await db.prisma.organizerUnit.count({ where: { unitType: "CLUB" } })).toBe(0);
  });

  it("gỡ tệp vừa lưu khi hồ sơ không ghi được", async () => {
    const f = await registered();
    const response = await post(send("POST", f.headers, dossier(f.profile, pdf())));
    expect(response.status).toBe(409);
    expect(objects.size).toBe(1);
  });

  it("chỉ thành viên, Chủ trì cấp trên trực tiếp và Quản trị mở được", async () => {
    const f = await registered();
    const sibling = await f.factories.organizerUnit({ unitType: "STUDENT_ASSOCIATION" });
    const admin = await signIn(await f.factories.user({ systemRole: "ADMIN" }));
    const viewers: [string, Headers, number][] = [
      ["người gửi", f.headers, 200],
      ["Chủ trì cấp trên", await f.newMember(f.parent.id, "LEAD"), 200],
      ["Quản trị", admin, 200],
      ["Cộng tác viên cấp trên", await f.newMember(f.parent.id, "COLLABORATOR"), 404],
      ["Chủ trì cấp trên đã thu hồi", await f.newMember(f.parent.id, "LEAD", NOW), 404],
      ["Chủ trì đơn vị khác", await f.newMember(sibling.id, "LEAD"), 404],
      ["khách", {}, 401],
    ];
    for (const [who, headers, status] of viewers) {
      const response = await evidence(send("GET", headers), context(f.unit.id));
      expect(response.status, who).toBe(status);
    }
    const response = await evidence(send("GET", f.headers), context(f.unit.id));
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toBe(
      `inline; filename*=UTF-8''${encodeURIComponent("Quyết định thành lập.pdf")}`,
    );
    expect(await response.text()).toBe(SAFE_PDF);
  });

  it("bổ sung hồ sơ: giữ tệp cũ khi không gửi, đổi sang tệp hoặc đường dẫn mới thì xóa tệp cũ", async () => {
    const f = await registered();
    const resubmit = async (body: BodyInit, headers: Headers = {}) => {
      await db.prisma.organizerUnit.update({
        where: { id: f.unit.id },
        data: { status: "NEEDS_INFO", reviewNote: "Bổ sung minh chứng" },
      });
      const response = await patch(
        send("PATCH", { ...f.headers, ...headers }, body),
        context(f.unit.id),
      );
      expect(response.status).toBe(200);
      return organizerUnitItemSchema.parse(await response.json());
    };
    const json = { "content-type": "application/json" };

    const kept = await resubmit(JSON.stringify({ name: "Tên mới" }), json);
    expect(kept.evidenceFile?.name).toBe("Quyết định thành lập.pdf");
    const [firstKey] = [...objects.keys()];

    const image = new File([PNG], "giay.png", { type: "image/png" });
    expect((await resubmit(dossier({}, image))).evidenceFile?.name).toBe("giay.png");
    expect(objects.size).toBe(1);
    expect(objects.has(firstKey!)).toBe(false);

    const linked = await resubmit(JSON.stringify({ evidenceUrl: "https://a.test/x" }), json);
    expect(linked).toMatchObject({ evidenceUrl: "https://a.test/x", evidenceFile: null });
    expect(objects.size).toBe(0);
  });
});

describe("logo đơn vị", () => {
  it("Chủ trì tải, thay rồi gỡ; tệp cũ bị xóa và có nhật ký", async () => {
    const f = await fixture();
    const lead = await f.newMember(f.parent.id, "LEAD");
    const target = context(f.parent.id);
    const first = await putLogo(send("PUT", lead, logoForm()), target);
    expect(first.status).toBe(200);
    const { logoUrl } = (await first.json()) as { logoUrl: string };

    const image = await getLogo(new Request(`http://localhost${logoUrl}`), target);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(image.headers.get("cache-control")).toContain("immutable");

    const second = (await (await putLogo(send("PUT", lead, logoForm()), target)).json()) as {
      logoUrl: string;
    };
    expect(second.logoUrl).not.toBe(logoUrl);
    expect(objects.size).toBe(1);

    expect((await deleteLogo(send("DELETE", lead), target)).status).toBe(204);
    expect((await deleteLogo(send("DELETE", lead), target)).status).toBe(204);
    expect(objects.size).toBe(0);
    expect((await getLogo(new Request(`http://localhost${logoUrl}`), target)).status).toBe(404);
    const actions = await db.prisma.auditLog.findMany({
      where: { targetId: f.parent.id },
      orderBy: { id: "asc" },
      select: { action: true },
    });
    expect(actions.map(({ action }) => action)).toEqual([
      "ORGANIZER_UNIT_LOGO_UPLOADED",
      "ORGANIZER_UNIT_LOGO_UPLOADED",
      "ORGANIZER_UNIT_LOGO_REMOVED",
    ]);
  });

  it("từ chối người không phải Chủ trì, đơn vị chưa duyệt, đang tạm dừng và tệp không phải ảnh", async () => {
    const f = await registered();
    const upload = (headers: Headers, unitId: string, form = logoForm()) =>
      putLogo(send("PUT", headers, form), context(unitId));
    const lead = await f.newMember(f.parent.id, "LEAD");
    const collaborator = await f.newMember(f.parent.id, "COLLABORATOR");

    expect((await upload(collaborator, f.parent.id)).status).toBe(403);
    expect((await upload(f.headers, f.parent.id)).status).toBe(404);
    expect((await upload(lead, randomUUID())).status).toBe(404);
    expect((await upload(f.headers, f.unit.id)).status).toBe(403);
    const html = logoForm(new TextEncoder().encode("<svg onload=alert(1)>"));
    expect((await upload(lead, f.parent.id, html)).status).toBe(400);

    await db.prisma.organizerUnit.update({
      where: { id: f.parent.id },
      data: { suspendedAt: NOW, suspendedReason: "Kiểm tra", suspendedById: null },
    });
    expect((await upload(lead, f.parent.id)).status).toBe(403);
    expect([...objects.keys()].some((key) => key.includes("/logo/"))).toBe(false);
  });

  it("không công khai logo của đơn vị chưa duyệt", async () => {
    const { unit } = await registered();
    objects.set("organizer-units/x/logo/a.png", PNG);
    await db.prisma.organizerUnit.update({
      where: { id: unit.id },
      data: { logoFileKey: "organizer-units/x/logo/a.png" },
    });
    expect((await getLogo(new Request("http://localhost/x"), context(unit.id))).status).toBe(404);
  });
});
