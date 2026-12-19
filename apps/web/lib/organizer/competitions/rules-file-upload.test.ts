import { describe, expect, it } from "vitest";

import { MAX_RULES_PDF_BYTES, readRulesPdfMultipart } from "./rules-file-upload";

function multipart(file: File, extras: Record<string, string> = {}) {
  const form = new FormData();
  form.set("file", file);
  for (const [name, value] of Object.entries(extras)) form.set(name, value);
  return new Request("http://localhost/api/v1/organizer/competitions/id/rules-file", {
    method: "PUT",
    body: form,
  });
}

describe("rules-file multipart validation", () => {
  it("accepts a PDF with correct MIME, extension, and magic bytes", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.7\nsmall file");
    await expect(
      readRulesPdfMultipart(multipart(new File([bytes], "rules.pdf", { type: "application/pdf" }))),
    ).resolves.toEqual(bytes);
  });

  it("rejects non-multipart, extra fields, empty files, and a fake PDF signature", async () => {
    await expect(
      readRulesPdfMultipart(
        new Request("http://localhost/upload", {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ file: "fake" }),
        }),
      ),
    ).rejects.toMatchObject({ errorCode: "INVALID_FILE_TYPE" });

    await expect(
      readRulesPdfMultipart(
        multipart(new File(["%PDF-1.7"], "rules.pdf", { type: "application/pdf" }), {
          extra: "no",
        }),
      ),
    ).rejects.toMatchObject({ errorCode: "INVALID_FILE_TYPE" });
    await expect(
      readRulesPdfMultipart(multipart(new File([], "rules.pdf", { type: "application/pdf" }))),
    ).rejects.toMatchObject({ errorCode: "INVALID_FILE_TYPE" });
    await expect(
      readRulesPdfMultipart(
        multipart(new File(["not a pdf"], "rules.pdf", { type: "application/pdf" })),
      ),
    ).rejects.toMatchObject({ errorCode: "INVALID_FILE_TYPE" });
  });

  it("rejects a PDF larger than the 20 MiB limit", async () => {
    const tooLarge = new File([new Uint8Array(MAX_RULES_PDF_BYTES + 1)], "rules.pdf", {
      type: "application/pdf",
    });
    await expect(readRulesPdfMultipart(multipart(tooLarge))).rejects.toMatchObject({
      errorCode: "FILE_TOO_LARGE",
    });
  });
});
