// Phân quyền cho sự kiện Socket.IO (N14, T-029): cùng `decideAccess` của @ud-nexus/core với Route
// Handler của Web, nên hai bên trả cùng quyết định (ALLOW, FORBIDDEN, NOT_FOUND) cho cùng quy tắc.
import { decideAccess, type AccessDecision, type AccessRule, type Principal } from "@ud-nexus/core";

import type { SocketIdentity } from "./session-auth";

/** Tra vai trò hệ thống và quyền theo phạm vi hiện tại của người dùng; `null` khi không còn tài khoản. */
export type FindPrincipal = (userId: string) => Promise<Principal | null>;

/**
 * Quyết định cho người dùng của socket. Vai trò được tra lại mỗi lần thay vì dùng `systemRole` lúc bắt
 * tay, để vai trò bị hạ hoặc quyền BTC bị thu hồi mất hiệu lực ngay ở sự kiện kế tiếp, không chờ socket
 * ngắt. Lỗi CSDL được ném ra để nơi gọi trả SERVICE_UNAVAILABLE.
 */
export async function authorizeSocket(
  identity: SocketIdentity,
  rule: AccessRule,
  findPrincipal: FindPrincipal,
): Promise<AccessDecision> {
  const principal = await findPrincipal(identity.userId);
  if (principal === null) return "FORBIDDEN";
  return decideAccess(principal, rule);
}
