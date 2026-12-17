import { randomUUID } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiRoute } from "@/lib/api/route";

import { removeTeamMemberEndpoint, transferTeamLeaderEndpoint } from "./endpoints";

describe("Hợp đồng API-26 và API-27", () => {
  it("đăng ký hai đường dẫn, 204 rỗng và 200 có schema trong OpenAPI", () => {
    const { paths } = buildOpenApiDocument(apiEndpoints);
    const remove = paths?.["/api/v1/teams/{teamId}/members/{userId}"]?.delete;
    const transfer = paths?.["/api/v1/teams/{teamId}/leader-transfer"]?.post;
    expect(remove?.operationId).toBe("API-26");
    expect(remove?.responses?.["204"]).toHaveProperty("description");
    expect(remove?.responses?.["204"]).not.toHaveProperty("content");
    expect(transfer?.operationId).toBe("API-27");
    expect(transfer?.requestBody).toBeDefined();
    expect(transfer?.responses?.["200"]).toHaveProperty(["content", "application/json", "schema"]);
    expect(
      transferTeamLeaderEndpoint.response.schema?.safeParse({
        teamId: randomUUID(),
        leaderUserId: randomUUID(),
      }).success,
    ).toBe(true);
  });

  it("trả lỗi thống nhất khi ID thành viên, đội hoặc Trưởng nhóm mới sai", async () => {
    const handle = vi.fn(() => new Response(null, { status: 204 }));
    const remove = apiRoute(removeTeamMemberEndpoint, handle);
    const transfer = apiRoute(transferTeamLeaderEndpoint, handle);
    const teamId = randomUUID();
    const removeRequest = new Request(`http://localhost/api/v1/teams/${teamId}/members/invalid`, {
      method: "DELETE",
    });
    const transferRequest = () =>
      new Request(`http://localhost/api/v1/teams/${teamId}/leader-transfer`, {
        method: "POST",
        body: JSON.stringify({ newLeaderUserId: "invalid" }),
      });

    for (const response of [
      await remove(removeRequest, { params: Promise.resolve({ teamId, userId: "invalid" }) }),
      await transfer(transferRequest(), { params: Promise.resolve({ teamId }) }),
      await transfer(transferRequest(), { params: Promise.resolve({ teamId: "invalid" }) }),
    ]) {
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ errorCode: "VALIDATION_ERROR" });
    }
    expect(handle).not.toHaveBeenCalled();
  });
});
