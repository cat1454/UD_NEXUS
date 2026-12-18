export {
  readSmtpConfig,
  type DkimConfig,
  type EnvMap,
  type SmtpAuthConfig,
  type SmtpConfig,
} from "./config";
export {
  createSmtpMailer,
  sendNotificationEmail,
  sendSchoolEmailOtp,
  sendOrganizerMemberInvitation,
  sendJudgeInvitation,
  type Mailer,
  type SendOrganizerMemberInvitationInput,
  type SendJudgeInvitationInput,
  type SendMailInput,
  type SendNotificationEmailInput,
  type SendSchoolEmailOtpInput,
} from "./mailer";
