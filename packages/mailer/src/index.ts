export { readSmtpConfig, type EnvMap, type SmtpAuthConfig, type SmtpConfig } from "./config";
export {
  createSmtpMailer,
  sendSchoolEmailOtp,
  sendOrganizerMemberInvitation,
  type Mailer,
  type SendOrganizerMemberInvitationInput,
  type SendMailInput,
  type SendSchoolEmailOtpInput,
} from "./mailer";
