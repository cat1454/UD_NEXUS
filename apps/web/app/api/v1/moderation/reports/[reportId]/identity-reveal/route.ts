import {
  createRevealModerationIdentityHandler,
  defaultIdentityRevealDeps,
} from "@/lib/moderation/identity-reveal-handler";
import { revealModerationIdentityEndpoint } from "@/lib/moderation/identity-reveal-endpoint";
import { apiRoute } from "@/lib/api/route";

// API-124: việc xem danh tính được ghi vào chuỗi audit T-028 trước khi trả PII.
export const POST = apiRoute(
  revealModerationIdentityEndpoint,
  createRevealModerationIdentityHandler(defaultIdentityRevealDeps),
);
