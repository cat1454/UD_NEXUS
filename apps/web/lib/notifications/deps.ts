import { getPrisma } from "@/lib/db";

import type { NotificationDeps } from "./handlers";

export const defaultNotificationDeps: NotificationDeps = {
  prisma: getPrisma,
  now: () => new Date(),
};
