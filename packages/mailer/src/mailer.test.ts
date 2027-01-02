import { ConfigError } from "@ud-nexus/core";
import { describe, expect, it, vi } from "vitest";

import { readSmtpConfig } from "./config";
import {
  createSmtpMailer,
  sendOrganizerMemberInvitation,
  sendCompetitionStaffInvitation,
  sendJudgeInvitation,
  sendNotificationEmail,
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

  it("không bật DKIM khi bỏ trống ba biến MAIL_DKIM_*", () => {
    const config = readSmtpConfig({ SMTP_HOST: "localhost", MAIL_FROM: "a@b.vn" });
    expect(config.dkim).toBeUndefined();
  });

  it("đọc DKIM từ ba biến và đổi \\n trong khóa PEM thành xuống dòng", () => {
    const config = readSmtpConfig({
      SMTP_HOST: "smtp.example.com",
      MAIL_FROM: "no-reply@nexus.udn.vn",
      MAIL_DKIM_DOMAIN: "nexus.udn.vn",
      MAIL_DKIM_SELECTOR: "mail2026",
      MAIL_DKIM_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----",
    });
    expect(config.dkim).toEqual({
      domainName: "nexus.udn.vn",
      keySelector: "mail2026",
      privateKey: "-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----",
    });
  });

  it.each([
    [{ MAIL_DKIM_DOMAIN: "nexus.udn.vn" }],
    [{ MAIL_DKIM_DOMAIN: "nexus.udn.vn", MAIL_DKIM_SELECTOR: "s1" }],
    [{ MAIL_DKIM_SELECTOR: "s1", MAIL_DKIM_PRIVATE_KEY: "key" }],
  ])("ném ConfigError khi chỉ đặt một phần biến DKIM: %o", (dkimEnv) => {
    const env = { SMTP_HOST: "localhost", MAIL_FROM: "a@b.vn", ...dkimEnv };
    expect(() => readSmtpConfig(env)).toThrow(ConfigError);
    expect(() => readSmtpConfig(env)).toThrow(/MAIL_DKIM/);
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
    expect(sent[0]?.subject).toBe("[UD_NEXUS] Mã xác minh email trường Đại học Đà Nẵng");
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

describe("sendJudgeInvitation", () => {
  it("includes the competition and acceptance URL with escaped HTML", async () => {
    const send = vi.fn<(input: SendMailInput) => Promise<void>>().mockResolvedValue(undefined);
    const mailer: Mailer = { send, close: () => Promise.resolve() };
    await sendJudgeInvitation(mailer, {
      to: "judge@example.test",
      competitionTitle: "<Hackathon & Demo>",
      acceptUrl: "https://ud-nexus.test/invitations/token",
    });
    const message = send.mock.calls[0]![0];
    expect(message.subject).toContain("Hội đồng chấm");
    expect(message.text).toContain("<Hackathon & Demo>");
    expect(message.html).toContain("&lt;Hackathon &amp; Demo&gt;");
    expect(message.text).toContain("https://ud-nexus.test/invitations/token");
  });
});

describe("sendCompetitionStaffInvitation", () => {
  it("includes the competition and acceptance URL with escaped HTML", async () => {
    const send = vi.fn<(input: SendMailInput) => Promise<void>>().mockResolvedValue(undefined);
    const mailer: Mailer = { send, close: () => Promise.resolve() };
    await sendCompetitionStaffInvitation(mailer, {
      to: "judge@example.test",
      competitionTitle: "<Hackathon & Demo>",
      acceptUrl: "https://ud-nexus.test/invitations/token",
    });
    const message = send.mock.calls[0]![0];
    expect(message.subject).toContain("Ban tổ chức cuộc thi");
    expect(message.text).toContain("<Hackathon & Demo>");
    expect(message.html).toContain("&lt;Hackathon &amp; Demo&gt;");
    expect(message.text).toContain("https://ud-nexus.test/invitations/token");
  });
});

describe("sendNotificationEmail", () => {
  function capture() {
    const sent: SendMailInput[] = [];
    const mailer: Mailer = {
      send: vi.fn<(input: SendMailInput) => Promise<void>>((input) => {
        sent.push(input);
        return Promise.resolve();
      }),
      close: () => Promise.resolve(),
    };
    return { mailer, sent };
  }

  it("dùng tiêu đề thông báo làm tiêu đề thư và đưa nội dung cùng liên kết vào thân thư", async () => {
    const { mailer, sent } = capture();

    await sendNotificationEmail(mailer, {
      to: "sv@gmail.com",
      title: "Phiên ghép đội bắt đầu sau 15 phút",
      body: "Vào phòng chờ để không lỡ phiên.",
      linkUrl: "https://nexus.udn.vn/drop",
    });

    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe("sv@gmail.com");
    expect(sent[0]?.subject).toBe("[UD_NEXUS] Phiên ghép đội bắt đầu sau 15 phút");
    expect(sent[0]?.text).toContain("Vào phòng chờ để không lỡ phiên.");
    expect(sent[0]?.text).toContain("Xem chi tiết: https://nexus.udn.vn/drop");
    expect(sent[0]?.html).toContain('<a href="https://nexus.udn.vn/drop">Xem chi tiết</a>');
  });

  it("bỏ phần nội dung và liên kết khi không có", async () => {
    const { mailer, sent } = capture();

    await sendNotificationEmail(mailer, { to: "sv@gmail.com", title: "Có kết quả" });

    expect(sent[0]?.text).not.toContain("Xem chi tiết");
    expect(sent[0]?.html).not.toContain("<a ");
  });

  it("escape HTML trong tiêu đề, nội dung và liên kết", async () => {
    const { mailer, sent } = capture();

    await sendNotificationEmail(mailer, {
      to: "sv@gmail.com",
      title: "<script>alert(1)</script>",
      body: "a & b <img src=x onerror=1>",
      linkUrl: 'https://nexus.udn.vn/x?a="1"&b=2',
    });

    const html = sent[0]?.html ?? "";
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("a &amp; b");
    expect(html).toContain("&quot;1&quot;");
  });

  it("từ chối tiêu đề chứa ký tự xuống dòng và liên kết không phải http/https", async () => {
    const { mailer, sent } = capture();

    await expect(
      sendNotificationEmail(mailer, { to: "a@b.vn", title: "Dong 1\r\nBcc: evil@x.com" }),
    ).rejects.toThrow(/xuống dòng/);
    await expect(
      sendNotificationEmail(mailer, {
        to: "a@b.vn",
        title: "Hợp lệ",
        linkUrl: "javascript:alert(1)",
      }),
    ).rejects.toThrow(/http hoặc https/);
    expect(sent).toHaveLength(0);
  });

  it("để lỗi gửi thư nổi lên cho Outbox thử lại", async () => {
    const mailer: Mailer = {
      send: () => Promise.reject(new Error("SMTP down")),
      close: () => Promise.resolve(),
    };

    await expect(sendNotificationEmail(mailer, { to: "a@b.vn", title: "x" })).rejects.toThrow(
      "SMTP down",
    );
  });
});

// nodemailer 11 từ chối địa chỉ sai trước khi mở kết nối, nên test không cần máy chủ SMTP.
describe("createSmtpMailer từ chối địa chỉ sai định dạng", () => {
  const VALID_FROM = "UD_NEXUS <no-reply@ud-nexus.local>";

  it.each([
    ["hai địa chỉ khác nhau trong một mục", VALID_FROM, "sv@ute.udn.vn <ke-gian@example.net>"],
    ["chữ thừa sau địa chỉ", VALID_FROM, "sv@ute.udn.vn ke-gian@example.net"],
    ["MAIL_FROM không phải email", "khong-hop-le", "sv@ute.udn.vn"],
  ])("%s", async (_name, from, to) => {
    const mailer = createSmtpMailer({
      host: "127.0.0.1",
      port: 1,
      from,
      secure: false,
      auth: undefined,
      dkim: undefined,
    });
    try {
      await expect(mailer.send({ to, subject: "x", text: "x" })).rejects.toMatchObject({
        code: "EENVELOPE",
      });
    } finally {
      await mailer.close();
    }
  });
});
