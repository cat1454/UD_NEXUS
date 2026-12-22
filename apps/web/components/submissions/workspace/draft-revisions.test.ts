import { describe, expect, it } from "vitest";

import { createDraftRevisions } from "./draft-revisions";

describe("createDraftRevisions", () => {
  it("bản nháp vừa mở không có gì cần lưu", () => {
    const revisions = createDraftRevisions();

    expect(revisions.hasUnsaved()).toBe(false);
    expect(revisions.hasUnpreserved()).toBe(false);
  });

  it("gõ thêm trong lúc đang lưu thì vẫn còn nội dung chưa lưu", () => {
    const revisions = createDraftRevisions();
    revisions.markEdited();
    const sent = revisions.latest();
    revisions.markEdited();

    revisions.markSaved(sent);

    expect(revisions.isEditedSince(sent)).toBe(true);
    expect(revisions.hasUnsaved()).toBe(true);
    expect(revisions.hasUnpreserved()).toBe(true);
  });

  it("bản khôi phục trên máy chủ giữ nội dung nhưng bản nháp vẫn chưa được lưu", () => {
    const revisions = createDraftRevisions();
    revisions.markEdited();

    revisions.markPreserved(revisions.latest());

    expect(revisions.hasUnpreserved()).toBe(false);
    expect(revisions.hasUnsaved()).toBe(true);
  });

  it("phản hồi đến trễ không kéo lùi mốc đã lưu", () => {
    const revisions = createDraftRevisions();
    revisions.markEdited();
    revisions.markEdited();
    revisions.markSaved(2);

    revisions.markSaved(1);

    expect(revisions.hasUnsaved()).toBe(false);
  });

  it("mở lại hồ sơ thì đếm lại từ đầu", () => {
    const revisions = createDraftRevisions();
    revisions.markEdited();

    revisions.reset();

    expect(revisions.latest()).toBe(0);
    expect(revisions.hasUnsaved()).toBe(false);
  });
});
