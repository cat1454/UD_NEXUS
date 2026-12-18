import { describe, expect, it } from "vitest";

import {
  checkSchedule,
  classifyLoad,
  classifyPublish,
  classifySave,
  draftRowsFrom,
  formatVietnamTime,
  moveItem,
  parseProblem,
  previewResponseSchema,
  rankingsResponseSchema,
  resolveAttempt,
  saveRequestBody,
  tieDraftsFrom,
  toPublishAtIso,
  toVietnamInput,
  validateDraft,
  type RankingsResponse,
} from "./publishing-logic";

const rankings = (over: Record<string, unknown> = {}): RankingsResponse =>
  rankingsResponseSchema.parse({
    roundId: "r1",
    tieNeedsDecision: false,
    rankings: [
      { teamId: "a", teamName: "Đội A", rank: 1, averageScore: 8.75 },
      { teamId: "b", teamName: "Đội B", rank: 2, averageScore: 8.4 },
    ],
    ...over,
  });

describe("giờ hẹn theo Asia/Ho_Chi_Minh", () => {
  it("đổi giờ nhập thành UTC với độ lệch +07:00, không phụ thuộc múi giờ máy", () => {
    expect(toPublishAtIso("2027-01-20T20:00")).toBe("2027-01-20T13:00:00.000Z");
    expect(toPublishAtIso("2027-01-01T00:30")).toBe("2026-12-31T17:30:00.000Z");
  });

  it("từ chối ngày không tồn tại và định dạng sai", () => {
    expect(toPublishAtIso("2027-02-31T10:00")).toBeNull();
    expect(toPublishAtIso("2027-01-20 20:00")).toBeNull();
    expect(toPublishAtIso("")).toBeNull();
  });

  it("hiển thị theo giờ Việt Nam", () => {
    expect(formatVietnamTime("2027-01-20T13:00:00.000Z")).toBe("20:00 20/01/2027 (GMT+7)");
    expect(formatVietnamTime("2026-12-31T17:30:00Z")).toBe("00:30 01/01/2027 (GMT+7)");
    expect(formatVietnamTime("không phải ngày")).toBe("không rõ thời điểm");
  });

  it("toVietnamInput là nghịch đảo của toPublishAtIso", () => {
    const iso = "2027-01-20T13:00:00.000Z";
    expect(toPublishAtIso(toVietnamInput(new Date(iso)))).toBe(iso);
  });

  it("bắt buộc giờ hẹn ở tương lai ít nhất 1 phút", () => {
    const now = new Date("2027-01-20T13:00:00.000Z"); // 20:00 giờ Việt Nam
    expect(checkSchedule("", now).kind).toBe("invalid");
    expect(checkSchedule("2027-01-20T20:00", now).kind).toBe("invalid");
    expect(checkSchedule("2027-01-20T19:00", now).kind).toBe("invalid");
    expect(checkSchedule("2027-01-20T20:01", now)).toEqual({
      kind: "ok",
      publishAt: "2027-01-20T13:01:00.000Z",
    });
  });
});

describe("Idempotency-Key của lần công bố", () => {
  it("giữ khóa khi thử lại cùng thao tác, đổi khóa khi đổi giờ hẹn hoặc chế độ", () => {
    let n = 0;
    const create = () => `k${++n}`;
    const first = resolveAttempt(null, null, create);
    expect(resolveAttempt(first, null, create)).toBe(first);
    const scheduled = resolveAttempt(first, "2027-01-20T13:00:00.000Z", create);
    expect(scheduled.key).not.toBe(first.key);
    expect(resolveAttempt(scheduled, "2027-01-20T13:00:00.000Z", create)).toBe(scheduled);
    expect(resolveAttempt(scheduled, "2027-01-21T13:00:00.000Z", create).key).not.toBe(
      scheduled.key,
    );
  });
});

describe("phân loại phản hồi", () => {
  it("API-101: 401, 404, lỗi và dữ liệu hợp lệ", () => {
    const body = { roundId: "r1", tieNeedsDecision: false, rankings: [] };
    expect(classifyLoad(401, {}, rankingsResponseSchema).kind).toBe("unauthenticated");
    expect(classifyLoad(404, { errorCode: "NOT_FOUND" }, rankingsResponseSchema).kind).toBe(
      "not-found",
    );
    expect(classifyLoad(200, body, rankingsResponseSchema).kind).toBe("ok");
    expect(classifyLoad(200, { bad: true }, rankingsResponseSchema).kind).toBe("error");
    const incomplete = classifyLoad(
      409,
      { errorCode: "SCORING_INCOMPLETE", message: "m", hint: "h", correlationId: "c-1" },
      rankingsResponseSchema,
    );
    expect(incomplete).toMatchObject({
      kind: "error",
      problem: { errorCode: "SCORING_INCOMPLETE", correlationId: "c-1" },
    });
  });

  it("API-104: 200 công bố, 202 hẹn giờ, 409 đã công bố, lỗi khác", () => {
    const roundId = "11111111-1111-4111-8111-111111111111";
    const time = "2027-01-01T00:00:00Z";
    const published = { status: "PUBLISHED", roundId, publishedAt: time, resultCount: 3 };
    const scheduled = { status: "SCHEDULED", roundId, publishAt: time };
    expect(classifyPublish(200, published, roundId)).toEqual({
      kind: "published",
      publishedAt: time,
    });
    expect(classifyPublish(202, scheduled, roundId)).toEqual({
      kind: "scheduled",
      publishAt: time,
    });
    const problem = { message: "m", hint: "h" };
    expect(
      classifyPublish(409, { ...problem, errorCode: "RESULTS_ALREADY_PUBLISHED" }, roundId).kind,
    ).toBe("already-published");
    expect(classifyPublish(500, { ...problem, errorCode: "INTERNAL_ERROR" }, roundId).kind).toBe(
      "failed",
    );
    expect(classifyPublish(401, null, roundId).kind).toBe("unauthenticated");
    expect(classifyPublish(409, { ...problem, errorCode: "CONFLICT" }, roundId).kind).toBe(
      "unknown",
    );
    expect(classifyPublish(200, "rác", roundId).kind).toBe("unknown");
    expect(classifyPublish(200, scheduled, roundId).kind).toBe("unknown");
    expect(classifyPublish(202, published, roundId).kind).toBe("unknown");
    expect(classifyPublish(200, published, "another-round").kind).toBe("unknown");
    expect(classifyPublish(504, null, roundId).kind).toBe("unknown");
  });

  it("API-102 và thân lỗi lạ", () => {
    expect(classifySave(200, {}).kind).toBe("saved");
    expect(classifySave(400, { errorCode: "VALIDATION_ERROR", message: "m", hint: "h" }).kind).toBe(
      "failed",
    );
    expect(parseProblem(null).message).toContain("không đọc được");
  });
});

