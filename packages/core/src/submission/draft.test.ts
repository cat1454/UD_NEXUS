import { describe, expect, it } from "vitest";

import {
  SUBMISSION_LINK_CHECK_STATUSES as CONST_LINK_STATUSES,
  SUBMISSION_LINK_URL_MAX_LENGTH as CONST_URL_MAX_LENGTH,
  SUBMISSION_STATUSES as CONST_SUBMISSION_STATUSES,
} from "./constants";
import {
  SUBMISSION_FIELD_KEY_PATTERN,
  SUBMISSION_FIELD_LOCK_HEARTBEAT_SECONDS,
  SUBMISSION_FIELD_LOCK_TTL_SECONDS,
  SUBMISSION_LINK_CHECK_STATUSES,
  SUBMISSION_LINK_URL_MAX_LENGTH,
  SUBMISSION_MAX_FIELD_VALUE_LENGTH,
  SUBMISSION_STATUSES,
  buildDraftVersionContent,
  buildDropTakeawayInitialFields,
  checkRoundAllowsSubmissionInit,
  checkSubmissionEditable,
  extractDraftPayloadFromVersionContent,
  findModifiedDraftKeys,
  normalizeDraftLinkUrl,
  submissionFieldLockKey,
  submissionFieldLockKeyPrefix,
  submissionFieldLocksIndexKey,
} from "./draft";
import {
  SUBMISSION_LINK_CHECK_STATUSES as INDEX_LINK_STATUSES,
  SUBMISSION_LINK_URL_MAX_LENGTH as INDEX_URL_MAX_LENGTH,
  SUBMISSION_STATUSES as INDEX_SUBMISSION_STATUSES,
} from "../index";

const NOW = new Date("2027-01-10T10:00:00.000Z");
const BEFORE = new Date("2027-01-10T09:59:59.000Z");
const AFTER = new Date("2027-01-10T12:00:00.000Z");

