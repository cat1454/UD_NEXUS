// Gọi API rời đội, loại thành viên và chuyển Trưởng nhóm từ trình duyệt (U06, T-117): API-26, API-27.
import { requestJson } from "./api-client";

const teamPath = (teamId: string) => `/api/v1/teams/${encodeURIComponent(teamId)}`;

/** `userId` là chính mình thì rời đội, là người khác thì loại khỏi đội. */
export function removeTeamMember(teamId: string, userId: string): Promise<void> {
  return requestJson(`${teamPath(teamId)}/members/${encodeURIComponent(userId)}`, {
    method: "DELETE",
  });
}

export function transferTeamLeader(
  teamId: string,
  newLeaderUserId: string,
): Promise<{ readonly teamId: string; readonly leaderUserId: string }> {
  return requestJson(`${teamPath(teamId)}/leader-transfer`, {
    method: "POST",
    body: { newLeaderUserId },
  });
}
