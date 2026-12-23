import { z } from "zod";

import { adminApiEndpoints } from "@/lib/admin/api-endpoints";
import { aliasBlocksApiEndpoints } from "@/lib/alias-blocks/api-endpoints";
import { authApiEndpoints } from "@/lib/auth/api-endpoints";
import { competitionsApiEndpoints } from "@/lib/competitions/api-endpoints";
import { consentsApiEndpoints } from "@/lib/consents/api-endpoints";
import { dataRequestsApiEndpoints } from "@/lib/data-requests/api-endpoints";
import { dropApiEndpoints } from "@/lib/drop/api-endpoints";
import { exportsApiEndpoints } from "@/lib/exports/api-endpoints";
import { feedApiEndpoints } from "@/lib/feed/api-endpoints";
import { healthApiEndpoints } from "@/lib/health/api-endpoints";
import { invitationsApiEndpoints } from "@/lib/invitations/api-endpoints";
import { judgingApiEndpoints } from "@/lib/judging/api-endpoints";
import { meApiEndpoints } from "@/lib/me/api-endpoints";
import { mentoringApiEndpoints } from "@/lib/mentoring/api-endpoints";
import { moderationApiEndpoints } from "@/lib/moderation/api-endpoints";
import { notificationsApiEndpoints } from "@/lib/notifications/api-endpoints";
import { organizerApiEndpoints } from "@/lib/organizer/api-endpoints";
import { publicLandingApiEndpoints } from "@/lib/public-landing/api-endpoints";
import { reportsApiEndpoints } from "@/lib/reports/api-endpoints";
import { researchApiEndpoints } from "@/lib/research/api-endpoints";
import { resultsApiEndpoints } from "@/lib/results/api-endpoints";
import { roundsApiEndpoints } from "@/lib/rounds/api-endpoints";
import { sanctionsApiEndpoints } from "@/lib/sanctions/api-endpoints";
import { savedConnectionsApiEndpoints } from "@/lib/saved-connections/api-endpoints";
import { statisticsApiEndpoints } from "@/lib/statistics/api-endpoints";
import { submissionsApiEndpoints } from "@/lib/submissions/api-endpoints";
import { teamsApiEndpoints } from "@/lib/teams/api-endpoints";

import { defineEndpoint, type Endpoint } from "./endpoint";

// Danh mục endpoint đưa vào tài liệu OpenAPI, chỉ gộp danh sách của từng tính năng. Endpoint mới khai báo
// bằng `defineEndpoint` rồi thêm vào `lib/<tính năng>/api-endpoints.ts`; chỉ tính năng mới mới sửa tệp này.
// endpoints.test.ts báo lỗi khi có endpoint khai báo mà chưa vào danh mục.

export const getOpenApiDocument = defineEndpoint({
  method: "get",
  path: "/api/v1/openapi.json",
  operationId: "API-132",
  summary: "Tài liệu OpenAPI 3.1 của toàn bộ REST API",
  description: "Swagger UI tại `/api/docs` đọc tài liệu này.",
  tags: ["Hệ thống"],
  response: {
    status: 200,
    description: "Tài liệu OpenAPI 3.1",
    schema: z.object({ openapi: z.literal("3.1.0") }).loose(),
  },
});

export const apiEndpoints: readonly Endpoint[] = [
  ...adminApiEndpoints,
  ...aliasBlocksApiEndpoints,
  ...authApiEndpoints,
  ...competitionsApiEndpoints,
  ...consentsApiEndpoints,
  ...dataRequestsApiEndpoints,
  ...dropApiEndpoints,
  ...exportsApiEndpoints,
  ...feedApiEndpoints,
  ...healthApiEndpoints,
  ...invitationsApiEndpoints,
  ...judgingApiEndpoints,
  ...meApiEndpoints,
  ...mentoringApiEndpoints,
  ...moderationApiEndpoints,
  ...notificationsApiEndpoints,
  ...organizerApiEndpoints,
  ...publicLandingApiEndpoints,
  ...reportsApiEndpoints,
  ...researchApiEndpoints,
  ...resultsApiEndpoints,
  ...roundsApiEndpoints,
  ...sanctionsApiEndpoints,
  ...savedConnectionsApiEndpoints,
  ...statisticsApiEndpoints,
  ...submissionsApiEndpoints,
  ...teamsApiEndpoints,
  getOpenApiDocument,
];
