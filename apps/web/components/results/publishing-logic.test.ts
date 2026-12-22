import { describe, expect, it } from "vitest";

import {
  buildBoard,
  checkSchedule,
  classifyLoad,
  classifyPublish,
  classifySave,
  draftExceptions,
  draftRowsFrom,
  formatVietnamTime,
  moveItem,
  parseProblem,
  previewResponseSchema,
  rankingsApiSchema,
  resolveAttempt,
  saveRequestBody,
  tieDraftsFrom,
  toPublishAtIso,
  toVietnamInput,
  validateDraft,
  type PreviewResponse,
  type RankingsResponse,
} from "./publishing-logic";

// Đúng hình dạng API-101 của T-064 (`apps/web/lib/judging/results-endpoints.ts`).
const rankingsApi = (over: Record<string, unknown> = {}) =>
  rankingsApiSchema.parse({
    data: [
      { teamId: "a", teamName: "Đội A", rank: 1, averageScore: 8.75, tieNeedsDecision: false },
      { teamId: "b", teamName: "Đội B", rank: 2, averageScore: 8.4, tieNeedsDecision: false },
    ],
    tieGroups: [],
    ...over,
  });

const rankings = (over: Record<string, unknown> = {}, preview: PreviewResponse | null = null) =>
  buildBoard(rankingsApi(over), preview) satisfies RankingsResponse;

const TIED = {
  data: [
    { teamId: "a", teamName: "Đội A", rank: 1, averageScore: 9, tieNeedsDecision: true },
    { teamId: "b", teamName: "Đội B", rank: 1, averageScore: 9, tieNeedsDecision: true },
  ],
  tieGroups: [{ rank: 1, teamIds: ["a", "b"] }],
};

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
    const body = { data: [], tieGroups: [] };
    expect(classifyLoad(401, {}, rankingsApiSchema).kind).toBe("unauthenticated");
    expect(classifyLoad(404, { errorCode: "NOT_FOUND" }, rankingsApiSchema).kind).toBe("not-found");
    expect(classifyLoad(200, body, rankingsApiSchema).kind).toBe("ok");
    // Hình dạng giả định cũ (rankings/resultsStatus) không còn được chấp nhận.
    expect(
      classifyLoad(200, { roundId: "r1", tieNeedsDecision: false, rankings: [] }, rankingsApiSchema)
        .kind,
    ).toBe("error");
    const incomplete = classifyLoad(
      409,
      { errorCode: "SCORING_INCOMPLETE", message: "m", hint: "h", correlationId: "c-1" },
      rankingsApiSchema,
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
    // Điểm chưa chốt: khác với đã công bố, CONFLICT (chưa rõ) và lỗi thường; giữ mã tương quan.
    expect(
      classifyPublish(
        409,
        { ...problem, errorCode: "SCORES_NOT_FINALIZED", correlationId: "c-9" },
        roundId,
      ),
    ).toEqual({
      kind: "scores-not-finalized",
      problem: {
        errorCode: "SCORES_NOT_FINALIZED",
        message: "Điểm của vòng chưa chốt nên chưa thể công bố kết quả.",
        hint: "Khóa lại các bảng điểm đã mở, lưu lại Kết quả Dự thảo rồi công bố hoặc hẹn giờ lại.",
        correlationId: "c-9",
      },
    });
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
    expect(
      classifySave(409, { errorCode: "RESULTS_ALREADY_PUBLISHED", message: "m", hint: "h" }).kind,
    ).toBe("already-published");
    expect(parseProblem(null).message).toContain("không đọc được");
  });
});