describe("submission/draft: hằng số, khóa Redis và chuẩn hóa URL/nội dung (T-055)", () => {
  it("sinh khóa Redis khóa trường và kiểm tra cú pháp fieldKey khớp schema", () => {
    expect(SUBMISSION_FIELD_LOCK_TTL_SECONDS).toBe(60);
    expect(SUBMISSION_FIELD_LOCK_HEARTBEAT_SECONDS).toBe(20);
    expect(SUBMISSION_FIELD_KEY_PATTERN.test("pitch_deck-1.url")).toBe(true);
    expect(SUBMISSION_FIELD_KEY_PATTERN.test("a".repeat(50))).toBe(true);
    expect(SUBMISSION_FIELD_KEY_PATTERN.test("a".repeat(51))).toBe(false);
    expect(SUBMISSION_FIELD_KEY_PATTERN.test("bad:key")).toBe(false);
    expect(SUBMISSION_FIELD_KEY_PATTERN.test("_leading")).toBe(false);

    expect(submissionFieldLockKey("sub-1", "summary")).toBe("submission:field_lock:sub-1:summary");
    expect(submissionFieldLockKeyPrefix("sub-1")).toBe("submission:field_lock:sub-1:");
    expect(submissionFieldLocksIndexKey("sub-1")).toBe("submission:field_locks:sub-1");
  });

  it("normalizeDraftLinkUrl chỉ nhận https:// hợp lệ và chuẩn hóa tiền tố về chữ thường", () => {
    expect(normalizeDraftLinkUrl("  HTTPS://Drive.Google.com/file/d/abc/view  ")).toEqual({
      url: "https://Drive.Google.com/file/d/abc/view",
      host: "drive.google.com",
    });
    expect(normalizeDraftLinkUrl("http://example.com")).toBeNull();
    expect(normalizeDraftLinkUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeDraftLinkUrl("not-a-url")).toBeNull();
    expect(normalizeDraftLinkUrl("")).toBeNull();
    expect(normalizeDraftLinkUrl("https://github.com/org/a\u0000b")).toBeNull();
    expect(normalizeDraftLinkUrl("https://github.com/org/a\nb")).toBeNull();
  });

  it("dùng chung một nguồn định nghĩa constants.ts giữa draft và package index", () => {
    expect(SUBMISSION_STATUSES).toBe(CONST_SUBMISSION_STATUSES);
    expect(INDEX_SUBMISSION_STATUSES).toBe(CONST_SUBMISSION_STATUSES);
    expect(SUBMISSION_LINK_CHECK_STATUSES).toBe(CONST_LINK_STATUSES);
    expect(INDEX_LINK_STATUSES).toBe(CONST_LINK_STATUSES);
    expect(SUBMISSION_LINK_CHECK_STATUSES).toContain("BLOCKED_DOMAIN");
    expect(SUBMISSION_LINK_URL_MAX_LENGTH).toBe(CONST_URL_MAX_LENGTH);
    expect(INDEX_URL_MAX_LENGTH).toBe(CONST_URL_MAX_LENGTH);
  });

  it("buildDraftVersionContent & extractDraftPayloadFromVersionContent tương thích cả snapshot phẳng và D14", () => {
    const built = buildDraftVersionContent({ solution: "Giải pháp", problem: "Vấn đề" }, [
      { fieldKey: "repo", url: "https://github.com/org/repo" },
      { fieldKey: "deck", url: "https://docs.google.com/presentation/d/1" },
    ]);
    expect(extractDraftPayloadFromVersionContent(built)).toEqual({
      fields: { problem: "Vấn đề", solution: "Giải pháp" },
      links: [
        { fieldKey: "deck", url: "https://docs.google.com/presentation/d/1" },
        { fieldKey: "repo", url: "https://github.com/org/repo" },
      ],
    });

    // Tương thích bản ghi OFFICIAL/LINK_FIX có linksSnapshot ở tầng ngoài.
    expect(
      extractDraftPayloadFromVersionContent({
        title: "Bài chính thức",
        linksSnapshot: [{ fieldKey: "deck", url: "https://docs.google.com/presentation/d/9" }],
        filesSnapshot: [],
      }),
    ).toEqual({
      fields: { title: "Bài chính thức" },
      links: [{ fieldKey: "deck", url: "https://docs.google.com/presentation/d/9" }],
    });
  });

  it("findModifiedDraftKeys phát hiện đúng trường thêm/sửa/xóa và bỏ qua trường giữ nguyên", () => {
    expect(
      findModifiedDraftKeys({
        currentFields: { problem: "Cũ", solution: "Giữ nguyên" },
        currentLinks: [{ fieldKey: "deck", url: "https://docs.google.com/a" }],
        nextFields: { solution: "Giữ nguyên", problem: "Mới", summary: "Thêm" },
        nextLinks: [{ fieldKey: "deck", url: "https://docs.google.com/a" }],
      }),
    ).toEqual(["problem", "summary"]);

    expect(
      findModifiedDraftKeys({
        currentFields: { problem: "Cũ" },
        currentLinks: [{ fieldKey: "deck", url: "https://docs.google.com/a" }],
        nextFields: { problem: "Cũ" },
        nextLinks: [],
      }),
    ).toEqual(["deck"]);
  });
});

