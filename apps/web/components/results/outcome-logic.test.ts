import { describe, expect, it } from "vitest";

import {
  certificateFileName,
  classifyCertificate,
  classifyPostChoice,
  classifyPublic,
  classifyTeam,
  formatPublishTime,
  parseProblem,
  safeProductUrl,
} from "./outcome-logic";

describe("Lớp 1 (API-19)", () => {
  const wrap = (teams: unknown[]) => ({
    competition: { slug: "hk", title: "Hackathon" },
    round: { id: "r1", seq: 1, name: "Vòng 1" },
    publishedAt: "2027-01-10T10:00:00.000Z",
    teams,
  });

  it("chỉ giữ đội đạt giải hoặc đi tiếp và bỏ điểm, thứ hạng, đội bị loại", () => {
    const state = classifyPublic(
      200,
      wrap([
        { teamName: "A", outcome: "AWARDED", awardTitle: "Nhất", score: 9.5, rank: 1 },
        { teamName: "B", outcome: "ADVANCED", averageScore: 7, finalRank: 2 },
        { teamName: "C", outcome: "ELIMINATED", score: 3, rank: 99 },
      ]),
    );
    expect(state.kind).toBe("published");
    if (state.kind !== "published") return;
    expect(state.data.awarded.map((item) => item.teamName)).toEqual(["A"]);
    expect(state.data.advanced.map((item) => item.teamName)).toEqual(["B"]);
    expect(JSON.stringify(state)).not.toMatch(/score|rank|9\.5|"C"/i);
  });

  it("đọc huy hiệu trường code/name, tóm tắt và nhiều liên kết sản phẩm, bỏ liên kết không phải http(s)", () => {
    const state = classifyPublic(
      200,
      wrap([
        {
          teamName: "A",
          outcome: "AWARDED",
          awardTitle: "Nhất",
          publicSummary: "Tóm tắt",
          schools: [
            { code: "DUT", name: "ĐH Bách khoa" },
            { code: "DUE", name: "ĐH Kinh tế" },
          ],
          productLinks: [
            { url: "https://demo.example.org/1", host: "other.example" },
            { url: "http://demo.example.org/", host: "demo.example.org" },
            { url: "https://user@demo.example.org/", host: "demo.example.org" },
            { url: "https://github.com/x", host: "github.com" },
            { url: "javascript:alert(1)", host: "x" },
          ],
        },
      ]),
    );
    expect(state.kind).toBe("published");
    if (state.kind !== "published") return;
    expect(state.data).toMatchObject({ competitionName: "Hackathon", roundName: "Vòng 1" });
    expect(state.data.awarded[0]).toMatchObject({
      summary: "Tóm tắt",
      schools: [
        { code: "DUT", name: "ĐH Bách khoa" },
        { code: "DUE", name: "ĐH Kinh tế" },
      ],
      productLinks: [
        { url: "https://demo.example.org/1", host: "demo.example.org" },
        { url: "https://github.com/x", host: "github.com" },
      ],
    });
  });

  it("chỉ nhận ảnh cùng gốc và chỉ cho đội đạt giải", () => {
    const photoUrl = "/api/v1/competitions/c/results/r/photo?v=1";
    const team = (teamName: string, outcome: string, url: string) => ({
      teamName,
      outcome,
      photoUrl: url,
    });
    const state = classifyPublic(
      200,
      wrap([
        team("A", "AWARDED", photoUrl),
        team("B", "AWARDED", "https://example.org/a.jpg"),
        team("C", "ADVANCED", photoUrl),
      ]),
    );
    if (state.kind !== "published") throw new Error(state.kind);
    expect(state.data.awarded.map((item) => item.photoUrl)).toEqual([photoUrl, null]);
    expect(state.data.advanced[0]?.photoUrl).toBeNull();
  });

  it("phản hồi sai hợp đồng (khóa cũ items/competitionName) là lỗi, không im lặng hiện trống", () => {
    expect(classifyPublic(200, { competitionName: "x", items: [] }).kind).toBe("error");
  });

  it("chưa công bố: có hoặc không có thời điểm hẹn", () => {
    const body = (details?: Record<string, unknown>) => ({
      errorCode: "RESULTS_NOT_PUBLISHED",
      message: "m",
      hint: "h",
      ...(details ? { details } : {}),
    });
    expect(classifyPublic(404, body({ publishAt: "2027-01-20T13:00:00Z" }))).toEqual({
      kind: "not-published",
      publishAt: "2027-01-20T13:00:00Z",
    });
    expect(classifyPublic(404, body())).toEqual({ kind: "not-published", publishAt: null });
    expect(classifyPublic(404, body({ publishAt: "rác" }))).toEqual({
      kind: "not-published",
      publishAt: null,
    });
  });

  it("cuộc thi không tồn tại, lỗi máy chủ và dữ liệu sai", () => {
    expect(classifyPublic(404, { errorCode: "NOT_FOUND", message: "m", hint: "h" }).kind).toBe(
      "not-found",
    );
    expect(classifyPublic(500, { message: "m", hint: "h", correlationId: "c-1" })).toMatchObject({
      kind: "error",
      problem: { correlationId: "c-1" },
    });
    expect(classifyPublic(200, { teams: "x" }).kind).toBe("error");
  });

  it("liên kết sản phẩm chỉ nhận http(s)", () => {
    expect(safeProductUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(safeProductUrl("javascript:alert(1)")).toBeNull();
    expect(safeProductUrl("data:text/html,x")).toBeNull();
    expect(safeProductUrl("không phải url")).toBeNull();
    expect(safeProductUrl(null)).toBeNull();
  });
});

describe("Lớp 2 (API-39..41)", () => {
  const item = {
    resultId: "r1",
    roundId: "rd1",
    outcome: "ELIMINATED",
    councilComment: "Tốt",
    certificateAvailable: false,
    postChoice: null,
  };

  it("phân loại 200, 401, 404 chưa công bố, 404 đội khác và lỗi", () => {
    expect(classifyTeam(200, [item])).toMatchObject({ kind: "ready" });
    expect(classifyTeam(401, null).kind).toBe("unauthenticated");
    expect(
      classifyTeam(404, { errorCode: "RESULTS_NOT_PUBLISHED", message: "m", hint: "h" }).kind,
    ).toBe("not-published");
    expect(classifyTeam(404, { errorCode: "NOT_FOUND", message: "m", hint: "h" }).kind).toBe(
      "not-found",
    );
    expect(classifyTeam(404, null).kind).toBe("not-found");
    expect(classifyTeam(200, [{ ...item, outcome: "LẠ" }]).kind).toBe("error");
    expect(classifyTeam(503, null).kind).toBe("error");
  });

  it("API-40: lưu, hết phiên, lý do từ API", () => {
    expect(classifyPostChoice(200, {}).kind).toBe("saved");
    expect(classifyPostChoice(401, {}).kind).toBe("unauthenticated");
    expect(
      classifyPostChoice(403, {
        errorCode: "NOT_TEAM_LEADER",
        message: "Chỉ Trưởng nhóm",
        hint: "h",
      }),
    ).toMatchObject({ kind: "failed", problem: { errorCode: "NOT_TEAM_LEADER" } });
  });

  it("API-41: PNG sẵn sàng, 404 chưa kết xuất, còn lại lỗi", () => {
    expect(classifyCertificate(200, "image/png").kind).toBe("ready");
    expect(classifyCertificate(200, "text/html").kind).toBe("failed");
    expect(classifyCertificate(404, null).kind).toBe("not-ready");
    expect(classifyCertificate(500, null).kind).toBe("failed");
    expect(certificateFileName("12345678-aaaa", "abcdefgh-bbbb")).toBe(
      "chung-nhan-12345678-abcdefgh.png",
    );
  });
});

describe("thời gian và lỗi", () => {
  it("hiển thị theo giờ Việt Nam", () => {
    expect(formatPublishTime("2027-01-20T13:00:00.000Z")).toBe("20:00 20/01/2027 (GMT+7)");
    expect(formatPublishTime("rác")).toBe("");
  });
  it("thân lỗi lạ dùng thông điệp chung", () => {
    expect(parseProblem(undefined).message).toContain("không đọc được");
  });
});
