import { ApiError, CORRELATION_ID_HEADER } from "@ud-nexus/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { errorResponse } from "@/lib/api/route";
import { invitationApiRoute } from "./privacy";
import { acceptOrganizerInvitationEndpoint } from "./endpoints";
import { invitationLogSafeRequest, invitationPublicError } from "./privacy";

const secret = "sentinel-invitation-token";
afterEach(() => {
  vi.restoreAllMocks();
});
describe("invitation error privacy", () => {
  it.each(["INVITATION_INVALID", "CSRF_INVALID", "UNAUTHENTICATED", "INTERNAL_ERROR"] as const)(
    "removes token and recipient from %s responses and logs",
    async (code) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const source = new Request(
        `http://localhost/api/v1/invitations/${secret}/accept?debug=${secret}`,
        {
          method: "POST",
          headers: {
            cookie: "session=test",
            "x-csrf-token": "csrf",
            [CORRELATION_ID_HEADER]: secret,
          },
        },
      );
      const safe = invitationLogSafeRequest(source);
      expect(safe.headers.get("cookie")).toBe("session=test");
      expect(safe.headers.get("x-csrf-token")).toBe("csrf");
      const error = invitationPublicError(
        new ApiError(code, {
          message: secret,
          hint: "recipient@example.test",
          details: { token: secret },
          cause: new Error(secret),
        }),
      );
      const response = errorResponse(error, safe, safe.headers.get(CORRELATION_ID_HEADER)!);
      const output = JSON.stringify({
        body: (await response.json()) as unknown,
        headers: [...response.headers],
        warn: warn.mock.calls,
        log: log.mock.calls,
      });
      expect(output).not.toContain(secret);
      expect(output).not.toContain("recipient@example.test");
      expect(error.errorCode).toBe(code);
      expect(new URL(source.url).pathname).toContain(secret);
    },
  );
  it("uses a generic error for unknown provider failures", () => {
    const result = invitationPublicError(new Error(secret));
    expect(result.errorCode).toBe("INTERNAL_ERROR");
    expect(result.cause).toBeUndefined();
    expect(result.message).not.toContain(secret);
  });

  it.each(["UNAUTHENTICATED", "CSRF_INVALID", "INVITATION_INVALID", "INTERNAL_ERROR"] as const)(
    "redacts the route token for API-81 %s responses and logs",
    async (code) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const token = `secret_${"x".repeat(48)}`;
      const handler = vi.fn(() => {
        throw new ApiError(code, {
          message: token,
          hint: token,
          details: { token },
          cause: new Error(token),
        });
      });
      const route = invitationApiRoute(acceptOrganizerInvitationEndpoint, handler);
      const response = await route(
        new Request(`http://localhost/api/v1/invitations/${token}/accept?token=${token}`, {
          method: "POST",
          headers: {
            cookie: "ud_session=opaque",
            "x-csrf-token": "csrf",
            referer: `http://localhost/invitations/${token}`,
            [CORRELATION_ID_HEADER]: token,
          },
        }),
        { params: Promise.resolve({ token }) },
      );
      const output = JSON.stringify({
        body: (await response.json()) as unknown,
        headers: [...response.headers],
        warn: warn.mock.calls,
        log: log.mock.calls,
      });
      const expectedStatus = {
        UNAUTHENTICATED: 401,
        CSRF_INVALID: 403,
        INVITATION_INVALID: 409,
        INTERNAL_ERROR: 500,
      }[code];
      expect(response.status).toBe(expectedStatus);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(output).not.toContain(token);
      expect(handler).toHaveBeenCalledOnce();
    },
  );

  it("redacts invalid token values from validation responses and logs", async () => {
    const token = "short-secret-token";
    const response = await invitationApiRoute(acceptOrganizerInvitationEndpoint, vi.fn())(
      new Request(`http://localhost/api/v1/invitations/${token}/accept`, { method: "POST" }),
      { params: Promise.resolve({ token }) },
    );
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(JSON.stringify(await response.json())).not.toContain(token);
  });

  it("does not include the token in a successful API-81 response", async () => {
    const token = `secret_${"x".repeat(48)}`;
    const response = await invitationApiRoute(
      acceptOrganizerInvitationEndpoint,
      vi.fn(() => Response.json({ accepted: true })),
    )(new Request(`http://localhost/api/v1/invitations/${token}/accept`, { method: "POST" }), {
      params: Promise.resolve({ token }),
    });
    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).not.toContain(token);
  });

  it("prevents caching and referrer propagation for API-81 responses", async () => {
    const token = `secret_${"x".repeat(48)}`;
    const response = await invitationApiRoute(
      acceptOrganizerInvitationEndpoint,
      vi.fn(() => Response.json({ accepted: true })),
    )(new Request(`http://localhost/api/v1/invitations/${token}/accept`, { method: "POST" }), {
      params: Promise.resolve({ token }),
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });
});
