import {
  createRevealModerationIdentityRoute,
  defaultIdentityRevealDeps,
} from "@/lib/moderation/identity-reveal-handler";

// API-124: xác thực trước khi đọc body; ghi audit trước khi trả danh tính.
export const POST = createRevealModerationIdentityRoute(defaultIdentityRevealDeps);
