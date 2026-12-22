// Khóa tài khoản (chế tài ACCOUNT_LOCK, QT1, QT11): đặt account_status = SUSPENDED và thu hồi mọi phiên
// đang mở trong cùng một transaction, nên từ request kế tiếp mọi phiên cũ trả 401. Đăng nhập lại chỉ nhận
// phiên hạn chế SUSPENDED_APPEAL_ONLY. Sau khi transaction commit, nơi gọi phát Redis Pub/Sub `user:suspended`
// (`USER_SUSPENDED_CHANNEL`, `userSuspendedMessage`) để Realtime ngắt Socket.IO ngay (WS-01, ADR-30); lượt
// kiểm lại định kỳ (ADR-25) chỉ là lưới an toàn.
// Chưa ghi `audit_logs`: API chế tài ACCOUNT_LOCK gọi hàm này phải ghi audit (người khóa, lý do) trong cùng
// transaction, nên khi nối API hãy truyền transaction của nơi gọi thay vì mở transaction riêng ở đây.
import { ApiError } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import { revokeAllUserSessions } from "./session";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";

export interface AccountLockResult {
  readonly userId: string;
  /** Số phiên đang mở đã bị thu hồi. */
  readonly revokedSessions: number;
}

export async function lockAccount(
  prisma: PrismaClient,
  userId: string,
  now: Date,
): Promise<AccountLockResult> {
  return prisma.$transaction(async (tx) => {
    await lockUserIdentityForUpdate(tx, userId);
    const { count } = await tx.user.updateMany({
      where: { id: userId, anonymizedAt: null },
      data: { accountStatus: "SUSPENDED" },
    });
    if (count === 0) throw new ApiError("NOT_FOUND");
    const revokedSessions = await revokeAllUserSessions(tx, userId, "ACCOUNT_LOCKED", now);
    return { userId, revokedSessions };
  });
}
