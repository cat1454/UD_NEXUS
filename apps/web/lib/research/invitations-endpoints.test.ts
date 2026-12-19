import { describe, expect, it } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";

import {
  inviteResearchCollaboratorEndpoint,
  listMyResearchInvitationsEndpoint,
  listResearchCandidatesEndpoint,
  respondResearchInvitationEndpoint,
} from "./invitations-endpoints";

const validUuid = "01940000-0000-7000-8000-000000000001";

describe("R02 · hợp đồng tuyển cộng sự đề tài (T-154)", () => {
  it("API-148 kiểm tra query và từ chối NUL/vượt giới hạn", () => {
    expect(listResearchCandidatesEndpoint.query?.parse({})).toEqual({ page: 1, size: 20 });
    expect(listResearchCandidatesEndpoint.query?.safeParse({ q: "a\u0000b" }).success).toBe(false);
    expect(listResearchCandidatesEndpoint.query?.safeParse({ q: "a".repeat(121) }).success).toBe(
      false,
    );
    expect(listResearchCandidatesEndpoint.query?.safeParse({ size: 101 }).success).toBe(false);
    expect(listResearchCandidatesEndpoint.params?.safeParse({ id: "bad" }).success).toBe(false);
  });

  it.each([{}, { userId: "" }, { userId: "not-a-uuid" }, { userId: validUuid, extra: true }])(
    "API-137 từ chối %j",
    (body) => {
      expect(inviteResearchCollaboratorEndpoint.body?.safeParse(body).success).toBe(false);
    },
  );

  it("API-137 chấp nhận userId hợp lệ", () => {
    expect(inviteResearchCollaboratorEndpoint.body?.parse({ userId: validUuid })).toEqual({
      userId: validUuid,
    });
  });

  it.each([{}, { accept: "true" }, { accept: 1 }, { accept: true, reason: "ok" }])(
    "API-138 từ chối %j",
    (body) => {
      expect(respondResearchInvitationEndpoint.body?.safeParse(body).success).toBe(false);
    },
  );

  it("API-138 chấp nhận accept boolean và kiểm đủ 2 UUID params", () => {
    expect(respondResearchInvitationEndpoint.body?.parse({ accept: true })).toEqual({
      accept: true,
    });
    expect(respondResearchInvitationEndpoint.body?.parse({ accept: false })).toEqual({
      accept: false,
    });
    expect(
      respondResearchInvitationEndpoint.params?.safeParse({ id: validUuid, inviteId: "bad" })
        .success,
    ).toBe(false);
  });

  it("API-149 dùng phân trang chuẩn", () => {
    expect(listMyResearchInvitationsEndpoint.query?.parse({})).toEqual({ page: 1, size: 20 });
    expect(listMyResearchInvitationsEndpoint.query?.safeParse({ page: 0 }).success).toBe(false);
  });

  it("OpenAPI công bố đủ API-137, API-138, API-148, API-149 và không lộ PII ở API-148", () => {
    const { paths } = buildOpenApiDocument(apiEndpoints);
    const candidates = paths?.["/api/v1/research-projects/{id}/candidates"]?.get;
    const invite = paths?.["/api/v1/research-projects/{id}/invitations"]?.post;
    const myInvites = paths?.["/api/v1/me/research-invitations"]?.get;
    const respond = paths?.["/api/v1/research-projects/{id}/invitations/{inviteId}"]?.patch;

    expect(candidates?.operationId).toBe("API-148");
    for (const status of ["200", "400", "401", "403", "404", "409"]) {
      expect(candidates?.responses).toHaveProperty(status);
    }
    const candidatesJson = JSON.stringify(candidates?.responses?.["200"]);
    expect(candidatesJson).not.toContain("email");
    expect(candidatesJson).not.toContain("studentCode");
    expect(candidatesJson).not.toContain("bio");

    expect(invite?.operationId).toBe("API-137");
    expect(invite?.requestBody).toBeDefined();
    for (const status of ["201", "400", "401", "403", "404", "409", "503"]) {
      expect(invite?.responses).toHaveProperty(status);
    }

    expect(myInvites?.operationId).toBe("API-149");
    for (const status of ["200", "400", "401", "403"]) {
      expect(myInvites?.responses).toHaveProperty(status);
    }

    expect(respond?.operationId).toBe("API-138");
    expect(respond?.requestBody).toBeDefined();
    for (const status of ["200", "400", "401", "403", "404", "409", "503"]) {
      expect(respond?.responses).toHaveProperty(status);
    }
  });
});
