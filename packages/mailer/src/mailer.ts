import nodemailer, { type Transporter } from "nodemailer";

import type { SmtpConfig } from "./config";

const CONNECTION_TIMEOUT_MS = 10_000;
const GREETING_TIMEOUT_MS = 10_000;
const SOCKET_TIMEOUT_MS = 15_000;
const POOL_MAX_CONNECTIONS = 5;
const POOL_RATE_DELTA_MS = 1_000;
const POOL_RATE_LIMIT = 10;
const DEFAULT_OTP_EXPIRES_MINUTES = 10;

export interface SendMailInput {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html?: string;
}

export interface Mailer {
  send(input: SendMailInput): Promise<void>;
  close(): Promise<void>;
}

/**
 * Tạo mailer SMTP dùng chung qua nodemailer. Local và CI nối tới Mailpit; staging và production chỉ
 * đổi biến môi trường (T-020, T-044).
 */
export function createSmtpMailer(config: SmtpConfig): Mailer {
  const transport: Transporter = nodemailer.createTransport({
    pool: true,
    maxConnections: POOL_MAX_CONNECTIONS,
    rateDelta: POOL_RATE_DELTA_MS,
    rateLimit: POOL_RATE_LIMIT,
    host: config.host,
    port: config.port,
    secure: config.secure,
    ...(config.auth === undefined ? {} : { auth: config.auth }),
    ...(config.dkim === undefined ? {} : { dkim: config.dkim }),
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    greetingTimeout: GREETING_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
  });

  return {
    async send(input) {
      await transport.sendMail({
        from: config.from,
        to: input.to,
        subject: input.subject,
        text: input.text,
        ...(input.html === undefined ? {} : { html: input.html }),
      });
    },
    close() {
      transport.close();
      return Promise.resolve();
    },
  };
}

export interface SendSchoolEmailOtpInput {
  readonly to: string;
  readonly code: string;
  readonly universityName?: string;
  readonly expiresMinutes?: number;
}

/** Gửi thư chứa mã OTP 6 số xác minh email trường Đại học Đà Nẵng (ADR-15). */
export async function sendSchoolEmailOtp(
  mailer: Mailer,
  input: SendSchoolEmailOtpInput,
): Promise<void> {
  const minutes = input.expiresMinutes ?? DEFAULT_OTP_EXPIRES_MINUTES;
  const schoolLine =
    input.universityName === undefined ? "trường thành viên Đại học Đà Nẵng" : input.universityName;
  const subject = "[UD_NEXUS] Mã xác minh email trường Đại học Đà Nẵng";
  const text = [
    "Xin chào,",
    "",
    `Bạn đang xác minh địa chỉ email ${schoolLine} trên hệ thống UD_NEXUS.`,
    `Mã OTP 6 số của bạn là: ${input.code}`,
    "",
    `Mã có hiệu lực trong ${minutes} phút và sẽ bị hủy nếu nhập sai quá 5 lần.`,
    "Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email.",
  ].join("\n");

  const html = [
    '<div style="font-family:sans-serif;line-height:1.6;color:#111827">',
    "  <p>Xin chào,</p>",
    `  <p>Bạn đang xác minh địa chỉ email <strong>${escapeHtml(schoolLine)}</strong> trên hệ thống UD_NEXUS.</p>`,
    '  <p style="font-size:24px;font-weight:700;letter-spacing:4px;margin:16px 0">',
    `    ${escapeHtml(input.code)}`,
    "  </p>",
    `  <p>Mã có hiệu lực trong <strong>${minutes} phút</strong> và sẽ bị hủy nếu nhập sai quá 5 lần.</p>`,
    "  <p>Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email.</p>",
    "</div>",
  ].join("\n");

  await mailer.send({ to: input.to, subject, text, html });
}

export interface SendOrganizerMemberInvitationInput {
  readonly to: string;
  readonly unitName: string;
  readonly acceptUrl: string;
}

