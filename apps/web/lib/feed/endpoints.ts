import {
  FEED_COMMENT_MAX_LENGTH,
  FEED_COMMENT_TAGS,
  FEED_POST_MAX_LENGTH,
  FEED_REACTION_TYPES,
  pageQuerySchema,
  paginatedSchema,
} from "@ud-nexus/core";
import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
const path = "/api/v1/feed/posts";
const itemPath = "/api/v1/feed/posts/{postId}";
const commentsPath = "/api/v1/feed/posts/{postId}/comments";
const reactionPath = "/api/v1/feed/posts/{postId}/reactions/{type}";
const hidePath = "/api/v1/feed/posts/{postId}/hide";
const common = {
  tags: ["Bảng tin"],
  errors: ["UNAUTHENTICATED", "FORBIDDEN", "NOT_FOUND", "ACCOUNT_SUSPENDED", "CSRF_INVALID"],
} as const;
const params = z.object({ postId: z.uuid() });
const reaction = z.enum(FEED_REACTION_TYPES);
const tag = z.enum(FEED_COMMENT_TAGS);
const reactionCounts = z.array(z.object({ type: reaction, count: z.int() }));
const post = z.object({
  postId: z.uuid(),
  alias: z.string(),
  content: z.string(),
  competitionId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  commentCount: z.int(),
  /** Số đánh giá theo loại, đủ 4 loại; khách nhận null vì chỉ người đăng nhập xem được đánh giá (API-57). */
  reactions: reactionCounts.nullable(),
});
const comment = z.object({
  commentId: z.uuid(),
  alias: z.string(),
  tag,
  content: z.string(),
  createdAt: z.iso.datetime(),
});
const ok = (schema: z.ZodType) => ({ status: 200 as const, description: "Thành công", schema });
const empty = { status: 204 as const, description: "Thành công" };
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .refine((v) => !v.includes("\u0000"), "Nội dung chứa ký tự không hợp lệ.")
    .refine((v) => !/^[\s\p{Cc}\p{Cf}]*$/u.test(v), "Nội dung không được để trống.")
    .refine((v) => Array.from(v).length <= max, "Nội dung quá dài.")
    .meta({ maxLength: max });
export const list = defineEndpoint({
  ...common,
  path,
  method: "get",
  operationId: "API-20",
  summary: "Danh sách ý tưởng, khách chỉ xem trích đoạn",
  query: pageQuerySchema.extend({
    competitionId: z.uuid().optional(),
    keyword: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .refine((v) => !v.includes("\u0000"), "Từ khóa không hợp lệ.")
      .optional(),
    sort: z.enum(["createdAt,asc", "createdAt,desc"]).default("createdAt,desc"),
  }),
  response: ok(paginatedSchema(post)),
});
export const feedPostContent = text(FEED_POST_MAX_LENGTH);
export const create = defineEndpoint({
  ...common,
  path,
  method: "post",
  operationId: "API-56",
  summary: "Đăng ý tưởng",
  body: z.strictObject({ content: feedPostContent, competitionId: z.uuid().optional() }),
  response: {
    status: 201,
    description: "Đã đăng",
    schema: post.pick({ postId: true, alias: true }),
  },
  errors: [...common.errors, "ANON_RESTRICTED", "RATE_LIMITED", "CONTENT_FILTERED"],
});
export const detail = defineEndpoint({
  ...common,
  path: itemPath,
  method: "get",
  operationId: "API-57",
  summary: "Chi tiết ý tưởng",
  params,
  response: ok(
    post.extend({
      myAlias: z.string().nullable(),
      reactions: reactionCounts,
      myReactions: z.array(reaction),
    }),
  ),
});
export const remove = defineEndpoint({
  ...common,
  path: itemPath,
  method: "delete",
  operationId: "API-58",
  summary: "Gỡ bài của tôi",
  params,
  response: empty,
});
export const comments = defineEndpoint({
  ...common,
  path: commentsPath,
  method: "get",
  operationId: "API-59",
  summary: "Danh sách bình luận",
  params,
  query: pageQuerySchema,
  response: ok(paginatedSchema(comment)),
});
export const reply = defineEndpoint({
  ...common,
  path: commentsPath,
  method: "post",
  operationId: "API-59-post",
  summary: "Bình luận theo nhãn",
  params,
  body: z.strictObject({ content: text(FEED_COMMENT_MAX_LENGTH), tag: tag.optional() }),
  response: { status: 201, description: "Đã bình luận", schema: comment },
  errors: [
    ...common.errors,
    "RATE_LIMITED",
    "COMMENT_TAG_REQUIRED",
    "CONTENT_FILTERED",
    "ANON_RESTRICTED",
    "ALIAS_BLOCKED",
  ],
});
const rating = {
  ...common,
  path: reactionPath,
  params: params.extend({ type: reaction }),
  response: empty,
  errors: [...common.errors, "ANON_RESTRICTED"],
} as const;
export const rate = defineEndpoint({
  ...rating,
  method: "put",
  operationId: "API-60",
  summary: "Đánh giá ý tưởng",
});
export const unrate = defineEndpoint({
  ...rating,
  method: "delete",
  operationId: "API-60-delete",
  summary: "Bỏ đánh giá",
});
const hiding = { ...common, path: hidePath, params, response: empty } as const;
export const hide = defineEndpoint({
  ...hiding,
  method: "put",
  operationId: "API-173",
  summary: "Ẩn bài khỏi Bảng tin của tôi",
});
export const unhide = defineEndpoint({
  ...hiding,
  method: "delete",
  operationId: "API-173-delete",
  summary: "Bỏ ẩn bài",
});
export const feedEndpoints = [
  list,
  create,
  detail,
  remove,
  comments,
  reply,
  rate,
  unrate,
  hide,
  unhide,
];