describe("bản nháp", () => {
  it("nêu các đội cần giải trình khi mức giải khác thứ hạng", () => {
    const row = (award: "GOLD" | "SILVER" | "OTHER") => ({
      outcome: "AWARDED" as const,
      award,
      awardTitle: "",
      councilComment: "",
      publicSummary: "",
    });
    const order = [{ teamId: "b" }, { teamId: "a" }];
    expect(draftExceptions(order, { a: row("GOLD"), b: row("SILVER") })).toEqual(["b", "a"]);
    expect(draftExceptions(order, { a: row("SILVER"), b: row("GOLD") })).toEqual([]);
    expect(draftExceptions(order, { a: row("GOLD"), b: row("OTHER") })).toEqual([]);
    expect(draftExceptions(order, {})).toEqual([]);
  });

  it("bắt buộc chọn kết quả, tên giải khi Đạt giải và lý do khi vẫn đồng điểm", () => {
    const data = rankings(TIED);
    expect(data.tieNeedsDecision).toBe(true);
    const rows = {
      a: {
        outcome: "AWARDED" as const,
        award: "OTHER" as const,
        awardTitle: " ",
        councilComment: "",
        publicSummary: "",
      },
      b: {
        outcome: "" as const,
        award: "" as const,
        awardTitle: "",
        councilComment: "",
        publicSummary: "",
      },
    };
    const errors = validateDraft(data, rows, tieDraftsFrom(data));
    expect(Object.keys(errors).sort()).toEqual(["award:a", "outcome:b", "tie:0"]);
  });

  it("dựng thân PUT: giải xếp hạng chỉ gửi medal, giải chỉ khi Đạt giải, văn bản trống thành null, quyết định có lý do", () => {
    const data = rankings(TIED);
    const rows = {
      a: {
        outcome: "AWARDED" as const,
        award: "GOLD" as const,
        awardTitle: "tên cũ đã bỏ",
        councilComment: " Tốt ",
        publicSummary: "Tóm tắt",
      },
      b: {
        outcome: "ELIMINATED" as const,
        award: "SILVER" as const,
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
      awardTitle: null,
      medal: "GOLD",
      councilComment: "Tốt",
      publicSummary: "Tóm tắt",
    });
    expect(body.results[1]).toEqual({
      teamId: "b",
      outcome: "ELIMINATED",
      awardTitle: null,
      medal: null,
      councilComment: null,
      publicSummary: null,
    });
    expect(body.tieDecisions).toEqual([
      { teamIds: ["a", "b"], orderedTeamIds: ["b", "a"], reason: "Khả thi hơn" },
    ]);
    expect(saveRequestBody(data, rows, [{ ...ties[0]!, reason: " " }])).toContain(
      '"tieDecisions":[]',
    );
  });

  it("giải khác gửi tên tự đặt; tên trùng giải Nhất, Nhì, Ba thì báo chọn trong danh sách", () => {
    const data = rankings();
    const other = (awardTitle: string) => ({
      outcome: "AWARDED" as const,
      award: "OTHER" as const,
      awardTitle,
      councilComment: "",
      publicSummary: "",
    });
    const rows = { a: other(" Giải Sáng tạo "), b: other("giải nhất") };
    expect(validateDraft(data, rows, [])).toMatchObject({
      "award:b": 'Chọn "Giải Nhất" trong danh sách thay vì tự gõ.',
    });
    expect(validateDraft(data, rows, [])).not.toHaveProperty("award:a");
    const body = JSON.parse(saveRequestBody(data, rows, [])) as { results: unknown[] };
    expect(body.results[0]).toMatchObject({ awardTitle: "Giải Sáng tạo", medal: null });
  });

  it.each([
    { medal: "GOLD", awardTitle: "Quán quân", expected: { award: "GOLD", awardTitle: "" } },
    { medal: null, awardTitle: "Giải nhì", expected: { award: "SILVER", awardTitle: "" } },
    {
      medal: null,
      awardTitle: "Giải Sáng tạo",
      expected: { award: "OTHER", awardTitle: "Giải Sáng tạo" },
    },
  ])("đọc dự thảo cũ $awardTitle ($medal) vào một ô giải", ({ medal, awardTitle, expected }) => {
    const preview = previewResponseSchema.parse({
      stale: false,
      publicLayer: [],
      privateLayer: [
        {
          resultId: "r-a",
          teamId: "a",
          teamName: "Đội A",
          outcome: "AWARDED",
          awardTitle,
          medal,
          councilComment: null,
        },
      ],
    });
    expect(draftRowsFrom(rankings({}, preview)).a).toMatchObject(expected);
  });

  it("khôi phục Dự thảo đã lưu từ API-103 và không đổi thứ hạng backend trả", () => {
    const preview: PreviewResponse = previewResponseSchema.parse({
      stale: true,
      publicLayer: [
        {
          teamId: "b",
          teamName: "Đội B",
          outcome: "ADVANCED",
          awardTitle: null,
          publicSummary: "Tóm tắt B",
        },
      ],
      privateLayer: [
        {
          resultId: "r-b",
          teamId: "b",
          teamName: "Đội B",
          outcome: "ADVANCED",
          awardTitle: null,
          councilComment: "Nhận xét B",
        },
      ],
    });
    const data = rankings(TIED, preview);
    expect(data.resultsStatus).toBe("STAGED");
    expect(data.isStale).toBe(true);
    expect(draftRowsFrom(data).b).toEqual({
      outcome: "ADVANCED",
      award: "",
      awardTitle: "",
      councilComment: "Nhận xét B",
      publicSummary: "Tóm tắt B",
    });
    expect(draftRowsFrom(data).a?.outcome).toBe("");
    // Quyết định phá hòa không được API trả lại: bắt đầu từ thứ tự backend, lý do trống.
    expect(tieDraftsFrom(data)[0]).toEqual({
      teamIds: ["a", "b"],
      orderedTeamIds: ["a", "b"],
      reason: "",
    });
    expect(data.rankings.map((item) => item.rank)).toEqual([1, 1]);
  });

  it("chưa có Dự thảo: trạng thái NONE, không cũ", () => {
    const data = rankings({}, { stale: false, publicLayer: [], privateLayer: [] });
    expect(data).toMatchObject({ resultsStatus: "NONE", isStale: false, tieNeedsDecision: false });
  });

  it("moveItem đổi chỗ và giữ nguyên khi ra ngoài biên", () => {
    expect(moveItem(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveItem(["a", "b", "c"], 2, 1)).toEqual(["a", "b", "c"]);
  });
});

it("API-103: nhận đúng hình dạng T-064, từ chối hình dạng giả định cũ", () => {
  expect(
    previewResponseSchema.safeParse({ stale: false, publicLayer: [], privateLayer: [] }).success,
  ).toBe(true);
  expect(
    previewResponseSchema.safeParse({ publicLayer: { items: [] }, privateLayer: [] }).success,
  ).toBe(false);
});