describe("submission/draft: quy tắc mở/khởi tạo và chỉnh sửa (QT7, B02, D14)", () => {
  it("checkRoundAllowsSubmissionInit cho phép khi đội hợp lệ, cuộc thi PUBLISHED, vòng OPEN và còn hạn", () => {
    expect(
      checkRoundAllowsSubmissionInit({
        teamStatus: "RECRUITING",
        competitionStatus: "PUBLISHED",
        roundStatus: "OPEN",
        submissionDeadline: AFTER,
        hasEligiblePreviousRound: true,
        now: NOW,
      }),
    ).toEqual({ allowed: true });

    expect(
      checkRoundAllowsSubmissionInit({
        teamStatus: "WITHDRAWN",
        competitionStatus: "PUBLISHED",
        roundStatus: "OPEN",
        submissionDeadline: AFTER,
        hasEligiblePreviousRound: true,
        now: NOW,
      }),
    ).toMatchObject({ allowed: false, errorCode: "CONFLICT" });

    expect(
      checkRoundAllowsSubmissionInit({
        teamStatus: "ELIGIBLE",
        competitionStatus: "PUBLISHED",
        roundStatus: "OPEN",
        submissionDeadline: AFTER,
        hasEligiblePreviousRound: false,
        now: NOW,
      }),
    ).toMatchObject({ allowed: false, errorCode: "CONFLICT" });

    expect(
      checkRoundAllowsSubmissionInit({
        teamStatus: "ELIGIBLE",
        competitionStatus: "PUBLISHED",
        roundStatus: "UPCOMING",
        submissionDeadline: AFTER,
        hasEligiblePreviousRound: true,
        now: NOW,
      }),
    ).toMatchObject({ allowed: false, errorCode: "ROUND_NOT_OPEN" });

    expect(
      checkRoundAllowsSubmissionInit({
        teamStatus: "ELIGIBLE",
        competitionStatus: "PUBLISHED",
        roundStatus: "OPEN",
        submissionDeadline: BEFORE,
        hasEligiblePreviousRound: true,
        now: NOW,
      }),
    ).toMatchObject({ allowed: false, errorCode: "DEADLINE_PASSED" });
  });

  it("checkSubmissionEditable cho phép DRAFT và SUBMITTED trước hạn; chặn WITHDRAWN, LINK_FIX_REQUIRED, UNDER_REVIEW và quá hạn", () => {
    for (const submissionStatus of ["DRAFT", "SUBMITTED"]) {
      expect(
        checkSubmissionEditable({
          teamStatus: "RECRUITING",
          submissionStatus,
          roundStatus: "OPEN",
          submissionDeadline: AFTER,
          now: NOW,
        }),
      ).toEqual({ editable: true });
    }

    expect(
      checkSubmissionEditable({
        teamStatus: "WITHDRAWN",
        submissionStatus: "DRAFT",
        roundStatus: "OPEN",
        submissionDeadline: AFTER,
        now: NOW,
      }),
    ).toMatchObject({ editable: false, errorCode: "CONFLICT" });

    expect(
      checkSubmissionEditable({
        teamStatus: "ELIGIBLE",
        submissionStatus: "LINK_FIX_REQUIRED",
        roundStatus: "OPEN",
        submissionDeadline: AFTER,
        now: NOW,
      }),
    ).toMatchObject({ editable: false, errorCode: "CONFLICT" });

    expect(
      checkSubmissionEditable({
        teamStatus: "ELIGIBLE",
        submissionStatus: "UNDER_REVIEW",
        roundStatus: "JUDGING",
        submissionDeadline: BEFORE,
        now: NOW,
      }),
    ).toMatchObject({ editable: false, errorCode: "CONFLICT" });

    expect(
      checkSubmissionEditable({
        teamStatus: "ELIGIBLE",
        submissionStatus: "DRAFT",
        roundStatus: "OPEN",
        submissionDeadline: BEFORE,
        now: NOW,
      }),
    ).toMatchObject({ editable: false, errorCode: "DEADLINE_PASSED" });

    expect(
      checkSubmissionEditable({
        teamStatus: "ELIGIBLE",
        competitionStatus: "ARCHIVED",
        submissionStatus: "DRAFT",
        roundStatus: "OPEN",
        submissionDeadline: AFTER,
        now: NOW,
      }),
    ).toMatchObject({ editable: false, errorCode: "ROUND_NOT_OPEN" });

    expect(
      checkSubmissionEditable({
        teamStatus: "ELIGIBLE",
        competitionStatus: "PUBLISHED",
        hasEligiblePreviousRound: false,
        submissionStatus: "DRAFT",
        roundStatus: "OPEN",
        submissionDeadline: AFTER,
        now: NOW,
      }),
    ).toMatchObject({ editable: false, errorCode: "CONFLICT" });
  });

  it("chuẩn hóa UUID chữ thường cho khóa trường Redis (API-30, API-31)", async () => {
    const { submissionFieldLockKey, submissionFieldLockKeyPrefix, submissionFieldLocksIndexKey } =
      await import("./draft");
    const upper = "01940000-0000-7000-8000-ABCDEF123456";
    const lower = upper.toLowerCase();
    expect(submissionFieldLockKey(upper, "problem")).toBe(`submission:field_lock:${lower}:problem`);
    expect(submissionFieldLockKeyPrefix(upper)).toBe(`submission:field_lock:${lower}:`);
    expect(submissionFieldLocksIndexKey(upper)).toBe(`submission:field_locks:${lower}`);
  });
});

function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