describe("bản nháp", () => {
  it("bắt buộc chọn kết quả, tên giải khi Đạt giải và lý do khi vẫn đồng điểm", () => {
    const data = rankings({
      tieNeedsDecision: true,
      tieGroups: [{ teamIds: ["a", "b"] }],
    });
    const rows = {
      a: { outcome: "AWARDED" as const, awardTitle: " ", councilComment: "", publicSummary: "" },
      b: { outcome: "" as const, awardTitle: "", councilComment: "", publicSummary: "" },
    };
    const errors = validateDraft(data, rows, tieDraftsFrom(data));
    expect(Object.keys(errors).sort()).toEqual(["award:a", "outcome:b", "tie:0"]);
  });

  it("dựng thân PUT: chỉ gửi awardTitle khi Đạt giải, chỉ gửi quyết định đã có lý do", () => {
    const data = rankings({ tieGroups: [{ teamIds: ["a", "b"] }] });
    const rows = {
      a: {
        outcome: "AWARDED" as const,
        awardTitle: " Giải Nhất ",
        councilComment: " Tốt ",
        publicSummary: "Tóm tắt",
      },
      b: {
        outcome: "ELIMINATED" as const,
        awardTitle: "bỏ",
        councilComment: "",
        publicSummary: "",
      },
    };
    const ties = [{ teamIds: ["a", "b"], orderedTeamIds: ["b", "a"], reason: "  Khả thi hơn " }];
    const body = JSON.parse(saveRequestBody(data, rows, ties)) as {
      results: Record<string, unknown>[];
      tieDecisions: unknown[];
    };
    expect(body.results[0]).toEqual({
      teamId: "a",
      outcome: "AWARDED",
      awardTitle: "Giải Nhất",
      councilComment: "Tốt",
      publicSummary: "Tóm tắt",
    });
    expect(body.results[1]).not.toHaveProperty("awardTitle");
    expect(body.tieDecisions).toEqual([
      { teamIds: ["a", "b"], orderedTeamIds: ["b", "a"], reason: "Khả thi hơn" },
    ]);
    expect(saveRequestBody(data, rows, [{ ...ties[0]!, reason: " " }])).toContain(
      '"tieDecisions":[]',
    );
  });

  it("khôi phục Dự thảo đã lưu và không đổi thứ hạng backend trả", () => {
    const data = rankings({
      rankings: [
        {
          teamId: "b",
          teamName: "Đội B",
          rank: 1,
          averageScore: 9,
          draft: { outcome: "ADVANCED" },
        },
        { teamId: "a", teamName: "Đội A", rank: 2, averageScore: 9.5 },
      ],
      tieGroups: [
        { teamIds: ["a", "b"], decision: { orderedTeamIds: ["a", "b"], reason: "Lý do" } },
      ],
    });
    expect(draftRowsFrom(data).b?.outcome).toBe("ADVANCED");
    expect(draftRowsFrom(data).a?.outcome).toBe("");
    expect(tieDraftsFrom(data)[0]).toMatchObject({ orderedTeamIds: ["a", "b"], reason: "Lý do" });
    expect(data.rankings.map((item) => item.rank)).toEqual([1, 2]);
  });

  it("moveItem đổi chỗ và giữ nguyên khi ra ngoài biên", () => {
    expect(moveItem(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveItem(["a", "b", "c"], 2, 1)).toEqual(["a", "b", "c"]);
  });
});

it("xem trước đúng trường công khai, bỏ URL không an toàn và lấy host từ URL", () => {
  const result = previewResponseSchema.parse({
    privateLayer: [],
    publicLayer: {
      items: [
        {
          teamName: "A",
          outcome: "ADVANCED",
          schools: [{ code: "DUT", name: "Bách khoa" }],
          productLinks: [
            { url: "https://example.org/demo", host: "other.example" },
            { url: "javascript:void(0)", host: "demo" },
          ],
        },
      ],
    },
  });
  expect(result.publicLayer.items[0]).toMatchObject({
    schools: ["DUT · Bách khoa"],
    productLinks: [{ url: "https://example.org/demo", host: "example.org" }],
  });
});
