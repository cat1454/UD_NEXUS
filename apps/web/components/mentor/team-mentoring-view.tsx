"use client";
// SC-11 (T-094): đội xem khung giờ trống theo Cố vấn, đặt hoặc hủy lịch và đọc góp ý. Quyền và hạn mức
// do API quyết định; sau mỗi lần ghi, kể cả khi lỗi, trang tải lại vì đội khác có thể vừa đặt khung giờ.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { safeProductUrl } from "@/components/results/outcome-logic";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  LoadingSkeleton,
  NotFoundState,
  StatusBadge,
} from "@/components/ui";
import type {
  AvailableMentorSlots,
  TeamMentorBooking,
  TeamMentorFeedback,
} from "@/lib/mentoring/team-endpoints";
import { isClientApiError } from "@/lib/teams/api-client";

import {
  bookMentorSlot,
  canCancelBooking,
  cancelMentorBooking,
  formatSessionTime,
  groupSlotsByMentor,
  loadTeamMentoring,
  toMentoringProblem,
  type MentoringProblem,
  type TeamMentoringData,
} from "./team-mentoring-model";

const SECTION = "flex flex-col gap-4 rounded-md border border-border bg-surface p-4 shadow-sm";
const ROW = "flex flex-col gap-3 border-t border-border pt-3 first:border-t-0 first:pt-0";

