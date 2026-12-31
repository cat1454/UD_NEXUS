import { describe, expect, it } from "vitest";

import {
  describePendingFileChange,
  isDeadlinePassed,
  resolveSubmitDisabledReason,
  type SubmitGateInput,
} from "./submit-gate";

const READY: SubmitGateInput = {
  isLeader: true,
  teamStatus: "ELIGIBLE",
  submissionStatus: "DRAFT",
  closedReason: null,
  pendingFileReason: null,
  restoring: false,
  savingDraft: false,
  hasValidationErrors: false,
  hasUnsavedChanges: false,
  filesChangedAfterPreflight: false,
  currentVersion: 4,
  preflight: { passed: true, checkedVersion: 4 },
  blockingCount: 0,
};

describe("resolveSubmitDisabledReason", () => {
  it("nộp được khi đã kiểm tra đạt và không có việc nào đang chờ", () => {
    expect(resolveSubmitDisabledReason(READY)).toBeUndefined();
    expect(resolveSubmitDisabledReason({ ...READY, preflight: null })).toBeUndefined();
  });

  it("khóa nộp trong lúc tệp đang tải lên hoặc đang xóa, kể cả khi lần kiểm tra trước đã đạt", () => {
    const uploading = describePendingFileChange({ uploading: true, deleting: false });
    const deleting = describePendingFileChange({ uploading: false, deleting: true });
    expect(resolveSubmitDisabledReason({ ...READY, pendingFileReason: uploading })).toMatch(
      /Đang tải tệp lên/,
    );
    expect(resolveSubmitDisabledReason({ ...READY, pendingFileReason: deleting })).toMatch(
      /Đang xóa tệp/,
    );
    expect(describePendingFileChange({ uploading: false, deleting: false })).toBeNull();
  });

  it("khóa nộp khi hồ sơ chỉ đọc vì vòng đóng hoặc quá hạn", () => {
    const closedReason = "Vòng thi hiện không ở trạng thái mở nhận hồ sơ.";
    expect(resolveSubmitDisabledReason({ ...READY, closedReason })).toBe(closedReason);
  });

  it("yêu cầu kiểm tra lại khi tệp hoặc nội dung đã đổi", () => {
    expect(resolveSubmitDisabledReason({ ...READY, filesChangedAfterPreflight: true })).toMatch(
      /Tệp đính kèm đã thay đổi/,
    );
    expect(resolveSubmitDisabledReason({ ...READY, currentVersion: 5 })).toMatch(
      /Nội dung đã thay đổi sau lần kiểm tra bản #4/,
    );
  });
});

describe("isDeadlinePassed", () => {
  const deadline = "2026-12-31T10:00:00.000Z";

  it("so theo giờ máy chủ, đúng mốc là đã hết hạn", () => {
    expect(isDeadlinePassed(deadline, "2026-12-31T09:59:59.999Z")).toBe(false);
    expect(isDeadlinePassed(deadline, deadline)).toBe(true);
  });

  it("mốc không đọc được thì để máy chủ quyết định", () => {
    expect(isDeadlinePassed("", deadline)).toBe(false);
  });
});
