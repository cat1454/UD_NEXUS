// Hợp đồng API-45 → API-49: đăng ký Phiên ghép đội (N01, QT1, QT3, QT4, QT12, T-067).
import {
  DROP_AXES,
  DROP_FILTER_REASONS,
  STATEMENT_MAX_LENGTH,
  dropStatementSchema,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const TAGS = ["Phiên ghép đội"] as const;

const axisSchema = z.enum(DROP_AXES);
const statementSchema = dropStatementSchema.meta({
  description: `Nhận định viết sẵn, tối đa ${STATEMENT_MAX_LENGTH} ký tự (sau khi chuẩn hóa khoảng trắng). Bản ngắn hoặc vi phạm vẫn được lưu với lý do lọc.`,
  example: "Mình muốn thử mô hình thu gom chai nhựa đổi điểm rèn luyện, cần người làm dữ liệu.",
});
const confirmSchema = z.boolean().default(false).meta({
  description:
    "Xác nhận tham gia. Chỉ ghi trong 2 phút đầu của phiên (COLLECTING) và khi nhận định ACCEPTED; nhận định REJECTED trả 422 STATEMENT_REJECTED.",
});
const secondaryAxisSchema = axisSchema.nullable().optional().meta({
  description: "Mảng dự phòng, khác mảng chính.",
});

const sessionParams = z.object({ sessionId: z.uuid() });

const differentSecondary = (primary: string, secondary: string | null | undefined) =>
  secondary === undefined || secondary === null || secondary !== primary;
const SECONDARY_DIFFERS = {
  message: "Mảng dự phòng phải khác mảng chính.",
  path: ["secondaryAxis"],
};

const individualBody = z
  .strictObject({
    kind: z.literal("INDIVIDUAL"),
    statement: statementSchema,
    strengthAxis: axisSchema.meta({ description: "Mảng mạnh của bạn." }),
    secondaryAxis: secondaryAxisSchema,
    confirm: confirmSchema,
  })
  .refine((b) => differentSecondary(b.strengthAxis, b.secondaryAxis), SECONDARY_DIFFERS);

const teamBody = z
  .strictObject({
    kind: z.literal("TEAM"),
    teamId: z.uuid().meta({ description: "Đội đang RECRUITING mà bạn là Trưởng nhóm." }),
    statement: statementSchema,
    neededAxis: axisSchema.meta({ description: "Mảng đội đang cần." }),
    secondaryAxis: secondaryAxisSchema,
    confirm: confirmSchema,
  })
  .refine((b) => differentSecondary(b.neededAxis, b.secondaryAxis), SECONDARY_DIFFERS);

export const createRegistrationBody = z.discriminatedUnion("kind", [individualBody, teamBody]);
export type CreateRegistrationBody = z.output<typeof createRegistrationBody>;

export const updateRegistrationBody = z.strictObject({
  statement: statementSchema,
  strengthAxis: axisSchema.optional().meta({ description: "Bắt buộc với đăng ký INDIVIDUAL." }),
  neededAxis: axisSchema.optional().meta({ description: "Bắt buộc với đăng ký TEAM." }),
  secondaryAxis: secondaryAxisSchema,
  confirm: confirmSchema,
});
export type UpdateRegistrationBody = z.output<typeof updateRegistrationBody>;

const filterStatusSchema = z.enum(["ACCEPTED", "REJECTED"]);
const filterReasonsSchema = z.array(z.enum(DROP_FILTER_REASONS));

export const registrationResultSchema = z.object({
  registrationId: z.uuid(),
  filterStatus: filterStatusSchema,
  filterReasons: filterReasonsSchema,
  confirmedAt: z.iso.datetime().nullable(),
});

const NO_REGISTRATION =
  "Trả `404 NOT_FOUND` khi phiên không tồn tại, thuộc cuộc thi còn DRAFT hoặc bạn chưa đăng ký phiên.";
const CLOSED =
  "Từ phút thứ 2 sau giờ bắt đầu (hết COLLECTING) hoặc khi phiên đã sang trạng thái khác, trả `409 DROP_REGISTRATION_CLOSED`.";

export const listDropSessionsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/drop-sessions",
  operationId: "API-45",
  summary: "Danh sách Phiên ghép đội sắp tới",
  description: [
    "Khách và sinh viên xem được. Chỉ trả phiên của cuộc thi đã PUBLISHED trở đi, không gồm phiên thử (`is_trial`).",
    "`prompt` và `myRegistration` chỉ có khi đã đăng nhập; khách nhận `null`.",
    "Mặc định từ 2 phút trước (còn gồm phiên đang COLLECTING) tới 30 ngày sau; tối đa 100 phiên, sắp theo giờ bắt đầu.",
  ].join("\n\n"),
  tags: TAGS,
  query: z
    .object({
      competitionId: z.uuid().optional(),
      from: z.iso.datetime({ offset: true }).optional(),
      to: z.iso.datetime({ offset: true }).optional(),
    })
    .refine(
      (q) => q.from === undefined || q.to === undefined || Date.parse(q.from) <= Date.parse(q.to),
      {
        message: "`to` phải sau `from`.",
        path: ["to"],
      },
    ),
  response: {
    status: 200,
    description: "Danh sách phiên",
    schema: z.array(
      z.object({
        sessionId: z.uuid(),
        competitionId: z.uuid(),
        startsAt: z.iso.datetime(),
        status: z.string().meta({ example: "SCHEDULED" }),
        prompt: z.string().nullable(),
        myRegistration: z
          .object({
            registrationId: z.uuid(),
            kind: z.enum(["INDIVIDUAL", "TEAM"]),
            filterStatus: filterStatusSchema,
            confirmedAt: z.iso.datetime().nullable(),
          })
          .nullable(),
      }),
    ),
  },
  errors: ["ACCOUNT_SUSPENDED"],
});

