// Hợp đồng API-151, API-152: xem và thu hồi chấp thuận dữ liệu cá nhân (U04, QT12, T-187).
import { CONSENT_POLICY_VERSION, CONSENT_PURPOSES } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const TAGS = ["Dữ liệu cá nhân"] as const;
const path = "/api/v1/me/consents";
const purpose = z.enum(CONSENT_PURPOSES);

export const myConsentsSchema = z.array(
  z.object({
    purpose,
    termsVersion: z.string().meta({ example: CONSENT_POLICY_VERSION }),
    grantedAt: z.iso.datetime(),
    withdrawnAt: z.iso.datetime().nullable(),
  }),
);

export const listMyConsentsEndpoint = defineEndpoint({
  method: "get",
  path,
  operationId: "API-151",
  summary: "Danh sách chấp thuận dữ liệu cá nhân của tôi",
  description:
    "Mọi bản ghi chấp thuận của người gọi, mới nhất trước, gồm cả bản đã rút và bản theo điều khoản cũ. Chấp thuận còn hiệu lực khi đúng phiên bản điều khoản hiện hành và `withdrawnAt` trống.",
  tags: TAGS,
  response: { status: 200, description: "Danh sách chấp thuận", schema: myConsentsSchema },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED"],
});

export const withdrawConsentEndpoint = defineEndpoint({
  method: "delete",
  path: `${path}/{purpose}`,
  operationId: "API-152",
  summary: "Thu hồi chấp thuận dữ liệu cá nhân",
  description:
    "Rút mọi bản ghi đang hiệu lực của mục đích này; thao tác cần mục đích đó sẽ nhận `403 CONSENT_REQUIRED`. Đồng ý lại bằng API-03. Không rút lẻ được `CORE_PROCESSING` (`409 CONFLICT`): muốn dừng thì gửi yêu cầu xóa tài khoản qua API-13. Không có bản ghi đang hiệu lực thì trả `404 NOT_FOUND`.",
  tags: TAGS,
  params: z.object({ purpose }),
  response: { status: 204, description: "Đã thu hồi", schema: z.null() },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "ACCOUNT_SUSPENDED", "NOT_FOUND", "CONFLICT"],
});
