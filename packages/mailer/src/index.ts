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
  sendCompetitionStaffInvitation,
  sendMentorInvitation,
  type Mailer,
  type SendOrganizerMemberInvitationInput,
  type SendCompetitionStaffInvitationInput,
  type SendJudgeInvitationInput,
  type SendMentorInvitationInput,
  type SendMailInput,
  type SendNotificationEmailInput,
  type SendSchoolEmailOtpInput,
} from "./mailer";
