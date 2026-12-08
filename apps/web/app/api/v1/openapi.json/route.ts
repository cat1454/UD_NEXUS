import { apiEndpoints, getOpenApiDocument } from "@/lib/api/endpoints";
import { buildOpenApiDocument, type OpenApiDocument } from "@/lib/api/openapi";
import { apiRoute } from "@/lib/api/route";

// Sinh một lần khi nạp module: tài liệu chỉ đổi khi triển khai bản mới.
let document: OpenApiDocument | undefined;

export const GET = apiRoute(getOpenApiDocument, () => {
  document ??= buildOpenApiDocument(apiEndpoints);
  return Response.json(document);
});
