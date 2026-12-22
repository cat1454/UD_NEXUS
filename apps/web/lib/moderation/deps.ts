import { USER_SUSPENDED_CHANNEL, userSuspendedMessage } from "@ud-nexus/core";

import { getPrisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";

export interface ModerationDeps {
  readonly prisma: typeof getPrisma;
  readonly now: () => Date;
  readonly publishSuspended: (userId: string) => Promise<void>;
  readonly logger: { readonly error: (message: string, context: Record<string, unknown>) => void };
}

export const moderationDeps: ModerationDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  publishSuspended: async (userId) => {
    await getRedis().publish(USER_SUSPENDED_CHANNEL, userSuspendedMessage(userId));
  },
  logger: console,
};
