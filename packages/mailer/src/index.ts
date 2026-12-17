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
  type Mailer,
  type SendOrganizerMemberInvitationInput,
  type SendMailInput,
  type SendNotificationEmailInput,
  type SendSchoolEmailOtpInput,
} from "./mailer";
