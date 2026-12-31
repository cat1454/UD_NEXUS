import { createCompetitionBodySchema, updateCompetitionScalarBodySchema } from "./endpoints";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  buildTemplateRounds,
  competitionDraftFormSchema,
  competitionDraftSchema,
  defaultVietnamEveningDateTimeLocal,
  draftIssues,
  draftIssuesBeforeStep,
  formatLocalDateTime,
  isVietnamTwentyHours,
  slugifyCompetitionTitle,
  stepIndexForField,
  toCompetitionPatchBody,
} from "./schema";

const payload = {
  unitId: "019b2f7a-7c50-7000-8000-000000000001",
  template: "HACKATHON_48H" as const,
  title: "UD Hackathon",
  slug: "ud-hackathon",
  field: "Công nghệ",
  registrationDeadline: "2027-01-15T10:00:00.000Z",
  teamSizeMin: 3,
  teamSizeMax: 5,
  minUniversities: 2,
  rounds: [
    {
      name: "Chung kết",
      opensAt: "2027-01-20T00:00:00.000Z",
      deadlineAt: "2027-01-22T00:00:00.000Z",
      judgingDeadlineAt: "2027-01-23T00:00:00.000Z",
    },
  ],
  rubric: [
    { name: "Tính khả thi", description: "Có thể triển khai.", priority: 1 },
    { name: "Đổi mới", description: "Có điểm mới.", priority: 2 },
    { name: "Tác động", description: "Tạo tác động tích cực.", priority: 3 },
  ],
  dropPrompt: "Làm sao cải thiện giao thông quanh trường học?",
  dropQuestions: ["Ai được lợi nhiều nhất?"],
  dropSchedule: [{ startsAt: "2027-01-16T13:00:00.000Z" }],
};

describe("chặn mở bước sau khi bước trước còn thiếu (T-558)", () => {
  const form = {
    ...payload,
    title: "",
    rubric: payload.rubric.map((item) => ({ ...item, name: "" })),
  };

  it("chỉ nêu lỗi của các bước đứng trước bước muốn mở", () => {
    expect(draftIssuesBeforeStep(form, 0)).toEqual([]);
    const beforeRounds = new Set(draftIssuesBeforeStep(form, 2).map(({ key }) => key));
    expect(beforeRounds).toEqual(new Set(["title"]));
    const beforeReview = new Set(draftIssuesBeforeStep(form, 5).map(({ key }) => key));
    expect(beforeReview).toEqual(new Set(["title", "rubric"]));
  });

  it("xếp lỗi theo thứ tự bước và rỗng khi biểu mẫu hợp lệ", () => {
    expect(draftIssues(form)[0]?.key).toBe("title");
    expect(draftIssues(payload)).toEqual([]);
  });

  it("lỗi hạn đăng ký so với vòng 1 chỉ chặn sau bước Vòng thi", () => {
    const late = { ...payload, registrationDeadline: "2027-01-21T00:00:00.000Z" };
    expect(draftIssuesBeforeStep(late, stepIndexForField("rounds"))).toEqual([]);
    expect(
      draftIssuesBeforeStep(late, stepIndexForField("rounds") + 1).map(({ key }) => key),
    ).toContain("registrationDeadline");
  });
});

