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
  SUBMISSION_STATUSES,
  buildDraftVersionContent,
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
        isEliminated: false,
        now: NOW,
      }),
    ).toEqual({ allowed: true });

    expect(
      checkRoundAllowsSubmissionInit({
        teamStatus: "WITHDRAWN",
        competitionStatus: "PUBLISHED",
        roundStatus: "OPEN",
        submissionDeadline: AFTER,
        isEliminated: false,
        now: NOW,
      }),
    ).toMatchObject({ allowed: false, errorCode: "CONFLICT" });

    expect(
      checkRoundAllowsSubmissionInit({
        teamStatus: "ELIGIBLE",
        competitionStatus: "PUBLISHED",
        roundStatus: "OPEN",
        submissionDeadline: AFTER,
        isEliminated: true,
        now: NOW,
      }),
    ).toMatchObject({ allowed: false, errorCode: "CONFLICT" });

    expect(
      checkRoundAllowsSubmissionInit({
        teamStatus: "ELIGIBLE",
        competitionStatus: "PUBLISHED",
        roundStatus: "UPCOMING",
        submissionDeadline: AFTER,
        isEliminated: false,
        now: NOW,
      }),
    ).toMatchObject({ allowed: false, errorCode: "ROUND_NOT_OPEN" });

    expect(
      checkRoundAllowsSubmissionInit({
        teamStatus: "ELIGIBLE",
        competitionStatus: "PUBLISHED",
        roundStatus: "OPEN",
        submissionDeadline: BEFORE,
        isEliminated: false,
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
        isEliminated: true,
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
