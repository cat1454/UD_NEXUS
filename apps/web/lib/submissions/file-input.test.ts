import { afterEach, describe, expect, it, vi } from "vitest";

import { readFileForm, readSubmissionFile } from "./file-input";

const pptxMime = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const pptx = Buffer.from(
  "UEsDBBQAAAAIAAAAIQBm6Z2qmwAAAOEAAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbF2PsQ7CMAxE" +
    "f6XKiogRAwNqu7ADAz9gpS5ExI6VmKr8PSoswHg63Xu69vJUqs3MSWrnbma6B6jhRozVZyWZOY25MFr1uVxBMdzxSrDdbHYQ" +
    "shiJrW1huL49TVRKHKg5Y7EjMnUOVA20UCUxtJjFz5xcc/gsF3nnUDXF8G5hkuFPu87jGAMNOTyYxPw3jNNP9IxRVosA+hbez" +
    "/oXUEsDBBQAAAAIAAAAIQDFqL4nSwAAAFYAAAAUAAAAcHB0L3ByZXNlbnRhdGlvbi54bWxNyzsOgCAMANCrGA5giYMDUe/Sm" +
    "Cok9BPageO7+vZ3WLFBThIYTWWZ3MWLnalGWAHwuxKjr2okk/ujgzF81fHC/3GHLecdGJskuD5QSwECFAAUAAAACAAAACE" +
    "AZumdqpsAAADhAAAAEwAAAAAAAAAAAAAAgAEAAAAAW0NvbnRlbnRfVHlwZXNdLnhtbFBLAQIUABQAAAAIAAAAIQDFqL4nSwAA" +
    "AFYAAAAUAAAAAAAAAAAAAACAAcwAAABwcHQvcHJlc2VudGF0aW9uLnhtbFBLBQYAAAAAAgACAIMAAABJAQAAAAA=",
  "base64",
);
const docx = Buffer.from(
  "UEsDBBQAAAAIAAAAIQBfW9FMDQAAAAsAAAARAAAAd29yZC9kb2N1bWVudC54bWyzSclPLs1NzSvRtwMAUEsBAhQAFAAAAAgA" +
    "AAAhAF9b0UwNAAAACwAAABEAAAAAAAAAAAAAAIABAAAAAHdvcmQvZG9jdW1lbnQueG1sUEsFBgAAAAABAAEAPwAAADwAAAAAAA==",
  "base64",
);

afterEach(() => vi.unstubAllEnvs());

describe("API-37: multipart và kiểm tra tệp", () => {
  it("nhận tệp PPTX có phần tài liệu trình chiếu và đúng metadata ZIP", async () => {
    const file = new File([pptx], "Bài thi.PPTX", { type: pptxMime });
    await expect(readSubmissionFile(file)).resolves.toMatchObject({ mimeType: pptxMime });
  });

  it("từ chối DOCX đổi đuôi PPTX và dữ liệu chỉ có chữ ký ZIP", async () => {
    for (const bytes of [docx, Buffer.from("504b0304", "hex")]) {
      await expect(
        readSubmissionFile(new File([bytes], "fake.pptx", { type: pptxMime })),
      ).rejects.toMatchObject({ errorCode: "INVALID_FILE_TYPE" });
    }
  });

  it("giới hạn kích thước thực khi không có Content-Length", async () => {
    vi.stubEnv("SUBMISSION_FILE_MAX_BYTES", "100");
    const form = new FormData();
    form.set("file", new File([new Uint8Array(70 * 1024)], "large.pdf"));
    const encoded = new Response(form);
    const bytes = new Uint8Array(await encoded.arrayBuffer());
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    const streaming = { method: "POST", headers: encoded.headers, body, duplex: "half" } as const;
    const request = new Request("http://localhost/files", streaming);
    expect(request.headers.has("content-length")).toBe(false);
    await expect(readFileForm(request)).rejects.toMatchObject({ errorCode: "FILE_TOO_LARGE" });
  });

  it("kiểm tra byte tệp ngoài phần đầu multipart và chấp nhận đúng biên", async () => {
    vi.stubEnv("SUBMISSION_FILE_MAX_BYTES", "9");
    await expect(readSubmissionFile(new File(["%PDF-1.7\n"], "valid.pdf"))).resolves.toMatchObject({
      sizeBytes: 9n,
    });
    await expect(readSubmissionFile(new File(["%PDF-1.7\n0"], "large.pdf"))).rejects.toMatchObject({
      errorCode: "FILE_TOO_LARGE",
    });
    await expect(readSubmissionFile(new File([], "empty.pdf"))).rejects.toMatchObject({
      errorCode: "INVALID_FILE_TYPE",
    });
  });
});
