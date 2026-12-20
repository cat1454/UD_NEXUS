// Phân quyền cho sự kiện Socket.IO (N14, T-029): cùng `decideAccess` của @ud-nexus/core với Route
// Handler của Web, nên hai bên trả cùng quyết định (ALLOW, FORBIDDEN, NOT_FOUND) cho cùng quy tắc.
import { decideAccess, type AccessDecision, type AccessRule, type Principal } from "@ud-nexus/core";

import type { SocketIdentity } from "./session-auth";

/**
 * Tra vai trò hệ thống và quyền theo phạm vi hiện tại qua phiên của socket; `null` khi phiên không còn
 * dùng được (thu hồi, hết hạn, tài khoản bị khóa hoặc đã ẩn danh hóa, cùng điều kiện lúc bắt tay).
 */
export type FindPrincipal = (
  sessionId: string,
  now: Date,
  options: PrincipalOptions,
) => Promise<Principal | null>;

export interface PrincipalOptions {
  /**
   * Có tra quyền theo phạm vi (BTC, giám khảo...) không. Luật phạm vi hệ thống chỉ xét vai trò hệ thống,
   * nên bỏ được một truy vấn ở mỗi sự kiện của phòng thảo luận (T-124). `false` thì `grants` rỗng.
   */
  readonly includeGrants: boolean;
}

/**
 * Quyết định cho một sự kiện. `UNAUTHENTICATED` khi phiên đã hết hiệu lực: nơi gọi trả mã này trong ack
 * và ngắt socket, giống lúc bắt tay.
 */
export type SocketAccessDecision = AccessDecision | "UNAUTHENTICATED";

/**
 * Quyết định cho người dùng của socket. Phiên và vai trò được tra lại mỗi lần thay vì dùng kết quả lúc
 * bắt tay, để phiên bị thu hồi, vai trò bị hạ hay quyền BTC bị thu hồi mất hiệu lực ngay ở sự kiện kế
 * tiếp, không chờ lượt kiểm lại phiên định kỳ. Lỗi CSDL được ném ra để nơi gọi trả SERVICE_UNAVAILABLE.
 */
export async function authorizeSocket(
  identity: SocketIdentity,
  rule: AccessRule,
  findPrincipal: FindPrincipal,
  now: Date,
): Promise<SocketAccessDecision> {
  const principal = await findPrincipal(identity.sessionId, now, {
    includeGrants: rule.scope !== "system",
  });
  if (principal === null) return "UNAUTHENTICATED";
  return decideAccess(principal, rule);
}
