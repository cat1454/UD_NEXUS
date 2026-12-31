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

type RoundGate = Pick<
  OrganizerCompetitionDetail["rounds"][number],
  "seq" | "status" | "opensAt" | "deadlineAt" | "resultsPublishedAt"
>;

/**
 * Lý do máy chủ chắc chắn từ chối bước kế tiếp của vòng (API-87), để khóa nút trước khi bấm. Điều kiện
 * chỉ máy chủ biết (liên kết, tệp, giám khảo) vẫn báo sau khi bấm.
 */
export function roundActionBlockedReason(
  competition: { readonly status: string; readonly rounds: readonly RoundGate[] },
  round: RoundGate,
  nowMs: number,
): string | undefined {
  switch (nextRoundStatus(round.status)) {
    case "OPEN": {
      if (competition.status !== "PUBLISHED") return "Cuộc thi chưa phát hành.";
      const previous = competition.rounds.find((item) => item.seq === round.seq - 1);
      if (previous && (previous.status !== "DONE" || previous.resultsPublishedAt === null)) {
        return `Vòng ${previous.seq} chưa kết thúc.`;
      }
      return nowMs < Date.parse(round.opensAt)
        ? `Mở được từ ${formatOrganizerDate(round.opensAt)}.`
        : undefined;
    }
    case "CLOSED":
      return nowMs < Date.parse(round.deadlineAt)
        ? `Đóng được sau hạn nộp ${formatOrganizerDate(round.deadlineAt)}.`
        : undefined;
    case "DONE":
      return round.resultsPublishedAt === null
        ? "Công bố kết quả ở mục Kết quả vòng trước."
        : undefined;
    default:
      return undefined;
  }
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

/** Ngày (giờ Việt Nam) của các phiên chính sắp tới, dùng cho ô chọn ngày. */
export function upcomingDropDates(
  schedule: OrganizerCompetitionDetail["dropSchedule"],
  nowMs: number,
): readonly string[] {
  return schedule
    .filter(({ batch, startsAt }) => batch === 0 && Date.parse(startsAt) > nowMs)
    .map(({ startsAt }) => organizerDateTimeLocal(startsAt).slice(0, 10));
}

/** Đổi các ngày đã chọn thành lịch gửi API-84: 20:00 giờ Việt Nam, xếp tăng dần, bỏ ngày trùng. */
export function dropScheduleBody(dates: readonly string[]) {
  return {
    dropSchedule: [...new Set(dates)]
      .toSorted()
      .map((date) => ({ startsAt: new Date(`${date}T20:00:00+07:00`).toISOString() })),
  };
}

/** Mô tả thẻ thể lệ theo trạng thái cuộc thi; API-85 không cho phát hành khi thiếu thể lệ. */
export function rulesFileText(
  competition: Pick<OrganizerCompetitionDetail, "status" | "rulesFileUploaded">,
): string {
  if (competition.status !== "DRAFT") {
    return competition.rulesFileUploaded
      ? "Đã có tệp thể lệ."
      : "Cuộc thi này đã phát hành khi chưa có thể lệ.";
  }
  return competition.rulesFileUploaded
    ? "Đã có tệp thể lệ. Bạn thay được tệp khác cho tới khi phát hành."
    : "Bắt buộc có trước khi phát hành. Tệp PDF, tối đa 20 MB.";
}

export interface SessionDay {
  /** Ngày kèm năm, ví dụ "5 thg 1, 2027". */
  readonly date: string;
  readonly times: readonly string[];
}

/** Gom các phiên cùng ngày (giờ Việt Nam), giữ thứ tự của lịch. */
export function sessionsByDay(
  sessions: readonly { readonly startsAt: string }[],
): readonly SessionDay[] {
  const days = new Map<string, string[]>();
  for (const { startsAt } of sessions) {
    const date = formatOrganizerDate(startsAt, false);
    const time = organizerDateTimeLocal(startsAt).slice(11, 16);
    days.set(date, [...(days.get(date) ?? []), time]);
  }
  return [...days].map(([date, times]) => ({ date, times }));
}