export async function sendOrganizerMemberInvitation(
  mailer: Mailer,
  input: SendOrganizerMemberInvitationInput,
): Promise<void> {
  const subject = "[UD_NEXUS] Lời mời tham gia Ban tổ chức";
  const text = [
    "Xin chào,",
    "",
    `Bạn được mời tham gia Ban tổ chức của đơn vị ${input.unitName}.`,
    "Đăng nhập bằng đúng địa chỉ email nhận thư để chấp nhận lời mời; đường dẫn có hiệu lực trong 7 ngày.",
    input.acceptUrl,
    "",
    "Nếu bạn không mong đợi lời mời này, hãy bỏ qua email.",
  ].join("\n");
  const html = [
    '<div style="font-family:sans-serif;line-height:1.6;color:#111827">',
    "  <p>Xin chào,</p>",
    `  <p>Bạn được mời tham gia Ban tổ chức của đơn vị <strong>${escapeHtml(input.unitName)}</strong>.</p>`,
    "  <p>Đăng nhập bằng đúng địa chỉ email nhận thư để chấp nhận lời mời; đường dẫn có hiệu lực trong 7 ngày.</p>",
    `  <p><a href="${escapeHtml(input.acceptUrl)}">Xem và chấp nhận lời mời</a></p>`,
    "  <p>Nếu bạn không mong đợi lời mời này, hãy bỏ qua email.</p>",
    "</div>",
  ].join("\n");
  await mailer.send({ to: input.to, subject, text, html });
}

export interface SendJudgeInvitationInput {
  readonly to: string;
  readonly competitionTitle: string;
  readonly acceptUrl: string;
}

export async function sendJudgeInvitation(
  mailer: Mailer,
  input: SendJudgeInvitationInput,
): Promise<void> {
  const subject = "[UD_NEXUS] Lời mời tham gia Hội đồng chấm";
  const text = [
    "Xin chào,",
    "",
    `Bạn được mời làm giám khảo cuộc thi ${input.competitionTitle}.`,
    "Đăng nhập bằng đúng địa chỉ email nhận thư để chấp nhận lời mời; đường dẫn có hiệu lực trong 7 ngày.",
    input.acceptUrl,
    "",
    "Nếu bạn không mong đợi lời mời này, hãy bỏ qua email.",
  ].join("\n");
  const html = [
    '<div style="font-family:sans-serif;line-height:1.6;color:#111827">',
    "  <p>Xin chào,</p>",
    `  <p>Bạn được mời làm giám khảo cuộc thi <strong>${escapeHtml(input.competitionTitle)}</strong>.</p>`,
    "  <p>Đăng nhập bằng đúng địa chỉ email nhận thư để chấp nhận lời mời; đường dẫn có hiệu lực trong 7 ngày.</p>",
    `  <p><a href="${escapeHtml(input.acceptUrl)}">Xem và chấp nhận lời mời</a></p>`,
    "  <p>Nếu bạn không mong đợi lời mời này, hãy bỏ qua email.</p>",
    "</div>",
  ].join("\n");
  await mailer.send({ to: input.to, subject, text, html });
}

export interface SendMentorInvitationInput {
  readonly to: string;
  readonly competitionTitle: string;
  readonly acceptUrl: string;
}

export async function sendMentorInvitation(
  mailer: Mailer,
  input: SendMentorInvitationInput,
): Promise<void> {
  const subject = "[UD_NEXUS] Lời mời tham gia cố vấn chuyên môn";
  const text = [
    "Xin chào,",
    "",
    `Bạn được mời làm cố vấn chuyên môn cuộc thi ${input.competitionTitle}.`,
    "Đăng nhập bằng đúng địa chỉ email nhận thư để chấp nhận lời mời; đường dẫn có hiệu lực trong 7 ngày.",
    input.acceptUrl,
    "",
    "Nếu bạn không mong đợi lời mời này, hãy bỏ qua email.",
  ].join("\n");
  const html = [
    '<div style="font-family:sans-serif;line-height:1.6;color:#111827">',
    "  <p>Xin chào,</p>",
    `  <p>Bạn được mời làm cố vấn chuyên môn cuộc thi <strong>${escapeHtml(input.competitionTitle)}</strong>.</p>`,
    "  <p>Đăng nhập bằng đúng địa chỉ email nhận thư để chấp nhận lời mời; đường dẫn có hiệu lực trong 7 ngày.</p>",
    `  <p><a href="${escapeHtml(input.acceptUrl)}">Xem và chấp nhận lời mời</a></p>`,
    "  <p>Nếu bạn không mong đợi lời mời này, hãy bỏ qua email.</p>",
    "</div>",
  ].join("\n");
  await mailer.send({ to: input.to, subject, text, html });
}

