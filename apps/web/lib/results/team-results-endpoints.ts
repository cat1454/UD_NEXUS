import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const tags = ["Kết quả bảo mật của đội"] as const;
const authErrors = ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "NOT_FOUND"] as const;
const teamParams = z.object({ teamId: z.uuid() });
const resultParams = teamParams.extend({ resultId: z.uuid() });
const postChoice = z.enum(["POST_TO_FEED", "ARCHIVE_PRIVATE"]);

export const privateResultsResponse = z.array(
  z.strictObject({
    resultId: z.uuid(),
    roundId: z.uuid(),
    outcome: z.enum(["AWARDED", "ADVANCED", "ELIMINATED"]),
    awardTitle: z.string().nullable(),
    councilComment: z.string().nullable(),
    certificateAvailable: z.boolean(),
    postChoice: postChoice.nullable(),
  }),
);

export const savedPostChoiceResponse = z.strictObject({ postChoice: z.literal("ARCHIVE_PRIVATE") });

export const getTeamResultsEndpoint = defineEndpoint({
  method: "get",
  operationId: "API-39",
  path: "/api/v1/teams/{teamId}/results",
  tags,
  summary: "Xem kết quả bảo mật của đội",
  description:
    "Thành viên hiện tại của đội nhận danh sách kết quả đã công bố theo thứ tự vòng mới nhất trước. `postChoice` là null nếu chưa chọn. Dữ liệu riêng tư, không lưu cache.",
  params: teamParams,
  response: { status: 200, description: "Các kết quả đã công bố", schema: privateResultsResponse },
  errors: [...authErrors, "RESULTS_NOT_PUBLISHED"],
});

export const setTeamPostChoiceEndpoint = defineEndpoint({
  method: "put",
  operationId: "API-40",
  path: "/api/v1/teams/{teamId}/results/{resultId}/post-choice",
  tags,
  summary: "Xác nhận lựa chọn hậu cuộc thi",
  description:
    "Trưởng nhóm gửi X-CSRF-Token và chọn một lần cho kết quả ELIMINATED đã công bố. ARCHIVE_PRIVATE lưu nội bộ. POST_TO_FEED trả 409 khi nguồn nội dung được phép công bố chưa được xác định.",
  params: resultParams,
  body: z.strictObject({ postChoice }),
  maxBodyBytes: 1024,
  response: { status: 200, description: "Đã lưu lựa chọn", schema: savedPostChoiceResponse },
  errors: [...authErrors, "CSRF_INVALID", "NOT_TEAM_LEADER", "CONFLICT"],
});

export const getTeamCertificateEndpoint = defineEndpoint({
  method: "get",
  operationId: "API-41",
  path: "/api/v1/teams/{teamId}/results/{resultId}/certificate",
  tags,
  summary: "Tải chứng nhận thành tích của đội",
  description:
    "Thành viên hiện tại của đội tải ảnh chứng nhận đã kết xuất cho kết quả AWARDED đã công bố. Dữ liệu riêng tư, không lưu cache.",
  params: resultParams,
  response: {
    status: 200,
    description: "Ảnh PNG chứng nhận",
    content: { "image/png": { schema: { type: "string", format: "binary" } } },
  },
  errors: authErrors,
});
