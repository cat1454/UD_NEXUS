export { readSmtpConfig, type EnvMap, type SmtpAuthConfig, type SmtpConfig } from "./config";
export {
  createSmtpMailer,
  sendSchoolEmailOtp,
  type Mailer,
  type SendMailInput,
  type SendSchoolEmailOtpInput,
} from "./mailer";
