import { getS3ObjectBytes, readS3StorageConfig } from "@ud-nexus/object-storage";
import { describe, expect, it, vi } from "vitest";

const env = {
  S3_ACCESS_KEY_ID: "test-access-key",
  S3_SECRET_ACCESS_KEY: "test-secret-key",
  S3_BUCKET: "submissions-test",
};

describe("N09: chuyển kho bằng S3_ENDPOINT", () => {
  it.each([
    ["http://minio:9000", "us-east-1"],
    ["https://s3.amazonaws.com", "us-east-1"],
    ["https://s3.eu-west-1.amazonaws.com", "eu-west-1"],
    ["https://s3.dualstack.ap-southeast-1.amazonaws.com", "ap-southeast-1"],
    ["https://account.r2.cloudflarestorage.com", "auto"],
  ])("ký yêu cầu đến %s với region %s", async (endpoint, region) => {
    const config = readS3StorageConfig({ ...env, S3_ENDPOINT: endpoint });
    const clock = new Date("2026-12-17T00:00:00Z");
    const fetchObject = vi.fn<typeof fetch>().mockResolvedValue(new Response("PDF"));

    await getS3ObjectBytes("rules/demo.pdf", config, clock, fetchObject);

    expect(fetchObject).toHaveBeenCalledOnce();
    const [url, init] = fetchObject.mock.calls[0]!;
    expect(url).toBe(`${endpoint}/${env.S3_BUCKET}/rules/demo.pdf`);
    expect(new Headers(init?.headers).get("Authorization")).toContain(
      `/20261217/${region}/s3/aws4_request`,
    );
  });

  it("ưu tiên region được cấu hình cho endpoint tùy chỉnh", () => {
    expect(
      readS3StorageConfig({
        ...env,
        S3_ENDPOINT: "https://s3.eu-west-1.amazonaws.com",
        S3_REGION: "eu-west-2",
      }).region,
    ).toBe("eu-west-2");
  });
});
