import { describe, expect, it } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";

describe("API-70/API-150 endpoint registration", () => {
  it("publishes POST/DELETE API-70 and GET API-150 without blocked_user_id", () => {
    const document = buildOpenApiDocument(apiEndpoints);
    const path = document.paths?.["/api/v1/alias-blocks"];
    expect(path?.post?.operationId).toBe("API-70-post");
    expect(path?.get?.operationId).toBe("API-150");
    expect(document.paths?.["/api/v1/alias-blocks/{blockId}"]?.delete?.operationId).toBe(
      "API-70-delete",
    );
    expect(JSON.stringify(path?.get?.responses?.["200"])).not.toContain("blocked_user_id");
  });
});
