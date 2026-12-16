import { ConfigError } from "@ud-nexus/core";
import { describe, expect, it, vi } from "vitest";

import { readSmtpConfig } from "./config";
import {
  sendOrganizerMemberInvitation,
  sendSchoolEmailOtp,
  type Mailer,
  type SendMailInput,
} from "./mailer";

describe("readSmtpConfig", () => {
  it("đọc cấu hình Mailpit cục bộ không cần user/pass", () => {
    const config = readSmtpConfig({
      SMTP_HOST: "localhost",
      SMTP_PORT: "1025",
      MAIL_FROM: "UD_NEXUS <no-reply@ud-nexus.local>",
    });
    expect(config).toEqual({
      host: "localhost",
      port: 1025,
      from: "UD_NEXUS <no-reply@ud-nexus.local>",
      secure: false,
      auth: undefined,
    });
  });

  it("hỗ trợ SMTP_USER, SMTP_PASS và SMTP_SECURE cho staging/production", () => {
    const config = readSmtpConfig({
      SMTP_HOST: "smtp.resend.com",
      SMTP_PORT: "465",
      MAIL_FROM: "no-reply@nexus.udn.vn",
      SMTP_USER: "resend",
      SMTP_PASS: "re_secret",
      SMTP_SECURE: "true",
    });
    expect(config).toEqual({
      host: "smtp.resend.com",
      port: 465,
      from: "no-reply@nexus.udn.vn",
      secure: true,
      auth: { user: "resend", pass: "re_secret" },
    });
  });

  it.each([
    [{ SMTP_PORT: "1025", MAIL_FROM: "a@b.vn" }, /SMTP_HOST/],
    [{ SMTP_HOST: "localhost", SMTP_PORT: "1025" }, /MAIL_FROM/],
    [{ SMTP_HOST: "localhost", SMTP_PORT: "abc", MAIL_FROM: "a@b.vn" }, /SMTP_PORT/],
    [
      { SMTP_HOST: "localhost", MAIL_FROM: "a@b.vn", SMTP_USER: "only-user" },
      /SMTP_USER và SMTP_PASS/,
    ],
    [{ SMTP_HOST: "localhost", MAIL_FROM: "a@b.vn", SMTP_SECURE: "yes" }, /SMTP_SECURE/],
  ])("ném ConfigError khi cấu hình lỗi: %o", (env, pattern) => {
    expect(() => readSmtpConfig(env)).toThrow(ConfigError);
    expect(() => readSmtpConfig(env)).toThrow(pattern);
  });
});

describe("sendSchoolEmailOtp", () => {
  it("gửi email chứa mã OTP 6 số trong thân thư (không lộ ở tiêu đề), tên trường và thời hạn 10 phút", async () => {
    const sent: SendMailInput[] = [];
    const mailer: Mailer = {
      send: vi.fn<(input: SendMailInput) => Promise<void>>((input) => {
        sent.push(input);
        return Promise.resolve();
      }),
      close: () => Promise.resolve(),
    };

    await sendSchoolEmailOtp(mailer, {
      to: "sv.a@sv1.dut.udn.vn",
      code: "042719",
      universityName: "Trường ĐH Bách khoa",
    });

    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe("sv.a@sv1.dut.udn.vn");
    expect(sent[0]?.subject).toBe("[UD_NEXUS] Mã xác minh email trường ĐHĐN");
    expect(sent[0]?.subject).not.toContain("042719");
    expect(sent[0]?.text).toContain("042719");
    expect(sent[0]?.text).toContain("10 phút");
    expect(sent[0]?.html).toContain("042719");
    expect(sent[0]?.html).toContain("Trường ĐH Bách khoa");
  });
});

describe("sendOrganizerMemberInvitation", () => {
  it("sends the acceptance link in text and escapes HTML content", async () => {
    const send = vi.fn<(input: SendMailInput) => Promise<void>>().mockResolvedValue(undefined);
    const mailer: Mailer = { send, close: () => Promise.resolve() };
    const input = {
      to: "invitee@example.test",
      unitName: "<Research & Innovation>",
      acceptUrl: "https://ud-nexus.test/api/v1/invitations/opaque-token/accept",
    };

    await sendOrganizerMemberInvitation(mailer, input);

    expect(send).toHaveBeenCalledOnce();
    const message = send.mock.calls[0]![0];
    expect(message.to).toBe(input.to);
    expect(message.text).toContain(input.acceptUrl);
    expect(message.html).toContain("&lt;Research &amp; Innovation&gt;");
  });
});
