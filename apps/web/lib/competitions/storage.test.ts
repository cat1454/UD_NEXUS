import { describe, expect, it, vi } from "vitest";

import { deleteS3Object, putS3PdfObject, type S3StorageConfig } from "./storage";

describe("competition rules S3 writes", () => {
  const config: S3StorageConfig = {
    endpoint: "http://localhost:9000",
    region: "us-east-1",
    accessKeyId: "udnexus",
    secretAccessKey: "secret",
    bucket: "ud-nexus-local",
    forcePathStyle: true,
  };

  it("signs a PDF PUT and treats DELETE 404 as idempotent success", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    const bytes = new TextEncoder().encode("%PDF-1.7\nfixture");

    await putS3PdfObject(
      "competitions/comp/rules.pdf",
      bytes,
      config,
      new Date("2026-12-10T01:00:00Z"),
      fetchMock,
    );
    const [putUrl, putInit] = fetchMock.mock.calls[0] as [
      string,
      { method: string; headers: Record<string, string>; body: Uint8Array },
    ];
    expect(putUrl).toBe("http://localhost:9000/ud-nexus-local/competitions/comp/rules.pdf");
    expect(putInit.method).toBe("PUT");
    expect(putInit.headers["content-type"]).toBe("application/pdf");
    expect(putInit.headers.Authorization).toContain("AWS4-HMAC-SHA256 Credential=udnexus/");
    expect(new Uint8Array(putInit.body)).toEqual(bytes);

    await expect(
      deleteS3Object(
        "competitions/comp/rules.pdf",
        config,
        new Date("2026-12-10T01:00:00Z"),
        fetchMock,
      ),
    ).resolves.toBeUndefined();
    const [, deleteInit] = fetchMock.mock.calls[1] as [
      string,
      { method: string; headers: Record<string, string> },
    ];
    expect(deleteInit.method).toBe("DELETE");
    expect(deleteInit.headers.Authorization).toContain("AWS4-HMAC-SHA256 Credential=udnexus/");
  });
});
