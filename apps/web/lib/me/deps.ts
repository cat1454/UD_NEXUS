import { generateSchoolEmailOtpCode } from "@ud-nexus/core";

import {
  createRedisSchoolEmailOtpStore,
  type SchoolEmailOtpStore,
} from "@/lib/auth/school-email-otp";
import { getPrisma } from "@/lib/db";
import { getMailer } from "@/lib/mail";
import { getRedis } from "@/lib/redis";

import type { MeDeps } from "./handlers";

const holder = globalThis as typeof globalThis & { udNexusOtpStore?: SchoolEmailOtpStore };

function getOtpStore(): SchoolEmailOtpStore {
  if (holder.udNexusOtpStore !== undefined) return holder.udNexusOtpStore;
  holder.udNexusOtpStore = createRedisSchoolEmailOtpStore(getRedis());
  return holder.udNexusOtpStore;
}

export const defaultMeDeps: MeDeps = {
  prisma: getPrisma,
  otpStore: getOtpStore,
  mailer: getMailer,
  generateOtpCode: generateSchoolEmailOtpCode,
  now: () => new Date(),
};