export function MentorQuotaList({ rounds }: Pick<AvailableMentorSlots, "rounds">) {
  return (
    <ul className="flex flex-col gap-2">
      {rounds.map((round) => (
        <li key={round.roundId} className="text-text">
          <span className="font-medium">{round.roundName}:</span> còn{" "}
          <strong className="tabular-nums">
            {round.remainingSessions}/{round.maxSessions}
          </strong>{" "}
          buổi
          {round.remainingSessions === 0 && (
            <p className="mt-1 text-muted">
              Đội đã dùng hết số buổi cố vấn của vòng này. Hủy một lịch chưa diễn ra để đặt giờ
              khác.
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

export function AvailableSlotList({
  available,
  bookingSlotId,
  onBook,
}: {
  readonly available: AvailableMentorSlots;
  readonly bookingSlotId: string | null;
  readonly onBook: (slotId: string) => void;
}) {
  if (available.slots.length === 0) {
    return (
      <EmptyState
        title="Chưa có khung giờ"
        description={
          available.rounds.length === 0
            ? "Hiện không có vòng thi nào mở đặt lịch cố vấn cho đội."
            : "Cố vấn chưa mở thêm khung giờ. Quay lại sau để xem lịch mới."
        }
      />
    );
  }
  const quotaByRound = new Map(available.rounds.map((round) => [round.roundId, round]));
  return (
    <div className="flex flex-col gap-5">
      {groupSlotsByMentor(available.slots).map((group) => (
        <div key={group.mentorId} className="flex flex-col gap-3">
          <h3 className="text-lg text-text">{group.mentorName}</h3>
          <ul className="flex flex-col gap-3">
            {group.slots.map((slot) => {
              const quota = quotaByRound.get(slot.roundId);
              const time = formatSessionTime(slot.startsAt, slot.endsAt);
              return (
                <li
                  key={slot.slotId}
                  className={`${ROW} sm:flex-row sm:items-center sm:justify-between`}
                >
                  <div>
                    <p className="font-medium text-text tabular-nums">{time}</p>
                    {quota !== undefined && <p className="text-sm text-muted">{quota.roundName}</p>}
                  </div>
                  {quota === undefined || quota.remainingSessions === 0 ? (
                    <p className="text-sm text-muted">Đội đã hết lượt đặt của vòng</p>
                  ) : (
                    <Button
                      type="button"
                      aria-label={`Đặt lịch ${time} với ${group.mentorName}`}
                      loading={bookingSlotId === slot.slotId}
                      onClick={() => onBook(slot.slotId)}
                    >
                      Đặt lịch
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function SessionLocation({ location }: { readonly location: string }) {
  const url = safeProductUrl(location);
  return (
    <p className="text-sm break-words text-muted">
      Địa điểm:{" "}
      {url === null ? (
        location
      ) : (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all text-primary underline underline-offset-4"
        >
          {location}
        </a>
      )}
    </p>
  );
}

export function TeamBookingList({
  bookings,
  now,
  onCancel,
}: {
  readonly bookings: readonly TeamMentorBooking[];
  readonly now: number;
  readonly onCancel: (booking: TeamMentorBooking) => void;
}) {
  if (bookings.length === 0) return <p className="text-muted">Đội chưa đặt lịch cố vấn nào.</p>;
  return (
    <ul className="flex flex-col gap-3">
      {bookings.map((booking) => {
        const time = formatSessionTime(booking.startsAt, booking.endsAt);
        return (
          <li key={booking.bookingId} className={ROW}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="font-medium text-text tabular-nums">{time}</p>
              <StatusBadge status={booking.status} />
            </div>
            <p className="text-sm text-muted">
              {booking.mentorName} · {booking.roundName}
            </p>
            {booking.location !== null && <SessionLocation location={booking.location} />}
            {canCancelBooking(booking, now) && (
              <div>
                <Button
                  type="button"
                  variant="danger-outline"
                  aria-label={`Hủy lịch ${time} với ${booking.mentorName}`}
                  onClick={() => onCancel(booking)}
                >
                  Hủy lịch
                </Button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function TeamFeedbackList({
  feedbacks,
}: {
  readonly feedbacks: readonly TeamMentorFeedback[];
}) {
  if (feedbacks.length === 0) {
    return (
      <p className="text-muted">Góp ý xuất hiện ở đây sau khi Cố vấn ghi biên bản buổi hẹn.</p>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {feedbacks.map((feedback) => (
        <li key={feedback.feedbackId} className={ROW}>
          <div>
            <p className="font-medium text-text">{feedback.mentorName}</p>
            <p className="text-sm text-muted tabular-nums">
              {feedback.roundName} · {formatSessionTime(feedback.startsAt, feedback.endsAt)}
            </p>
          </div>
          <p className="break-words whitespace-pre-wrap text-text">{feedback.content}</p>
        </li>
      ))}
    </ul>
  );
}

export function TeamMentoringView({ teamId }: { readonly teamId: string }) {
  const [data, setData] = useState<TeamMentoringData | null>(null);
  const [isNotFound, setIsNotFound] = useState(false);
  const [loadProblem, setLoadProblem] = useState<MentoringProblem | null>(null);
  const [actionProblem, setActionProblem] = useState<MentoringProblem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isReloading, setIsReloading] = useState(false);
  const [bookingSlotId, setBookingSlotId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<TeamMentorBooking | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const isBusyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const next = await loadTeamMentoring(teamId, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setData(next);
      setLoadProblem(null);
      setIsNotFound(false);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (isClientApiError(error) && error.statusCode === 404) setIsNotFound(true);
      else setLoadProblem(toMentoringProblem(error));
    }
  }, [teamId]);

  useEffect(() => {
    void Promise.resolve().then(load);
    return () => abortRef.current?.abort();
  }, [load]);

  async function retry() {
    setIsReloading(true);
    await load();
    setIsReloading(false);
  }

  async function runAction(action: () => Promise<unknown>, successNotice: string) {
    if (isBusyRef.current) return;
    isBusyRef.current = true;
    setActionProblem(null);
    setNotice(null);
    try {
      await action();
      setNotice(successNotice);
    } catch (error) {
      setActionProblem(toMentoringProblem(error));
    }
    await load();
    isBusyRef.current = false;
  }

  async function book(slotId: string) {
    if (isBusyRef.current) return;
    setBookingSlotId(slotId);
    await runAction(
      () => bookMentorSlot(teamId, slotId),
      "Đã đặt lịch. Cả đội và Cố vấn sẽ nhận thông báo.",
    );
    setBookingSlotId(null);
  }

  async function confirmCancel() {
    if (cancelTarget === null) return;
    setIsCancelling(true);
    await runAction(
      () => cancelMentorBooking(teamId, cancelTarget.bookingId),
      "Đã hủy lịch và trả lại một lượt đặt.",
    );
    setIsCancelling(false);
    setCancelTarget(null);
  }

  if (isNotFound)
    return <NotFoundState headingLevel={1} backHref="/teams" backLabel="Đội của tôi" />;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <Link
          href={{ pathname: `/teams/${teamId}` }}
          className="inline-flex min-h-touch items-center gap-1.5 self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          <span aria-hidden="true">←</span> Không gian đội
        </Link>
        <h1 className="text-2xl font-semibold text-text">Lịch cố vấn và góp ý</h1>
        {data !== null && (
          <p className="text-muted">
            {data.team.name} · {data.team.competition.title}
          </p>
        )}
      </header>

      {loadProblem !== null && (
        <ErrorAlert
          title="Chưa tải được lịch cố vấn"
          message={loadProblem.message}
          hint={loadProblem.hint}
          correlationId={loadProblem.correlationId}
          onRetry={() => void retry()}
          retrying={isReloading}
        />
      )}
      {actionProblem !== null && (
        <ErrorAlert
          message={actionProblem.message}
          hint={actionProblem.hint}
          correlationId={actionProblem.correlationId}
        />
      )}
      <div role="status" aria-live="polite">
        {notice !== null && (
          <p className="rounded-md border border-success/30 bg-success-subtle px-4 py-3 text-text">
            {notice}
          </p>
        )}
      </div>

      {data === null && loadProblem === null && (
        <LoadingSkeleton variant="card" count={2} label="Đang tải lịch cố vấn" />
      )}
      {data !== null && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <section aria-labelledby="mentor-slots-heading" className={SECTION}>
            <h2 id="mentor-slots-heading" className="text-xl text-text">
              Khung giờ còn trống
            </h2>
            {data.available.rounds.length > 0 && <MentorQuotaList rounds={data.available.rounds} />}
            <AvailableSlotList
              available={data.available}
              bookingSlotId={bookingSlotId}
              onBook={(slotId) => void book(slotId)}
            />
            <p className="text-sm text-muted">
              Giờ Việt Nam (GMT+7). Địa điểm hoặc liên kết họp hiện sau khi đặt lịch.
            </p>
          </section>
          <div className="flex flex-col gap-6">
            <section aria-labelledby="mentor-bookings-heading" className={SECTION}>
              <h2 id="mentor-bookings-heading" className="text-xl text-text">
                Lịch hẹn của đội
              </h2>
              <TeamBookingList
                bookings={data.bookings}
                now={data.loadedAt}
                onCancel={setCancelTarget}
              />
              {data.totalBookings > data.bookings.length && (
                <p className="text-sm text-muted">
                  Đang hiện {data.bookings.length}/{data.totalBookings} lịch gần nhất.
                </p>
              )}
            </section>
            <section aria-labelledby="mentor-feedbacks-heading" className={SECTION}>
              <h2 id="mentor-feedbacks-heading" className="text-xl text-text">
                Góp ý cố vấn
              </h2>
              <TeamFeedbackList feedbacks={data.feedbacks} />
            </section>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={cancelTarget !== null}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => void confirmCancel()}
        title="Hủy lịch cố vấn?"
        description={
          cancelTarget === null
            ? ""
            : `Buổi ${formatSessionTime(cancelTarget.startsAt, cancelTarget.endsAt)} với ${cancelTarget.mentorName}. Khung giờ sẽ mở lại cho đội khác.`
        }
        confirmLabel="Hủy lịch hẹn"
        cancelLabel="Giữ lịch"
        confirmVariant="danger"
        loading={isCancelling}
      />
    </div>
  );
}