describe("buildDropTakeawayInitialFields (N04, T-099)", () => {
  it("chuyển đề bài và các ý đã ghim thành problemStatement và proposedSolution hợp lệ", () => {
    const fields = buildDropTakeawayInitialFields({
      prompt: "  Giảm rác thải nhựa tại ký túc xá ĐHĐN.  ",
      pinnedPoints: ["Thu gom chai theo tầng", "  ", "Đổi điểm thưởng căng tin"],
    });

    expect(fields).toEqual({
      problemStatement: "Giảm rác thải nhựa tại ký túc xá ĐHĐN.",
      proposedSolution: [
        "Ý đã ghim từ Phiên ghép đội:",
        "1. Thu gom chai theo tầng",
        "2. Đổi điểm thưởng căng tin",
      ].join("\n"),
    });
    for (const key of Object.keys(fields)) {
      expect(SUBMISSION_FIELD_KEY_PATTERN.test(key)).toBe(true);
    }
  });

  it("chỉ có đề bài thì chỉ tạo problemStatement", () => {
    expect(
      buildDropTakeawayInitialFields({
        prompt: "Cảnh báo ngập cục bộ",
        pinnedPoints: [],
      }),
    ).toEqual({ problemStatement: "Cảnh báo ngập cục bộ" });
  });

  it("loại ký tự NUL, cắt theo trần 20.000 đơn vị UTF-16 không tách cặp surrogate và trả rỗng khi thiếu dữ liệu", () => {
    const huge = "a".repeat(SUBMISSION_MAX_FIELD_VALUE_LENGTH + 50);
    const capped = buildDropTakeawayInitialFields({
      prompt: `Đề\u0000 bài ${huge}`,
      pinnedPoints: [`Ý\u0000 ghim ${huge}`],
    });
    expect(capped.problemStatement).not.toContain("\u0000");
    expect(capped.problemStatement?.length).toBe(SUBMISSION_MAX_FIELD_VALUE_LENGTH);
    expect(capped.proposedSolution).not.toContain("\u0000");
    expect(capped.proposedSolution?.length).toBe(SUBMISSION_MAX_FIELD_VALUE_LENGTH);

    // Emoji (2 đơn vị UTF-16) nằm ngang ranh giới 20.000: phải lùi 1 đơn vị xuống 19.999 để không để lại lone high surrogate.
    const promptCrossing = `${"a".repeat(SUBMISSION_MAX_FIELD_VALUE_LENGTH - 1)}🚀sau`;
    const crossed = buildDropTakeawayInitialFields({ prompt: promptCrossing, pinnedPoints: [] });
    expect(crossed.problemStatement?.length).toBe(SUBMISSION_MAX_FIELD_VALUE_LENGTH - 1);
    expect(hasLoneSurrogate(crossed.problemStatement ?? "")).toBe(false);
    expect(crossed.problemStatement).toBe("a".repeat(SUBMISSION_MAX_FIELD_VALUE_LENGTH - 1));

    // Emoji kết thúc đúng tại ranh giới 20.000: giữ nguyên đủ cặp surrogate.
    const promptExact = `${"a".repeat(SUBMISSION_MAX_FIELD_VALUE_LENGTH - 2)}🚀sau`;
    const exact = buildDropTakeawayInitialFields({ prompt: promptExact, pinnedPoints: [] });
    expect(exact.problemStatement?.length).toBe(SUBMISSION_MAX_FIELD_VALUE_LENGTH);
    expect(hasLoneSurrogate(exact.problemStatement ?? "")).toBe(false);
    expect(exact.problemStatement?.endsWith("🚀")).toBe(true);

    // Emoji nằm ngang ranh giới 20.000 ở proposedSolution (sau tiền tố "Ý đã ghim từ Phiên ghép đội:\n1. ").
    const prefixLength = "Ý đã ghim từ Phiên ghép đội:\n1. ".length;
    const pinnedCrossing = `${"b".repeat(SUBMISSION_MAX_FIELD_VALUE_LENGTH - prefixLength - 1)}🚀du`;
    const crossedPinned = buildDropTakeawayInitialFields({
      prompt: "Đề bài",
      pinnedPoints: [pinnedCrossing],
    });
    expect(crossedPinned.proposedSolution?.length).toBe(SUBMISSION_MAX_FIELD_VALUE_LENGTH - 1);
    expect(hasLoneSurrogate(crossedPinned.proposedSolution ?? "")).toBe(false);

    expect(buildDropTakeawayInitialFields({ prompt: "   ", pinnedPoints: [] })).toEqual({});
  });
});
