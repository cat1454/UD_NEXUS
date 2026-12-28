import { describe, expect, it } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";

import { isCertificatePng } from "./certificate-storage";
import { privateResultsResponse, setTeamPostChoiceEndpoint } from "./team-results-endpoints";

describe("hợp đồng kết quả bảo mật của đội", () => {
  it("đăng ký API-39, API-40 và API-41, gồm media type PNG và các mã lỗi nghiệp vụ", () => {
    const { paths } = buildOpenApiDocument(apiEndpoints);
    const results = paths?.["/api/v1/teams/{teamId}/results"]?.get;
    expect(results?.operationId).toBe("API-39");
    expect(results?.responses?.["404"]).toHaveProperty(
      "description",
      expect.stringContaining("RESULTS_NOT_PUBLISHED"),
    );
    const choice = paths?.["/api/v1/teams/{teamId}/results/{resultId}/post-choice"]?.put;
    expect(choice?.operationId).toBe("API-40");
    expect(choice?.responses?.["403"]).toHaveProperty(
      "description",
      expect.stringContaining("NOT_TEAM_LEADER"),
    );
    const certificate = paths?.["/api/v1/teams/{teamId}/results/{resultId}/certificate"]?.get;
    expect(certificate?.operationId).toBe("API-41");
    expect(certificate?.responses?.["200"]).toMatchObject({
      content: { "image/png": { schema: { type: "string", format: "binary" } } },
    });
  });

  it("chỉ nhận hai lựa chọn và từ chối trường nội dung ngoài hợp đồng", () => {
    const schema = setTeamPostChoiceEndpoint.body!;
    expect(schema.safeParse({ postChoice: "POST_TO_FEED" }).success).toBe(false);
    expect(schema.safeParse({ postChoice: "ARCHIVE_PRIVATE" }).success).toBe(true);
    expect(schema.safeParse({ postChoice: "NONE" }).success).toBe(false);
    expect(schema.safeParse({ postChoice: "POST_TO_FEED", content: "Ý tưởng" }).success).toBe(true);
    for (const content of ["   ", "a".repeat(301)])
      expect(schema.safeParse({ postChoice: "POST_TO_FEED", content }).success).toBe(false);
    expect(schema.safeParse({ postChoice: "ARCHIVE_PRIVATE", content: "abc" }).success).toBe(false);
  });

  it("dùng null cho lựa chọn chưa xác nhận và từ chối trường kết quả nội bộ", () => {
    const row = {
      resultId: "ad5f0ef1-af46-4074-aa51-048e129904d6",
      roundId: "c0c89f12-6867-483e-abb2-45224b46d2b7",
      outcome: "ELIMINATED",
      awardTitle: null,
      extraAwards: ["Đội được yêu thích nhất"],
      councilComment: "Nhận xét riêng",
      medal: null,
      certificateAvailable: false,
      postChoice: null,
    };
    expect(privateResultsResponse.parse([row])).toEqual([row]);
    expect(privateResultsResponse.safeParse([{ ...row, postChoice: "NONE" }]).success).toBe(false);
    expect(privateResultsResponse.safeParse([{ ...row, internalRank: 3 }]).success).toBe(false);
  });

  it("kiểm tra magic bytes PNG trước khi gắn kiểu nội dung ảnh", () => {
    expect(isCertificatePng(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 0))).toBe(true);
    expect(isCertificatePng(Uint8Array.of(137, 80, 78, 71))).toBe(false);
    expect(isCertificatePng(new TextEncoder().encode("<html>Unexpected content"))).toBe(false);
  });
});
