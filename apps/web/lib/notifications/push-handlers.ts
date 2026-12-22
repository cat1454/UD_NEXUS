// Bộ xử lý API-76 (N12, T-085): đăng ký và hủy Web Push. Không ghi endpoint hay khóa vào log.
import { ApiError, MAX_PUSH_SUBSCRIPTIONS_PER_USER } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";

import type { createPushSubscriptionEndpoint, deletePushSubscriptionEndpoint } from "./endpoints";
import type { NotificationDeps } from "./handlers";

const USER_AGENT_MAX_LENGTH = 255; // push_subscriptions.user_agent VARCHAR(255)

export function createPushSubscriptionHandler(
  deps: NotificationDeps,
): ApiHandler<typeof createPushSubscriptionEndpoint> {
  return async ({ body, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const auth = await requireSession(prisma, request, now);
    const data = {
      userId: auth.userId,
      p256dh: body.keys.p256dh,
      authSecret: body.keys.auth,
      userAgent: request.headers.get("user-agent")?.slice(0, USER_AGENT_MAX_LENGTH) ?? null,
      updatedAt: now,
    };

    const id = await prisma.$transaction(async (tx) => {
      // Khớp cả hai khóa chứng tỏ đúng trình duyệt đó vừa đổi tài khoản, nên được nhận đăng ký về.
      // Điều kiện nằm trong câu lệnh để hai lượt đăng ký song song không vượt qua phép kiểm.
      const updated = await tx.pushSubscription.updateMany({
        where: {
          endpoint: body.endpoint,
          OR: [{ userId: auth.userId }, { p256dh: body.keys.p256dh, authSecret: body.keys.auth }],
        },
        data,
      });
      if (updated.count === 0) {
        const created = await tx.pushSubscription.createMany({
          data: [{ ...data, endpoint: body.endpoint, createdAt: now }],
          skipDuplicates: true,
        });
        if (created.count === 0) {
          throw new ApiError("CONFLICT", {
            message: "Thiết bị này đang nhận thông báo của tài khoản khác.",
            hint: "Tắt rồi bật lại thông báo của trình duyệt cho trang này, sau đó đăng ký lại.",
          });
        }
      }
      await removeOldestBeyondLimit(tx, auth.userId);
      const row = await tx.pushSubscription.findUniqueOrThrow({
        where: { endpoint: body.endpoint },
        select: { id: true },
      });
      return row.id;
    });
    return Response.json({ id }, { status: 201 });
  };
}

async function removeOldestBeyondLimit(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const extra = await tx.pushSubscription.findMany({
    where: { userId },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    skip: MAX_PUSH_SUBSCRIPTIONS_PER_USER,
    select: { id: true },
  });
  if (extra.length === 0) return;
  await tx.pushSubscription.deleteMany({ where: { id: { in: extra.map((row) => row.id) } } });
}

export function createDeletePushSubscriptionHandler(
  deps: NotificationDeps,
): ApiHandler<typeof deletePushSubscriptionEndpoint> {
  return async ({ body, request }) => {
    const prisma = deps.prisma();
    const auth = await requireSession(prisma, request, deps.now());
    await prisma.pushSubscription.deleteMany({
      where: { userId: auth.userId, endpoint: body.endpoint },
    });
    return new Response(null, { status: 204 });
  };
}
