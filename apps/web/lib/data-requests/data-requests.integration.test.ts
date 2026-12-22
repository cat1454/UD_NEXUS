// T-045: API-13, API-14, API-153 trên PostgreSQL thật.
import { randomUUID } from "node:crypto";

import {
  ACCOUNT_DELETION_CONFIRM_TEXT,
  DATA_EXPORT_REQUESTED,
  dataExportExpiresAt,
} from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { ObjectStorageError, type ObjectStorage } from "@ud-nexus/object-storage";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import {
  createDataRequestEndpoint,
  getDataRequestEndpoint,
  listDataRequestsEndpoint,
} from "./endpoints";
import {
  createDataRequestHandler,
  createGetDataRequestHandler,
  createListDataRequestsHandler,
  type DataRequestDeps,
} from "./handlers";

const START = new Date("2026-12-22T03:00:00Z");
const HOUR = 3_600_000;
const URL_BASE = "http://localhost:3000/api/v1/me/data-requests";

let db: IsolatedTestDatabase;
let now = START;
const files = new Map<string, string>();
const storage: ObjectStorage = {
  put: (key, bytes) => {
    files.set(key, new TextDecoder().decode(bytes));
    return Promise.resolve();
  },
  get: (key) => {
    const file = files.get(key);
    const body = file === undefined ? null : new Response(file).body;
    return body === null ? Promise.reject(new ObjectStorageError(404)) : Promise.resolve(body);
  },
  delete: (key) => {
    files.delete(key);
    return Promise.resolve();
  },
};
const deps: DataRequestDeps = { prisma: () => db.prisma, storage: () => storage, now: () => now };
const post = apiRoute(createDataRequestEndpoint, createDataRequestHandler(deps));
const get = apiRoute(getDataRequestEndpoint, createGetDataRequestHandler(deps));
const list = apiRoute(listDataRequestsEndpoint, createListDataRequestsHandler(deps));

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t045_web");
});
beforeEach(async () => {
  await db.reset();
  now = START;
  files.clear();
});
afterAll(async () => {
  await db?.drop();
});

async function actor() {
  const user = await createTestFactories(db.prisma).user();
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest",
    now: START,
  });
  const headers = {
    cookie: `${SESSION_COOKIE}=${token}`,
    [CSRF_HEADER]: deriveCsrfToken(token),
    "content-type": "application/json",
  };
  return {
    userId: user.id,
    post: (body: unknown) =>
      post(new Request(URL_BASE, { method: "POST", headers, body: JSON.stringify(body) })),
    get: (requestId: string, search = "") =>
      get(new Request(`${URL_BASE}/${requestId}${search}`, { headers }), {
        params: Promise.resolve({ requestId }),
      }),
    list: (search = "") => list(new Request(URL_BASE + search, { headers })),
  };
}

async function doneExport(userId: string) {
  const exportFileKey = `data-exports/${randomUUID()}.json`;
  files.set(exportFileKey, '{"formatVersion":1}');
  const { id } = await db.prisma.dataRequest.create({
    data: {
      userId,
      kind: "EXPORT",
      status: "DONE",
      requestedAt: START,
      processedAt: START,
      exportFileKey,
      exportExpiresAt: dataExportExpiresAt(START),
    },
  });
  return { id, exportFileKey };
}

const errorCode = async (response: Response) =>
  ((await response.json()) as { errorCode: string }).errorCode;
const downloadUrl = async (response: Response) =>
  ((await response.json()) as { downloadUrl: string | null }).downloadUrl;

