import { describe, expect, it } from "vitest";

import {
  SUBMISSION_FILE_MAX_BYTES,
  SUBMISSION_MAX_FILES_PER_SUBMISSION,
  SUBMISSION_TEXT_FIELDS,
  areDraftContentsEqual,
  buildDraftContentFromServer,
  buildFilesSignature,
  describeFileScanStatus,
  findNonCleanFiles,
  formatFileTypeLabel,
  getFileActionState,
  hasPendingFiles,
  listExtraFieldKeys,
  listExtraLinkKeys,
  pruneExpiredLocks,
  resolvePreflightJumpTarget,
  resolveWorkspaceEditability,
  serializeDraftForApi,
  sortPreflightChecks,
  submissionFieldEntries,
  submissionFieldLabel,
  validateLinkValues,
  validateSubmissionFileForUpload,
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

  it("kiểm tra điều kiện tải tệp phía client đúng giới hạn và định dạng backend (T-089)", () => {
    expect(
      validateSubmissionFileForUpload(
        { name: "bao-cao.pdf", size: 1024, type: "application/pdf" },
        0,
      ),
    ).toEqual({ valid: true });
    expect(
      validateSubmissionFileForUpload({ name: "BAO-CAO.PDF", size: 500, type: "" }, 4),
    ).toEqual({ valid: true });
    for (const name of ["slide.pptx", "anh.jpg", "anh.png"]) {
      expect(validateSubmissionFileForUpload({ name, size: 500, type: "" }, 0)).toMatchObject({
        valid: false,
        reason: "TYPE",
        hint: expect.stringContaining("Google Drive") as string,
      });
    }

    const limitErr = validateSubmissionFileForUpload(
      { name: "bao-cao.pdf", size: 100, type: "application/pdf" },
      SUBMISSION_MAX_FILES_PER_SUBMISSION,
    );
    expect(limitErr.valid).toBe(false);
    if (!limitErr.valid) expect(limitErr.reason).toBe("LIMIT");

    const sizeErr = validateSubmissionFileForUpload(
      { name: "nang.pdf", size: SUBMISSION_FILE_MAX_BYTES + 1, type: "application/pdf" },
      0,
    );
    expect(sizeErr.valid).toBe(false);
    if (!sizeErr.valid) expect(sizeErr.reason).toBe("SIZE");

    const emptyErr = validateSubmissionFileForUpload(
      { name: "rong.pdf", size: 0, type: "application/pdf" },
      0,
    );
    expect(emptyErr.valid).toBe(false);
    if (!emptyErr.valid) expect(emptyErr.reason).toBe("EMPTY");

    const typeErr = validateSubmissionFileForUpload(
      { name: "script.exe", size: 100, type: "application/octet-stream" },
      0,
    );
    expect(typeErr.valid).toBe(false);
    if (!typeErr.valid) expect(typeErr.reason).toBe("TYPE");

    const mimeMismatch = validateSubmissionFileForUpload(
      { name: "gia.pdf", size: 100, type: "text/plain" },
      0,
    );
    expect(mimeMismatch.valid).toBe(false);
    if (!mimeMismatch.valid) expect(mimeMismatch.reason).toBe("TYPE");

    const longNameErr = validateSubmissionFileForUpload(
      { name: `${"a".repeat(252)}.pdf`, size: 100, type: "application/pdf" },
      0,
    );
    expect(longNameErr.valid).toBe(false);
    if (!longNameErr.valid) expect(longNameErr.reason).toBe("NAME");
  });

  it("phân loại trạng thái quét an toàn, loại tệp và quyền thao tác chính xác (T-089)", () => {
    expect(formatFileTypeLabel("application/pdf", "bao-cao.pdf")).toBe("PDF");
    expect(
      formatFileTypeLabel(
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "deck.pptx",
      ),
    ).toBe("PPTX");
    expect(formatFileTypeLabel("image/png", "arch.png")).toBe("PNG");
    expect(formatFileTypeLabel("image/jpeg", "demo.jpg")).toBe("JPEG");

    expect(describeFileScanStatus("PENDING").tone).toBe("warning");
    expect(describeFileScanStatus("CLEAN").tone).toBe("success");
    expect(describeFileScanStatus("INFECTED").tone).toBe("danger");
    expect(describeFileScanStatus("UNEXPECTED").tone).toBe("danger");

    expect(getFileActionState({ scanStatus: "CLEAN" }, true)).toEqual({
      canDownload: true,
      downloadReason: null,
      canDelete: true,
      deleteReason: null,
    });
    expect(getFileActionState({ scanStatus: "PENDING" }, true).canDownload).toBe(false);
    expect(getFileActionState({ scanStatus: "INFECTED" }, true).canDownload).toBe(false);
    expect(getFileActionState({ scanStatus: "CLEAN" }, false).canDelete).toBe(false);

    const files = [
      {
        id: "f-2",
        originalName: "pending.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
        scanStatus: "PENDING" as const,
        uploadedById: "u-1",
        createdAt: "2026-12-20T00:00:00.000Z",
      },
      {
        id: "f-1",
        originalName: "safe.png",
        mimeType: "image/png",
        sizeBytes: 2048,
        scanStatus: "CLEAN" as const,
        uploadedById: "u-1",
        createdAt: "2026-12-20T00:00:00.000Z",
      },
    ];
    expect(hasPendingFiles(files)).toBe(true);
    expect(findNonCleanFiles(files).map((f) => f.id)).toEqual(["f-2"]);
    expect(buildFilesSignature(files)).toBe("f-1:CLEAN|f-2:PENDING");
  });
});

describe("nhãn nội dung bài nộp", () => {
  it("dùng nhãn của biểu mẫu, đúng thứ tự và không lộ mã trường", () => {
    const [first, second] = SUBMISSION_TEXT_FIELDS;
    const entries = submissionFieldEntries({ ghi_chu: "c", [second!.key]: "b", [first!.key]: "a" });
    expect(entries.map(([, value]) => value)).toEqual(["a", "b", "c"]);
    expect(submissionFieldLabel(first!.key)).toBe(first!.label);
    expect(submissionFieldLabel("ghi_chu")).toBe("ghi chu");
  });
});
