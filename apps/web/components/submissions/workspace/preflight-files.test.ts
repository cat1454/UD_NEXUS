import { describe, expect, it } from "vitest";

import type { SubmissionFileItem } from "@/lib/submissions/api-client";

import { createPreflightFiles } from "./preflight-files";

function file(id: string): SubmissionFileItem {
  return {
    id,
    originalName: `${id}.pdf`,
    mimeType: "application/pdf",
    sizeBytes: 1024,
    scanStatus: "CLEAN",
  } as SubmissionFileItem;
}

describe("createPreflightFiles", () => {
  it("chưa kiểm tra lần nào thì không có kết quả nào để coi là cũ", () => {
    const files = createPreflightFiles();

    expect(files.hasChecked()).toBe(false);
    expect(files.isOutdated([file("a")])).toBe(false);
  });

  it("tệp giữ nguyên thì kết quả kiểm tra còn đúng, đổi tệp thì đã cũ", () => {
    const files = createPreflightFiles();

    const changed = files.completeCheck(files.beginCheck([file("a")]), [file("a")]);

    expect(changed).toBe(false);
    expect(files.isOutdated([file("a")])).toBe(false);
    expect(files.isOutdated([file("a"), file("b")])).toBe(true);
  });

  it("tải lên rồi xóa trong lúc chờ kết quả vẫn bị coi là đã đổi", () => {
    const files = createPreflightFiles();
    const start = files.beginCheck([file("a")]);
    files.markMutated();
    files.markMutated();

    expect(files.completeCheck(start, [file("a")])).toBe(true);
    expect(files.mutationCount()).toBe(2);
  });
});