describe("API-13", () => {
  it("ghi yêu cầu PENDING cùng đúng một sự kiện Outbox", async () => {
    const me = await actor();
    const response = await me.post({ kind: "EXPORT" });
    expect(response.status).toBe(202);
    const body = (await response.json()) as { requestId: string; status: string };
    expect(body.status).toBe("PENDING");
    expect(await db.prisma.outboxEvent.findMany()).toMatchObject([
      { eventType: DATA_EXPORT_REQUESTED, aggregateId: body.requestId, status: "PENDING" },
    ]);
  });

  it("yêu cầu trùng khi đang chờ trả 409, kể cả khi gửi cùng lúc", async () => {
    const me = await actor();
    const responses = await Promise.all([me.post({ kind: "EXPORT" }), me.post({ kind: "EXPORT" })]);
    expect(responses.map((r) => r.status).sort()).toEqual([202, 409]);
    const again = await me.post({ kind: "EXPORT" });
    expect(again.status).toBe(409);
    expect(await errorCode(again)).toBe("DATA_REQUEST_PENDING");
    expect(await db.prisma.dataRequest.count()).toBe(1);
    expect(await db.prisma.outboxEvent.count()).toBe(1);
  });

  it("gửi lại được sau khi xong, và loại khác hay người khác không bị chặn", async () => {
    const [me, other] = [await actor(), await actor()];
    await doneExport(me.userId);
    expect((await me.post({ kind: "EXPORT" })).status).toBe(202);
    expect(
      (await me.post({ kind: "DELETE", confirmText: ACCOUNT_DELETION_CONFIRM_TEXT })).status,
    ).toBe(202);
    expect((await other.post({ kind: "EXPORT" })).status).toBe(202);
  });

  it("DELETE thiếu hoặc sai cụm từ xác nhận trả 400 và không ghi gì", async () => {
    const me = await actor();
    for (const confirmText of [undefined, "xóa"]) {
      expect((await me.post({ kind: "DELETE", confirmText })).status).toBe(400);
    }
    expect(await db.prisma.dataRequest.count()).toBe(0);
  });

  it("DELETE của chủ nhiệm đề tài đang chạy trả 409 và không ghi gì; bản nháp hoặc đã đóng thì nhận", async () => {
    const [me, advisor] = [await actor(), await actor()];
    const factories = createTestFactories(db.prisma);
    const university = await factories.university();
    const unit = await factories.organizerUnit({
      universityId: university.id,
      contactUserId: advisor.userId,
    });
    const project = await db.prisma.researchProject.create({
      data: {
        leadId: me.userId,
        advisorId: advisor.userId,
        unitId: unit.id,
        title: "Đề tài",
        summary: "Tóm tắt",
        question: "Câu hỏi",
        objective: "Mục tiêu",
        method: "Phương pháp",
        status: "ACTIVE",
      },
    });
    const body = { kind: "DELETE", confirmText: ACCOUNT_DELETION_CONFIRM_TEXT };
    const blocked = await me.post(body);
    expect(blocked.status).toBe(409);
    expect(await errorCode(blocked)).toBe("CONFLICT");
    expect(await db.prisma.dataRequest.count()).toBe(0);
    expect((await me.post({ kind: "EXPORT" })).status).toBe(202);

    await db.prisma.researchProject.update({
      where: { id: project.id },
      data: { status: "CLOSED" },
    });
    await db.prisma.researchProject.create({
      data: { leadId: me.userId, title: "Nháp", summary: "Tóm tắt" },
    });
    expect((await me.post(body)).status).toBe(202);
  });

  it("chưa đăng nhập trả 401", async () => {
    const request = new Request(URL_BASE, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "EXPORT" }),
    });
    expect((await post(request)).status).toBe(401);
  });
});