export interface SendCompetitionStaffInvitationInput {
  readonly to: string;
  readonly competitionTitle: string;
  readonly acceptUrl: string;
}

export async function sendCompetitionStaffInvitation(
  mailer: Mailer,
  input: SendCompetitionStaffInvitationInput,
): Promise<void> {
  const subject = "[UD_NEXUS] Lời mời tham gia Ban tổ chức cuộc thi";
  const text = [
    "Xin chào,",
    "",
    `Bạn được mời tham gia Ban tổ chức cuộc thi ${input.competitionTitle}.`,
    "Đăng nhập bằng đúng địa chỉ email nhận thư để chấp nhận lời mời; đường dẫn có hiệu lực trong 7 ngày.",
    input.acceptUrl,
    "",
    "Nếu bạn không mong đợi lời mời này, hãy bỏ qua email.",
  ].join("\n");
  const html = [
    '<div style="font-family:sans-serif;line-height:1.6;color:#111827">',
    "  <p>Xin chào,</p>",
    `  <p>Bạn được mời tham gia Ban tổ chức cuộc thi <strong>${escapeHtml(input.competitionTitle)}</strong>.</p>`,
    "  <p>Đăng nhập bằng đúng địa chỉ email nhận thư để chấp nhận lời mời; đường dẫn có hiệu lực trong 7 ngày.</p>",
    `  <p><a href="${escapeHtml(input.acceptUrl)}">Xem và chấp nhận lời mời</a></p>`,
    "  <p>Nếu bạn không mong đợi lời mời này, hãy bỏ qua email.</p>",
    "</div>",
  ].join("\n");
  await mailer.send({ to: input.to, subject, text, html });
}

export interface SendNotificationEmailInput {
  readonly to: string;
  readonly title: string;
  readonly body?: string | undefined;
  /** Địa chỉ tuyệt đối để người nhận mở thông báo trong ứng dụng. */
  readonly linkUrl?: string | undefined;
}

/**
 * Gửi thư thông báo (U12, T-044). Tiêu đề thư là tiêu đề thông báo; thân thư chỉ có nội dung phía gọi
 * truyền vào (không đính mã OTP hay token) và liên kết mở ứng dụng.
 */
export async function sendNotificationEmail(
  mailer: Mailer,
  input: SendNotificationEmailInput,
): Promise<void> {
  if (/[\r\n]/.test(input.title)) {
    throw new Error("Tiêu đề thư thông báo không được chứa ký tự xuống dòng.");
  }
  const safeLinkUrl = sanitizeNotificationLinkUrl(input.linkUrl);
  const subject = `[UD_NEXUS] ${input.title}`;
  const textLines = [
    "Xin chào,",
    "",
    input.title,
    ...(input.body === undefined ? [] : ["", input.body]),
    ...(safeLinkUrl === undefined ? [] : ["", `Xem chi tiết: ${safeLinkUrl}`]),
    "",
    "Bạn nhận thư này vì đã bật kênh email cho nhóm thông báo này. Có thể tắt trong Cài đặt thông báo trên UD_NEXUS.",
  ];
  const htmlLines = [
    '<div style="font-family:sans-serif;line-height:1.6;color:#111827">',
    "  <p>Xin chào,</p>",
    `  <p><strong>${escapeHtml(input.title)}</strong></p>`,
    ...(input.body === undefined
      ? []
      : [`  <p style="white-space:pre-line">${escapeHtml(input.body)}</p>`]),
    ...(safeLinkUrl === undefined
      ? []
      : [`  <p><a href="${escapeHtml(safeLinkUrl)}">Xem chi tiết</a></p>`]),
    '  <p style="color:#6b7280;font-size:13px">Bạn nhận thư này vì đã bật kênh email cho nhóm thông báo này. Có thể tắt trong Cài đặt thông báo trên UD_NEXUS.</p>',
    "</div>",
  ];

  await mailer.send({
    to: input.to,
    subject,
    text: textLines.join("\n"),
    html: htmlLines.join("\n"),
  });
}

function sanitizeNotificationLinkUrl(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Đường dẫn trong thư thông báo không hợp lệ.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Đường dẫn trong thư thông báo chỉ hỗ trợ giao thức http hoặc https.");
  }
  return raw;
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
