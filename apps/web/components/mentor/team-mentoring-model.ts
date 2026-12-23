// Gọi API-42, API-43, API-44, API-160 và gom dữ liệu cho SC-11 (U09, T-094).
import type {
  AvailableMentorSlots,
  TeamMentorBooking,
  TeamMentorFeedback,
} from "@/lib/mentoring/team-endpoints";
import {
  getTeamSpace,
  isClientApiError,
  requestJson,
  type FetchLike,
  type TeamSpaceData,
} from "@/lib/teams/api-client";

const BOOKINGS_PAGE_SIZE = 100;

export interface TeamMentoringData {
  readonly team: Pick<TeamSpaceData, "name" | "status" | "competition">;
  readonly available: AvailableMentorSlots;
  readonly bookings: readonly TeamMentorBooking[];
  readonly totalBookings: number;
  readonly feedbacks: readonly TeamMentorFeedback[];
  /** Giờ máy chủ lúc tải, để không dựa vào đồng hồ của thiết bị. */
  readonly loadedAt: number;
}

interface RequestOptions {
  readonly signal?: AbortSignal;
  readonly fetchImpl?: FetchLike;
}

export async function loadTeamMentoring(
  teamId: string,
  options: RequestOptions = {},
): Promise<TeamMentoringData> {
  let loadedAt = Date.now();
  const teamPath = `/api/v1/teams/${encodeURIComponent(teamId)}`;
  const team = await getTeamSpace(teamId, {
    ...options,
    onServerDate: (iso) => {
      loadedAt = Date.parse(iso);
    },
  });
  const [available, bookings, feedbacks] = await Promise.all([
    requestJson<AvailableMentorSlots>(
      `/api/v1/competitions/${encodeURIComponent(team.competition.id)}/mentor-slots`,
      options,
    ),
    requestJson<{ data: TeamMentorBooking[]; meta: { total: number } }>(
      `${teamPath}/mentor-bookings?size=${BOOKINGS_PAGE_SIZE}`,
      options,
    ),
    requestJson<TeamMentorFeedback[]>(`${teamPath}/mentor-feedbacks`, options),
  ]);
  return {
    team,
    available,
    bookings: bookings.data,
    totalBookings: bookings.meta.total,
    feedbacks,
    loadedAt,
  };
}

export function bookMentorSlot(
  teamId: string,
  slotId: string,
  options: RequestOptions = {},
): Promise<TeamMentorBooking> {
  return requestJson(`/api/v1/teams/${encodeURIComponent(teamId)}/mentor-bookings`, {
    ...options,
    method: "POST",
    body: { slotId },
  });
}

export function cancelMentorBooking(
  teamId: string,
  bookingId: string,
  options: RequestOptions = {},
): Promise<void> {
  return requestJson(
    `/api/v1/teams/${encodeURIComponent(teamId)}/mentor-bookings/${encodeURIComponent(bookingId)}`,
    { ...options, method: "DELETE" },
  );
}

export interface MentoringProblem {
  readonly message: string;
  readonly hint?: string;
  readonly correlationId?: string | null;
  readonly errorCode?: string;
}

export function toMentoringProblem(error: unknown): MentoringProblem {
  if (isClientApiError(error)) {
    return {
      message: error.message,
      hint: error.hint,
      correlationId: error.correlationId,
      errorCode: error.errorCode,
    };
  }
  return { message: "Đã xảy ra lỗi ngoài dự kiến.", hint: "Tải lại trang rồi thử lại." };
}

type AvailableSlot = AvailableMentorSlots["slots"][number];

export interface MentorSlotGroup {
  readonly mentorId: string;
  readonly mentorName: string;
  readonly slots: readonly AvailableSlot[];
}

/** Gom khung giờ theo Cố vấn, giữ thứ tự thời gian máy chủ trả về. */
export function groupSlotsByMentor(slots: readonly AvailableSlot[]): readonly MentorSlotGroup[] {
  const groups = new Map<string, MentorSlotGroup>();
  for (const slot of slots) {
    const group = groups.get(slot.mentorId);
    groups.set(slot.mentorId, {
      mentorId: slot.mentorId,
      mentorName: slot.mentorName,
      slots: [...(group?.slots ?? []), slot],
    });
  }
  return [...groups.values()];
}

export function canCancelBooking(
  booking: Pick<TeamMentorBooking, "status" | "startsAt">,
  now: number,
): boolean {
  return booking.status === "BOOKED" && Date.parse(booking.startsAt) > now;
}

const TIME_ZONE = "Asia/Ho_Chi_Minh";
const dayFormat = new Intl.DateTimeFormat("vi-VN", {
  timeZone: TIME_ZONE,
  weekday: "long",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("vi-VN", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** Ví dụ "09:00 – 10:00, Thứ Sáu, 25/12/2026"; buổi qua nửa đêm ghi đủ ngày ở hai đầu. */
export function formatSessionTime(startsAt: string, endsAt: string): string {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const startDay = dayFormat.format(start);
  const endDay = dayFormat.format(end);
  return startDay === endDay
    ? `${timeFormat.format(start)} – ${timeFormat.format(end)}, ${startDay}`
    : `${timeFormat.format(start)}, ${startDay} – ${timeFormat.format(end)}, ${endDay}`;
}
