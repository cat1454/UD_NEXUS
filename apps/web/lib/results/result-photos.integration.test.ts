// Ảnh đội đạt giải trên PostgreSQL; kho tệp thay bằng Map (API-226 đến API-229, API-19).
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { getPublicResultsEndpoint } from "./endpoints";
import {
  deleteResultPhotoEndpoint,
  getResultPhotoEndpoint,
  listResultPhotosEndpoint,
  uploadResultPhotoEndpoint,
} from "./photo-endpoints";
import {
  createDeleteResultPhotoHandler,
  createGetResultPhotoHandler,
  createListResultPhotosHandler,
  createUploadResultPhotoHandler,
} from "./photo-handlers";
import { createPublicResultsHandler } from "./public-handler";

const NOW = new Date("2026-12-15T12:00:00Z");
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const BASE = "http://localhost/api/v1";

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
const list = apiRoute(listResultPhotosEndpoint, createListResultPhotosHandler(deps));
const put = apiRoute(uploadResultPhotoEndpoint, createUploadResultPhotoHandler(deps));
const remove = apiRoute(deleteResultPhotoEndpoint, createDeleteResultPhotoHandler(deps));
const getPhoto = apiRoute(getResultPhotoEndpoint, createGetResultPhotoHandler(deps));
const getResults = apiRoute(getPublicResultsEndpoint, createPublicResultsHandler(deps));

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_result_photos");
}, 120_000);
beforeEach(async () => {
  await db.reset();
  objects.clear();
});
afterAll(async () => {
  await db?.drop();
});

type Headers = Record<string, string>;

