// Gọi API cấu hình cố vấn của Ban tổ chức từ trình duyệt (SC-27, B06): API-94, API-95, API-168, API-169.
import { requestJson } from "@/lib/teams/api-client";

export interface CompetitionMentorItem {
  readonly invitationId: string;
  readonly mentorId: string | null;
  readonly name: string | null;
  readonly invitationStatus: "PENDING" | "ACCEPTED" | "REVOKED" | "EXPIRED";
  readonly upcomingBookingCount: number;
}

export interface RoundMentoringConfig {
  readonly roundId: string;
  readonly mentoringEnabled: boolean;
  readonly maxSessionsPerTeam: number | null;
}

const competitionPath = (competitionId: string) =>
  `/api/v1/organizer/competitions/${encodeURIComponent(competitionId)}`;

export function listCompetitionMentors(
  competitionId: string,
): Promise<readonly CompetitionMentorItem[]> {
  return requestJson(`${competitionPath(competitionId)}/mentors`);
}

export function inviteMentors(
  competitionId: string,
  emails: readonly string[],
): Promise<{ readonly invitations: readonly { readonly invitationId: string }[] }> {
  return requestJson(`${competitionPath(competitionId)}/mentor-invitations`, {
    method: "POST",
    body: { emails },
  });
}

/** Thu hồi lời mời đang chờ hoặc rút Cố vấn đã nhận lời. */
export function revokeMentorInvitation(
  competitionId: string,
  invitationId: string,
  reason: string,
): Promise<unknown> {
  return requestJson(
    `${competitionPath(competitionId)}/invitations/${encodeURIComponent(invitationId)}/revoke`,
    { method: "POST", body: { reason } },
  );
}

/** `maxSessionsPerTeam` là `null` thì tắt cố vấn ở vòng. */
export function configureRoundMentoring(
  roundId: string,
  maxSessionsPerTeam: number | null,
): Promise<RoundMentoringConfig> {
  return requestJson(`/api/v1/organizer/rounds/${encodeURIComponent(roundId)}/mentoring`, {
    method: "PATCH",
    body: maxSessionsPerTeam === null ? { enabled: false } : { enabled: true, maxSessionsPerTeam },
  });
}
