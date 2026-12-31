import { afterEach, describe, expect, it, vi } from "vitest";
import {
  acceptInvitation,
  type ApiClientError,
  createOrganizerUnit,
  inviteOrganizerMember,
  listMyOrganizerUnits,
  revokeOrganizerMember,
  updateOrganizerMemberRole,
  updateOrganizerUnit,
} from "./portal-client";

describe("portal-client CSRF & session handling", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("attaches X-CSRF-Token from /api/v1/auth/session on mutating requests", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === "/api/v1/auth/session") {
        return Promise.resolve(
          new Response(JSON.stringify({ csrfToken: "csrf-from-session-123" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }
      const headers = new Headers(init?.headers);
      expect(headers.get("X-CSRF-Token")).toBe("csrf-from-session-123");
      if (init?.method === "DELETE") {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, accepted: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await createOrganizerUnit({
      universityId: "11111111-1111-4111-8111-111111111111",
      name: "CLB IT",
      unitType: "CLUB",
      parentUnitId: "018f0000-0000-7000-8000-000000000002",
      contactName: "Dat",
      contactEmail: "dat@dut.udn.vn",
      evidenceUrl: "https://dut.udn.vn/evidence",
    });
    await updateOrganizerUnit("unit-1", { name: "CLB IT Updated" });
    await inviteOrganizerMember("unit-1", { email: "a@udn.vn", role: "COLLABORATOR" });
    await updateOrganizerMemberRole("unit-1", "user-1", "LEAD");
    await revokeOrganizerMember("unit-1", "user-1");
    await acceptInvitation("a".repeat(43));

    expect(fetchMock).toHaveBeenCalledTimes(12);
  });

  it("throws 401 UNAUTHENTICATED when session is expired", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 401 })));
    vi.stubGlobal("fetch", fetchMock);

    await expect(acceptInvitation("a".repeat(43))).rejects.toMatchObject({
      name: "ApiClientError",
      status: 401,
      code: "UNAUTHENTICATED",
    } satisfies Partial<ApiClientError>);
  });

  it("reads API-78 paginated { data, meta } response without calling session", async () => {
    const sampleUnit = {
      id: "unit-1",
      universityId: "11111111-1111-4111-8111-111111111111",
      name: "CLB Tin hoc DUT",
      unitType: "CLUB",
      parentUnitId: "018f0000-0000-7000-8000-000000000002",
      contactName: "Dat",
      contactEmail: "dat@dut.udn.vn",
      evidenceUrl: "https://dut.udn.vn/evidence",
      status: "NEEDS_INFO",
      reviewNote: "Bo sung minh chung",
      reviewedAt: null,
      createdAt: "2026-12-18T00:00:00.000Z",
      role: "LEAD",
    };
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ data: [sampleUnit], meta: { page: 1, size: 20, total: 1 } }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const units = await listMyOrganizerUnits();
    expect(units).toEqual([sampleUnit]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/organizer/units", expect.any(Object));
  });

  it("gửi multipart khi có tệp minh chứng và để trình duyệt tự đặt Content-Type", async () => {
    const calls: RequestInit[] = [];
    vi.stubGlobal("fetch", (_url: string, init: RequestInit = {}) => {
      calls.push(init);
      return Promise.resolve(Response.json({ csrfToken: "csrf", id: "unit-1" }));
    });
    const evidenceFile = new File(["%PDF-"], "quyet-dinh.pdf", { type: "application/pdf" });
    await updateOrganizerUnit("unit-1", { name: "CLB", evidenceFile });

    const { body, headers } = calls.at(-1)!;
    const form = body as FormData;
    expect(JSON.parse(form.get("profile") as string)).toEqual({ name: "CLB" });
    expect((form.get("evidence") as File).name).toBe("quyet-dinh.pdf");
    expect(new Headers(headers).has("content-type")).toBe(false);
  });
});