export const createRegistrationEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/drop-sessions/{sessionId}/registrations",
  operationId: "API-46",
  summary: "Đăng ký phiên và viết sẵn nhận định",
  description: [
    "Sinh viên đã có trường (QT1), đã chấp thuận `CHAT_HISTORY` (QT12) và không bị hạn chế ẩn danh đăng ký cá nhân (`INDIVIDUAL`, chọn mảng mạnh) hoặc đăng ký đội (`TEAM`, Trưởng nhóm chọn mảng đội cần).",
    "Cổng lọc nhận định chạy trước khi lưu; bản đăng ký luôn được lưu kèm `filterStatus` và `filterReasons` để sửa ở API-47. Chỉ bản có `confirmedAt` mới vào hàng đợi ghép.",
    "Đăng ký đội: đội phải thuộc cuộc thi của phiên (khác thì `404 NOT_FOUND`), đang RECRUITING và còn chỗ (QT3); kiểm trong cùng transaction với lệnh ghi.",
    "`confirm = true` mà nhận định REJECTED: bản đăng ký vẫn được lưu và trả `422 STATEMENT_REJECTED`, `details` gồm `registrationId` và `filterReasons`.",
    `Mỗi người một bản đăng ký mỗi phiên, mỗi đội một bản: trùng trả \`409 CONFLICT\`. ${CLOSED}`,
  ].join("\n\n"),
  tags: TAGS,
  params: sessionParams,
  body: createRegistrationBody,
  response: { status: 201, description: "Đã lưu bản đăng ký", schema: registrationResultSchema },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "ANON_RESTRICTED",
    "CONSENT_REQUIRED",
    "STUDENT_IDENTITY_REQUIRED",
    "NOT_TEAM_LEADER",
    "NOT_FOUND",
    "TEAM_NOT_RECRUITING",
    "TEAM_FULL",
    "CONFLICT",
    "DROP_REGISTRATION_CLOSED",
    "STATEMENT_REJECTED",
  ],
});

export const updateRegistrationEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/drop-sessions/{sessionId}/registrations/me",
  operationId: "API-47",
  summary: "Sửa nhận định (trước giờ bắt đầu và trong 2 phút đầu)",
  description: [
    "Gửi lại nhận định và mảng (`strengthAxis` với đăng ký INDIVIDUAL, `neededAxis` với TEAM); Cổng lọc chạy lại.",
    "`confirm = true` trong COLLECTING với nhận định ACCEPTED thì ghi `confirmedAt`; bản sửa bị REJECTED thì `confirmedAt` về `null`. `confirm = true` mà vẫn REJECTED: bản sửa vẫn được lưu và trả `422 STATEMENT_REJECTED`.",
    "Đăng ký đội: kiểm lại trong cùng transaction rằng người gọi vẫn là Trưởng nhóm (`403 NOT_TEAM_LEADER`), đội vẫn RECRUITING (`409 TEAM_NOT_RECRUITING`) và còn chỗ (`409 TEAM_FULL`) (QT3); không đạt thì không lưu bản sửa.",
    `${NO_REGISTRATION} ${CLOSED}`,
  ].join("\n\n"),
  tags: TAGS,
  params: sessionParams,
  body: updateRegistrationBody,
  response: { status: 200, description: "Đã lưu bản sửa", schema: registrationResultSchema },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "NOT_TEAM_LEADER",
    "NOT_FOUND",
    "TEAM_NOT_RECRUITING",
    "TEAM_FULL",
    "DROP_REGISTRATION_CLOSED",
    "STATEMENT_REJECTED",
  ],
});

export const deleteRegistrationEndpoint = defineEndpoint({
  method: "delete",
  path: "/api/v1/drop-sessions/{sessionId}/registrations/me",
  operationId: "API-48",
  summary: "Hủy đăng ký phiên",
  description: `${NO_REGISTRATION} ${CLOSED}`,
  tags: TAGS,
  params: sessionParams,
  response: { status: 204, description: "Đã hủy đăng ký" },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "NOT_FOUND",
    "DROP_REGISTRATION_CLOSED",
  ],
});

export const getMyRegistrationEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/drop-sessions/{sessionId}/registrations/me",
  operationId: "API-49",
  summary: "Trạng thái đăng ký và phòng được ghép",
  description: [
    "Trả kết quả lọc, xác nhận, trạng thái phiên, `roomId` khi đã ghép và `priorityNextSession` khi chưa ghép được (QT4).",
    "Kèm nội dung đang lưu (`statement`, mảng) để màn hình sửa nhận định điền sẵn.",
    NO_REGISTRATION,
  ].join("\n\n"),
  tags: TAGS,
  params: sessionParams,
  response: {
    status: 200,
    description: "Trạng thái đăng ký",
    schema: z.object({
      registrationId: z.uuid(),
      kind: z.enum(["INDIVIDUAL", "TEAM"]),
      teamId: z.uuid().nullable(),
      statement: z.string(),
      strengthAxis: axisSchema.nullable(),
      neededAxis: axisSchema.nullable(),
      secondaryAxis: axisSchema.nullable(),
      filterStatus: filterStatusSchema,
      filterReasons: filterReasonsSchema,
      confirmedAt: z.iso.datetime().nullable(),
      sessionStatus: z.string().meta({ example: "COLLECTING" }),
      roomId: z.uuid().nullable(),
      priorityNextSession: z.boolean(),
    }),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "NOT_FOUND"],
});