describe("competition draft contract", () => {
  it("accepts an API-83/API-84 body matching the documented structure", () => {
    expect(competitionDraftSchema.parse(payload)).toEqual(payload);
  });

  it("email liên hệ không bắt buộc, cắt khoảng trắng và phải đúng định dạng (T-440)", () => {
    const form = (contactEmail: string) =>
      competitionDraftFormSchema.safeParse({ ...payload, contactEmail });
    expect(form("  ").data?.contactEmail).toBeNull();
    expect(form(" btc@udn.vn ").data?.contactEmail).toBe("btc@udn.vn");
    expect(form("btc@").error?.issues[0]).toMatchObject({
      path: ["contactEmail"],
      message: "Email liên hệ chưa đúng định dạng, ví dụ btc@udn.vn.",
    });
    expect(form(`${"a".repeat(250)}@udn.vn`).success).toBe(false);
  });

  it("requires 3–5 rubric criteria and distinct tie-break order", () => {
    expect(
      competitionDraftSchema.safeParse({ ...payload, rubric: payload.rubric.slice(0, 2) }).success,
    ).toBe(false);
    expect(
      competitionDraftSchema.safeParse({
        ...payload,
        rubric: payload.rubric.map((item) => ({ ...item, priority: 1 })),
      }).success,
    ).toBe(false);
  });

  it("checks team constraints and round chronology", () => {
    expect(competitionDraftSchema.safeParse({ ...payload, teamSizeMin: 6 }).success).toBe(false);
    expect(
      competitionDraftSchema.safeParse({
        ...payload,
        rounds: [{ ...payload.rounds[0]!, deadlineAt: "2027-01-19T00:00:00.000Z" }],
      }).success,
    ).toBe(false);
  });

  it("requires registration to close before round one and avoids overlapping official sessions", () => {
    expect(
      competitionDraftSchema.safeParse({
        ...payload,
        registrationDeadline: "2027-01-21T00:00:00.000Z",
      }).success,
    ).toBe(false);
    expect(
      competitionDraftSchema.safeParse({
        ...payload,
        dropSchedule: [
          { startsAt: "2027-01-16T13:00:00.000Z" },
          { startsAt: "2027-01-16T13:04:00.000Z" },
        ],
      }).success,
    ).toBe(false);
  });

  it("transforms datetime-local form fields to the server ISO-8601 contract", () => {
    const input = {
      ...payload,
      registrationDeadline: "2027-01-15T10:00",
      teamSizeMin: "3",
      teamSizeMax: "5",
      minUniversities: "2",
      rounds: [
        {
          ...payload.rounds[0]!,
          opensAt: "2027-01-20T00:00",
          deadlineAt: "2027-01-22T00:00",
          judgingDeadlineAt: "2027-01-23T00:00",
        },
      ],
      rubric: payload.rubric.map((item) => ({ ...item, priority: String(item.priority) })),
      dropSchedule: [{ startsAt: defaultVietnamEveningDateTimeLocal(15) }],
    };
    const parsed = competitionDraftFormSchema.parse(input);
    expect(parsed.registrationDeadline).toMatch(/^2027-01-15T/);
    expect(parsed.rounds[0]?.opensAt).toContain("Z");
    expect(parsed.teamSizeMin).toBe(3);
    const draft = competitionDraftFormSchema.parse({
      ...input,
      title: "a".repeat(161),
      teamSizeMax: "21",
      field: "  ",
      prizeStructure: "  ",
      eligibilitySummary: "Sinh viên ĐHĐN",
      slug: "My_Demo",
    });
    expect(draft).toMatchObject({
      teamSizeMax: 21,
      field: null,
      prizeStructure: null,
      eligibilitySummary: "Sinh viên ĐHĐN",
      slug: "my_demo",
      unitId: payload.unitId,
    });
    expect(createCompetitionBodySchema.parse(draft)).toEqual(draft);
    const patch = toCompetitionPatchBody(draft);
    expect(updateCompetitionScalarBodySchema.parse(patch)).toEqual(patch);
    for (const invalid of [{ title: "x".repeat(256) }, { teamSizeMax: "32768" }]) {
      expect(competitionDraftFormSchema.safeParse({ ...input, ...invalid }).success).toBe(false);
    }
  });

  it("strips unitId when building PATCH payload for API-84", () => {
    const parsed = competitionDraftSchema.parse(payload);
    const patchBody = toCompetitionPatchBody({ ...parsed, title: "UD Hackathon v2" });
    expect("unitId" in patchBody).toBe(false);
    expect(patchBody.title).toBe("UD Hackathon v2");
  });

  it("enforces 20:00 Vietnam time (13:00 UTC) for official dropSchedule", () => {
    expect(isVietnamTwentyHours("2027-01-16T13:00:00.000Z")).toBe(true);
    expect(isVietnamTwentyHours("2027-01-16T02:00:00.000Z")).toBe(false);
    expect(
      competitionDraftSchema.safeParse({
        ...payload,
        dropSchedule: [{ startsAt: "2027-01-16T02:00:00.000Z" }],
      }).success,
    ).toBe(false);
  });

  it("computes default 20:00 Vietnam time regardless of browser timezone", () => {
    const offsetSpy = vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(300);
    try {
      const localValue = defaultVietnamEveningDateTimeLocal(15);
      expect(localValue).toMatch(/^\d{4}-\d{2}-\d{2}T08:00$/);
    } finally {
      offsetSpy.mockRestore();
    }
  });

  it("builds valid distinct round configurations for all three B01 templates", () => {
    const baseMs = Date.UTC(2026, 11, 19, 0, 0, 0);
    // Phiên ghép đội mặc định tính từ giờ hiện tại nên phải cùng mốc với các vòng.
    vi.useFakeTimers({ now: baseMs, toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    const hackathonRounds = buildTemplateRounds("HACKATHON_48H", baseMs);
    const startupRounds = buildTemplateRounds("STARTUP_3_ROUNDS", baseMs);
    const digitalRounds = buildTemplateRounds("DIGITAL_TRANSFORMATION", baseMs);

    expect(hackathonRounds).toHaveLength(1);
    expect(startupRounds).toHaveLength(3);
    expect(digitalRounds).toHaveLength(2);

    for (const [template, rounds] of [
      ["HACKATHON_48H", hackathonRounds],
      ["STARTUP_3_ROUNDS", startupRounds],
      ["DIGITAL_TRANSFORMATION", digitalRounds],
    ] as const) {
      const parsed = competitionDraftFormSchema.parse({
        ...payload,
        template,
        registrationDeadline: formatLocalDateTime(14, baseMs),
        teamSizeMin: "3",
        teamSizeMax: "5",
        minUniversities: "2",
        rounds,
        rubric: payload.rubric.map((item) => ({ ...item, priority: String(item.priority) })),
        dropSchedule: [{ startsAt: defaultVietnamEveningDateTimeLocal(15) }],
      });
      expect(parsed.rounds).toHaveLength(rounds.length);
    }
  });

  it("slugifies full Vietnamese titles including đ/Đ and maps validation errors to steps", () => {
    expect(slugifyCompetitionTitle("D")).toBe("d");
    expect(slugifyCompetitionTitle("Demo 2027")).toBe("demo-2027");
    expect(slugifyCompetitionTitle("Đổi mới sáng tạo Đà Nẵng 2027")).toBe(
      "doi-moi-sang-tao-da-nang-2027",
    );
    expect(slugifyCompetitionTitle("  Đấu trường Công nghệ!  ")).toBe("dau-truong-cong-nghe");

    const invalidSlug = competitionDraftSchema.safeParse({ ...payload, slug: "" });
    expect(invalidSlug.success).toBe(false);
    if (!invalidSlug.success) {
      expect(invalidSlug.error.issues[0]?.message).toBe("Vui lòng nhập đường dẫn ngắn.");
      expect(stepIndexForField(String(invalidSlug.error.issues[0]?.path[0]))).toBe(0);
    }

    expect(stepIndexForField("teamSizeMax")).toBe(1);
    expect(stepIndexForField("rounds")).toBe(2);
    expect(stepIndexForField("rubric")).toBe(3);
    expect(stepIndexForField("dropSchedule")).toBe(4);
  });
});
