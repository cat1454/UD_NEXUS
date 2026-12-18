import { describe, expect, it } from "vitest";

import {
  areDraftContentsEqual,
  buildDraftContentFromServer,
  listExtraFieldKeys,
  listExtraLinkKeys,
  pruneExpiredLocks,
  resolvePreflightJumpTarget,
  resolveWorkspaceEditability,
  serializeDraftForApi,
  sortPreflightChecks,
  validateLinkValues,
} from "./workspace-model";

describe("workspace-model", () => {
  it("bảo toàn đầy đủ trường mặc định và trường/liên kết bổ sung từ máy chủ", () => {
    const draft = buildDraftContentFromServer(
      {
        solutionTitle: "Cảm biến cảnh báo ngập",
        customLegacyKey: "Nội dung cũ từ vòng trước",
      },
      [
        {
          id: "01950000-0000-7000-8000-000000000001",
          fieldKey: "slideUrl",
          url: "https://drive.google.com/file/d/abc/view",
          host: "drive.google.com",
          checkStatus: "PUBLIC_OK",
          failureReason: null,
          checkedAt: "2026-12-16T08:00:00.000Z",
        },
        {
          id: "01950000-0000-7000-8000-000000000002",
          fieldKey: "appendixUrl",
          url: "https://github.com/ud-nexus/demo",
          host: "github.com",
          checkStatus: "PENDING",
          failureReason: null,
          checkedAt: null,
        },
      ],
    );

    expect(draft.fields.solutionTitle).toBe("Cảm biến cảnh báo ngập");
    expect(draft.fields.problemStatement).toBe("");
    expect(draft.fields.customLegacyKey).toBe("Nội dung cũ từ vòng trước");
    expect(draft.linkValues.slideUrl).toBe("https://drive.google.com/file/d/abc/view");
    expect(draft.linkValues.appendixUrl).toBe("https://github.com/ud-nexus/demo");
    expect(listExtraFieldKeys(draft.fields)).toEqual(["customLegacyKey"]);
    expect(listExtraLinkKeys(draft.linkValues)).toEqual(["appendixUrl"]);
  });

  it("kiểm tra hợp lệ đường dẫn HTTPS và chuẩn hóa tiền tố khi đóng gói gửi API-29", () => {
    const errors = validateLinkValues({
      slideUrl: "http://example.com/slide",
      repoUrl: "HTTPS://github.com/ud-nexus/repo",
      demoUrl: "   ",
      brokenUrl: "khong-phai-url",
    });

    expect(errors.slideUrl).toContain("https://");
    expect(errors.brokenUrl).toContain("https://");
    expect(errors.repoUrl).toBeUndefined();
    expect(errors.demoUrl).toBeUndefined();

    const serialized = serializeDraftForApi({
      fields: { solutionTitle: "Đề tài A", summary: "" },
      linkValues: {
        slideUrl: "  ",
        repoUrl: "HTTPS://github.com/ud-nexus/repo ",
      },
    });
    expect(serialized.linkErrors).toEqual({});
    expect(serialized.links).toEqual([
      { fieldKey: "repoUrl", url: "https://github.com/ud-nexus/repo" },
    ]);
  });

  it("so sánh chính xác thay đổi giữa bản cục bộ và bản máy chủ", () => {
    const base = {
      fields: { solutionTitle: "A", summary: "B" },
      linkValues: { slideUrl: "https://drive.google.com/a" },
    };
    expect(
      areDraftContentsEqual(base, {
        fields: { solutionTitle: "A", summary: "B" },
        linkValues: { slideUrl: "  https://drive.google.com/a  " },
      }),
    ).toBe(true);
    expect(
      areDraftContentsEqual(base, {
        fields: { solutionTitle: "A đã sửa", summary: "B" },
        linkValues: { slideUrl: "https://drive.google.com/a" },
      }),
    ).toBe(false);
  });

  it("xếp mục kiểm tra tiền nộp chưa đạt mức chặn lên đầu, rồi cảnh báo, rồi đạt", () => {
    const sorted = sortPreflightChecks([
      { key: "TEAM_SIZE", ok: true, severity: "BLOCKING", message: "Đủ thành viên" },
      {
        key: "MEMBER_VERIFIED",
        ok: false,
        severity: "WARNING",
        message: "1 thành viên chưa xác minh",
      },
      {
        key: "LINK_PUBLIC",
        ok: false,
        severity: "BLOCKING",
        message: "Đường dẫn slide đang riêng tư",
      },
      { key: "INTER_SCHOOL", ok: false, severity: "BLOCKING", message: "Chưa đủ liên trường" },
    ]);

    expect(sorted.map((item) => item.key)).toEqual([
      "LINK_PUBLIC",
      "INTER_SCHOOL",
      "MEMBER_VERIFIED",
      "TEAM_SIZE",
    ]);
  });

  it("xác định đúng trạng thái chỉ đọc theo QT7/D14 (DRAFT và SUBMITTED trước hạn vẫn chỉnh sửa được)", () => {
    expect(
      resolveWorkspaceEditability({
        submissionStatus: "DRAFT",
        teamStatus: "ELIGIBLE",
        roundStatus: "OPEN",
        serverReportedDeadlinePassed: false,
      }).editable,
    ).toBe(true);

    expect(
      resolveWorkspaceEditability({
        submissionStatus: "SUBMITTED",
        teamStatus: "ELIGIBLE",
        roundStatus: "OPEN",
        serverReportedDeadlinePassed: false,
      }).editable,
    ).toBe(true);

    expect(
      resolveWorkspaceEditability({
        submissionStatus: "LINK_FIX_REQUIRED",
        teamStatus: "ELIGIBLE",
        roundStatus: "OPEN",
        serverReportedDeadlinePassed: false,
      }).editable,
    ).toBe(false);

    expect(
      resolveWorkspaceEditability({
        submissionStatus: "UNDER_REVIEW",
        teamStatus: "ELIGIBLE",
        roundStatus: "OPEN",
        serverReportedDeadlinePassed: false,
      }).editable,
    ).toBe(false);

    expect(
      resolveWorkspaceEditability({
        submissionStatus: "DRAFT",
        teamStatus: "WITHDRAWN",
        roundStatus: "OPEN",
        serverReportedDeadlinePassed: false,
      }).editable,
    ).toBe(false);

    expect(
      resolveWorkspaceEditability({
        submissionStatus: "DRAFT",
        teamStatus: "ELIGIBLE",
        roundStatus: "OPEN",
        serverReportedDeadlinePassed: true,
      }).editable,
    ).toBe(false);
  });

  it("loại bỏ khóa trường đã hết hạn theo mốc thời gian tham chiếu", () => {
    const nowMs = Date.parse("2026-12-16T10:01:00.000Z");
    const active = pruneExpiredLocks(
      [
        {
          fieldKey: "summary",
          lockedByUserId: "u-1",
          lockedBy: "Nguyễn A",
          expiresAt: "2026-12-16T10:00:30.000Z",
        },
        {
          fieldKey: "problemStatement",
          lockedByUserId: "u-2",
          lockedBy: "Trần B",
          expiresAt: "2026-12-16T10:01:45.000Z",
        },
      ],
      nowMs,
    );
    expect(active.map((item) => item.fieldKey)).toEqual(["problemStatement"]);
  });

  it("ánh xạ đường dẫn khắc phục cho các mục kiểm tra tiền nộp", () => {
    expect(resolvePreflightJumpTarget("INTER_SCHOOL", "team-1")?.href).toBe("/teams/team-1");
    expect(resolvePreflightJumpTarget("LINK_PUBLIC", "team-1")?.sectionId).toBe(
      "section-submission-links",
    );
    expect(resolvePreflightJumpTarget("FILE_FORMAT", "team-1")?.sectionId).toBe(
      "section-submission-files",
    );
  });
});