async function signIn(user: { readonly id: string; readonly systemRole: string }) {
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
  const p = db.prisma;
  const factories = createTestFactories(p);
  const university = await factories.university();
  const unit = await factories.organizerUnit({ universityId: university.id });
  const leadUser = await factories.user();
  await p.organizerMember.create({
    data: {
      organizerUnitId: unit.id,
      userId: leadUser.id,
      addedById: leadUser.id,
      role: "LEAD",
    },
  });
  const lead = { id: leadUser.id, headers: await signIn(leadUser) };
  const collaborator = await factories.user();
  const outsider = await signIn(await factories.user());
  const competition = await p.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: "anh-doi",
      title: "Cuộc thi có ảnh",
      template: "STARTUP_3_ROUNDS",
      status: "RESULTS_PUBLISHED",
      registrationDeadline: new Date("2026-11-01"),
      minTeamSize: 1,
      maxTeamSize: 4,
      createdById: lead.id,
    },
  });
  await p.competitionOrganizer.create({
    data: { competitionId: competition.id, userId: collaborator.id, role: "COLLABORATOR" },
  });
  const round = await p.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Chung kết",
      opensAt: new Date("2026-11-02"),
      submissionDeadline: new Date("2026-11-09"),
      resultsPublishedAt: NOW,
    },
  });
  const result = async (
    name: string,
    data: { outcome: string; medal?: string },
    isStaged = false,
  ) => {
    const team = await p.team.create({
      data: { competitionId: competition.id, name, source: "DIRECT" },
    });
    return p.competitionResult.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        teamId: team.id,
        awardTitle: data.outcome === "AWARDED" ? "Giải thưởng" : null,
        ...data,
        ...(isStaged ? {} : { status: "PUBLISHED", publishedAt: NOW }),
      },
    });
  };
  const silver = await result("Đội Bạc", { outcome: "AWARDED", medal: "SILVER" });
  const gold = await result("Đội Vàng", { outcome: "AWARDED", medal: "GOLD" });
  const advanced = await result("Đội đi tiếp", { outcome: "ADVANCED" });
  const staged = await result("Đội dự thảo", { outcome: "AWARDED", medal: "BRONZE" }, true);
  return {
    unit,
    lead,
    collaborator: { headers: await signIn(collaborator) },
    outsider,
    competition,
    round,
    gold,
    silver,
    advanced,
    staged,
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

const context = (roundId: string, resultId: string) => ({
  params: Promise.resolve({ roundId, resultId }),
});

function upload(
  f: Fixture,
  resultId: string,
  headers: Headers,
  bytes = JPEG,
  roundId = f.round.id,
) {
  const body = new FormData();
  body.set("file", new File([bytes], "anh.jpg", { type: "image/jpeg" }));
  return put(
    new Request(`${BASE}/x`, { method: "PUT", headers, body }),
    context(roundId, resultId),
  );
}
const removePhoto = (f: Fixture, resultId: string, headers: Headers) =>
  remove(new Request(`${BASE}/x`, { method: "DELETE", headers }), context(f.round.id, resultId));
const openPhoto = (url: string, slug: string, resultId: string) =>
  getPhoto(new Request(`http://localhost${url}`), { params: Promise.resolve({ slug, resultId }) });

async function uploadedUrl(f: Fixture, resultId = f.gold.id) {
  const response = await upload(f, resultId, f.lead.headers);
  expect(response.status).toBe(200);
  return ((await response.json()) as { photoUrl: string }).photoUrl;
}

describe("ảnh đội đạt giải", () => {
  it("Ban tổ chức tải ảnh thì khách thấy ở kết quả và mở được ảnh", async () => {
    const f = await fixture();
    const photoUrl = await uploadedUrl(f);
    const results = await getResults(new Request(`${BASE}/competitions/anh-doi/results`), {
      params: Promise.resolve({ slug: "anh-doi" }),
    });
    const { teams } = (await results.json()) as {
      teams: { teamName: string; photoUrl: string | null }[];
    };
    expect(Object.fromEntries(teams.map((team) => [team.teamName, team.photoUrl]))).toEqual({
      "Đội Bạc": null,
      "Đội Vàng": photoUrl,
      "Đội đi tiếp": null,
    });

    const photo = await openPhoto(photoUrl, "anh-doi", f.gold.id);
    expect(photo.headers.get("content-type")).toBe("image/jpeg");
    expect(photo.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(new Uint8Array(await photo.arrayBuffer())).toEqual(JPEG);
    expect((await openPhoto(photoUrl, "cuoc-thi-khac", f.gold.id)).status).toBe(404);
  });

  it("danh sách chỉ gồm đội đạt giải đã công bố, kèm hạng", async () => {
    const f = await fixture();
    const read = (headers: Headers) =>
      list(new Request(`${BASE}/x`, { headers }), {
        params: Promise.resolve({ roundId: f.round.id }),
      });
    const { items } = (await (await read(f.collaborator.headers)).json()) as {
      items: { teamName: string; medal: string | null }[];
    };
    expect(items.map(({ teamName, medal }) => [teamName, medal])).toEqual([
      ["Đội Bạc", "SILVER"],
      ["Đội Vàng", "GOLD"],
    ]);
    expect((await read(f.outsider)).status).toBe(404);
    expect((await read({})).status).toBe(401);
  });

  it("Cộng tác viên tải được; người ngoài nhận 404 và không để lại tệp", async () => {
    const f = await fixture();
    expect((await upload(f, f.gold.id, f.outsider)).status).toBe(404);
    expect((await upload(f, f.gold.id, {})).status).toBe(401);
    expect(objects.size).toBe(0);
    expect((await upload(f, f.gold.id, f.collaborator.headers)).status).toBe(200);
  });

  it("từ chối đội chưa công bố, đội đi tiếp, vòng khác và tệp không phải ảnh", async () => {
    const f = await fixture();
    const { headers } = f.lead;
    expect((await upload(f, f.staged.id, headers)).status).toBe(409);
    expect((await upload(f, f.advanced.id, headers)).status).toBe(409);
    expect((await upload(f, f.gold.id, headers, JPEG, f.competition.id)).status).toBe(404);
    expect((await upload(f, f.gold.id, headers, new Uint8Array([1, 2, 3]))).status).toBe(400);
    expect(objects.size).toBe(0);
    await expect(
      db.prisma.competitionResult.update({ where: { id: f.staged.id }, data: { photoKey: "x" } }),
    ).rejects.toThrow();
  });

  it("thay ảnh thì xóa tệp cũ và đổi đường dẫn; gỡ thì khách không mở được nữa", async () => {
    const f = await fixture();
    const first = await uploadedUrl(f);
    const second = await uploadedUrl(f);
    expect(second).not.toBe(first);
    expect(objects.size).toBe(1);

    expect((await removePhoto(f, f.gold.id, f.lead.headers)).status).toBe(204);
    expect((await removePhoto(f, f.gold.id, f.lead.headers)).status).toBe(204);
    expect(objects.size).toBe(0);
    expect((await openPhoto(second, "anh-doi", f.gold.id)).status).toBe(404);
    const audit = await db.prisma.auditLog.findMany({
      where: { targetId: f.gold.id },
      orderBy: { id: "asc" },
      select: { action: true },
    });
    expect(audit.map(({ action }) => action)).toEqual([
      "RESULT_PHOTO_UPLOADED",
      "RESULT_PHOTO_UPLOADED",
      "RESULT_PHOTO_REMOVED",
    ]);
  });

  it("cuộc thi đã lưu trữ không thêm ảnh nhưng vẫn gỡ được", async () => {
    const f = await fixture();
    await uploadedUrl(f);
    await db.prisma.competition.update({
      where: { id: f.competition.id },
      data: { status: "ARCHIVED" },
    });
    expect((await upload(f, f.silver.id, f.lead.headers)).status).toBe(409);
    expect((await removePhoto(f, f.gold.id, f.lead.headers)).status).toBe(204);
  });

  it("đơn vị bị tạm dừng không tải được ảnh", async () => {
    const f = await fixture();
    await db.prisma.organizerUnit.update({
      where: { id: f.unit.id },
      data: { suspendedAt: NOW, suspendedReason: "Kiểm tra" },
    });
    expect((await upload(f, f.gold.id, f.lead.headers)).status).toBe(403);
  });
});
