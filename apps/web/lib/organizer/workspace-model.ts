import type {
  MonitoredTeam,
  OrganizerCompetitionDetail,
  PublicCompetitionExtensionState,
} from "./workspace-api";

export type MonitorGroup = MonitoredTeam["group"];

export const MONITOR_GROUPS: readonly { readonly value: MonitorGroup; readonly label: string }[] = [
  { value: "DRAFT_NOT_SUBMITTED", label: "Đạt điều kiện, chưa nộp bài" },
  { value: "NOT_INTER_SCHOOL", label: "Chưa đạt điều kiện liên trường" },
  { value: "SUBMITTED", label: "Đã nộp hợp lệ" },
];

type NextRoundStatus = "OPEN" | "CLOSED" | "JUDGING" | "DONE";

/** Tên thao tác đưa vòng thi sang trạng thái kế tiếp. */
export const ROUND_ACTION_LABELS: Readonly<Record<NextRoundStatus, string>> = {
  OPEN: "Mở nhận bài",
  CLOSED: "Đóng nhận bài",
  JUDGING: "Bắt đầu chấm",
  DONE: "Kết thúc vòng",
};

const NEXT_ROUND_STATUS: Readonly<Record<string, NextRoundStatus | undefined>> = {
  UPCOMING: "OPEN",
  OPEN: "CLOSED",
  CLOSED: "JUDGING",
  JUDGING: "DONE",
};

export function nextRoundStatus(status: string) {
  return NEXT_ROUND_STATUS[status];
}

export function extensionCountsByRound(state: PublicCompetitionExtensionState) {
  return new Map(state.rounds.map((round) => [round.id, round.extensionCount]));
}

export function mergeExtensionCounts(
  detail: OrganizerCompetitionDetail,
  publicState: PublicCompetitionExtensionState,
): OrganizerCompetitionDetail {
  const counts = extensionCountsByRound(publicState);
  return {
    ...detail,
    rounds: detail.rounds.map((round) => ({
      ...round,
      extensionCount: counts.get(round.id) ?? round.extensionCount,
    })),
  };
}

export function groupLabel(group: MonitorGroup) {
  return MONITOR_GROUPS.find((item) => item.value === group)?.label ?? group;
}

export function formatOrganizerDate(value: string | null, includeTime = true) {
  if (value === null) return "Chưa có";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Chưa có";
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    ...(includeTime ? { timeStyle: "short" as const } : {}),
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}

export function organizerDateTimeLocal(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 16);
}