describe("API-14", () => {
  it("đường dẫn tải trả đúng tệp và hết hiệu lực sau 24 giờ", async () => {
    const me = await actor();
    const { id, exportFileKey } = await doneExport(me.userId);
    const status = await me.get(id);
    const text = await status.clone().text();
    expect(text).not.toContain(exportFileKey);
    const url = await downloadUrl(status);
    const search = new URL(url ?? "", "http://localhost").search;

    now = new Date(START.getTime() + 24 * HOUR - 1_000);
    const file = await me.get(id, search);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-disposition")).toContain("attachment");
    expect(await file.text()).toBe('{"formatVersion":1}');

    now = new Date(START.getTime() + 24 * HOUR);
    expect((await me.get(id, search)).status).toBe(404);
    // Tệp còn hạn 7 ngày nên xin được đường dẫn mới.
    expect(await downloadUrl(await me.get(id))).not.toBeNull();
  });

  it("đường dẫn cuối kỳ không vượt hạn 7 ngày; quá hạn thì không còn đường dẫn dù tệp chưa dọn", async () => {
    const me = await actor();
    const { id } = await doneExport(me.userId);
    const expiresAt = dataExportExpiresAt(START);
    now = new Date(expiresAt.getTime() - HOUR);
    const url = new URL((await downloadUrl(await me.get(id))) ?? "", "http://localhost");
    expect(Number(url.searchParams.get("expires")) * 1_000).toBe(expiresAt.getTime());

    now = expiresAt;
    // Phiên đăng nhập đầu có thể đã hết hạn nên tạo dữ liệu kiểm bằng phiên mới của cùng người.
    const { token } = await createSession(db.prisma, {
      userId: me.userId,
      systemRole: "STUDENT",
      userAgent: "vitest",
      now,
    });
    const response = await get(
      new Request(`${URL_BASE}/${id}`, { headers: { cookie: `${SESSION_COOKIE}=${token}` } }),
      { params: Promise.resolve({ requestId: id }) },
    );
    expect(response.status).toBe(200);
    expect(await downloadUrl(response)).toBeNull();
  });

  it("sửa chữ ký, kéo dài hạn hoặc thiếu chữ ký đều trả 404", async () => {
    const me = await actor();
    const { id } = await doneExport(me.userId);
    const url = new URL((await downloadUrl(await me.get(id))) ?? "", "http://localhost");
    const extended = new URLSearchParams(url.search);
    extended.set("expires", String(Number(extended.get("expires")) + 3_600));
    const tampered = new URLSearchParams(url.search);
    tampered.set("signature", "x".repeat(43));
    for (const search of [`?${extended}`, `?${tampered}`, "?download=true"]) {
      expect((await me.get(id, search)).status).toBe(404);
    }
  });

  it("người khác không xem được trạng thái và không dùng được đường dẫn đã ký", async () => {
    const [me, other] = [await actor(), await actor()];
    const { id } = await doneExport(me.userId);
    const { search } = new URL((await downloadUrl(await me.get(id))) ?? "", "http://localhost");
    expect((await other.get(id)).status).toBe(404);
    expect((await other.get(id, search)).status).toBe(404);
  });

  it("yêu cầu đang chờ chưa có đường dẫn tải", async () => {
    const me = await actor();
    const { requestId } = (await (await me.post({ kind: "EXPORT" })).json()) as {
      requestId: string;
    };
    expect(await (await me.get(requestId)).json()).toMatchObject({
      status: "PENDING",
      downloadUrl: null,
    });
  });
});

describe("API-153", () => {
  it("chỉ trả yêu cầu của mình, mới nhất trước, lọc theo loại và phân trang", async () => {
    const [me, other] = [await actor(), await actor()];
    await doneExport(other.userId);
    const { id } = await doneExport(me.userId);
    now = new Date(START.getTime() + HOUR);
    await me.post({ kind: "DELETE", confirmText: ACCOUNT_DELETION_CONFIRM_TEXT });

    type Page = { data: { requestId: string; kind: string }[]; meta: { total: number } };
    const all = (await (await me.list()).json()) as Page;
    expect(all.data.map((row) => row.kind)).toEqual(["DELETE", "EXPORT"]);
    const exports = (await (await me.list("?kind=EXPORT")).json()) as Page;
    expect(exports.data.map((row) => row.requestId)).toEqual([id]);
    const second = (await (await me.list("?page=2&size=1")).json()) as Page;
    expect(second.data.map((row) => row.kind)).toEqual(["EXPORT"]);
    expect(JSON.stringify(all)).not.toContain("data-exports/");
  });
});
