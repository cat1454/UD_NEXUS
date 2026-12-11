import { createSmtpMailer, readSmtpConfig, type Mailer } from "@ud-nexus/mailer";

const holder = globalThis as typeof globalThis & { udNexusMailer?: Mailer };

/** Mailer SMTP dùng chung của Web; tạo khi cần lần đầu để `next build` không đòi biến SMTP. */
export function getMailer(): Mailer {
  if (holder.udNexusMailer !== undefined) return holder.udNexusMailer;
  holder.udNexusMailer = createSmtpMailer(readSmtpConfig(process.env));
  return holder.udNexusMailer;
}
