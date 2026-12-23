"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import {
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ActionError,
  networkActionError,
  ErrorAlert,
  LoadingSkeleton,
  StatusBadge,
  TextField,
} from "@/components/ui";
import { supportReference } from "@/lib/support-reference";

export interface MentorCompetitionOption {
  readonly id: string;
  readonly title: string;
  readonly rounds: readonly { readonly id: string; readonly name: string }[];
}

export interface MentorSlotItem {
  readonly id: string;
  readonly competitionId: string;
  readonly competitionTitle: string;
  readonly roundId: string | null;
  readonly roundName: string | null;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly location: string | null;
  readonly isCancelled: boolean;
  readonly hasBooking: boolean;
  readonly activeBooking: {
    readonly id: string;
    readonly teamId: string;
    readonly teamName: string;
    readonly status: "BOOKED" | "DONE" | "CANCELLED";
  } | null;
}

export interface MentorBookingItem {
  readonly bookingId: string;
  readonly slotId: string;
  readonly competitionId: string;
  readonly competitionTitle: string;
  readonly roundId: string;
  readonly roundName: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly location: string | null;
  readonly status: "BOOKED" | "DONE" | "CANCELLED";
  readonly createdAt: string;
  readonly feedback: {
    readonly id: string;
    readonly content: string;
    readonly createdAt: string;
  } | null;
}

interface ApiErrorState {
  readonly message: string;
  readonly hint?: string;
  readonly correlationId?: string | null;
  readonly errorCode?: string;
}

interface ApiErrorBody {
  readonly errorCode?: string;
  readonly message?: string;
  readonly hint?: string;
  readonly correlationId?: string;
}

async function fetchCsrfToken(): Promise<string> {
  const res = await fetch("/api/v1/auth/session", { credentials: "include" });
  if (!res.ok) return "";
  const data = (await res.json()) as { csrfToken?: unknown };
  return typeof data.csrfToken === "string" ? data.csrfToken : "";
}

async function parseApiError(res: Response, fallbackMessage: string): Promise<ApiErrorState> {
  const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
  return {
    message: body?.message ?? fallbackMessage,
    hint: body?.hint,
    errorCode: body?.errorCode,
    correlationId: supportReference(body, res.status, res.headers.get("x-correlation-id")),
  };
}

/** Lỗi tải dữ liệu luôn nằm tại chỗ vì trang chưa có gì để xem. */
function asLoadError(error: ApiErrorState): ApiErrorState {
  return { ...error, errorCode: undefined };
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}

function toDatetimeLocalValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  // Format explicitly in Asia/Ho_Chi_Minh (UTC+7) to match display and parsing.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

function parseLocalDateTimeIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Interpret naive datetime-local input as Asia/Ho_Chi_Minh (+07:00).
  const date = new Date(`${trimmed}+07:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function defaultSlotWindow(): { startsAt: string; endsAt: string } {
  const start = new Date();
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 2);
  const end = new Date(start.getTime() + 60 * 60_000);
  return {
    startsAt: toDatetimeLocalValue(start.toISOString()),
    endsAt: toDatetimeLocalValue(end.toISOString()),
  };
}

export function MentorSlotsView({
  competitions,
}: {
  readonly competitions: readonly MentorCompetitionOption[];
}) {
  const [competitionId, setCompetitionId] = useState(competitions[0]?.id ?? "");
  const [slots, setSlots] = useState<MentorSlotItem[]>([]);
  const [bookings, setBookings] = useState<MentorBookingItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiErrorState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const initialWindow = defaultSlotWindow();
  const [roundId, setRoundId] = useState("");
  const [startsAt, setStartsAt] = useState(initialWindow.startsAt);
  const [endsAt, setEndsAt] = useState(initialWindow.endsAt);
  const [location, setLocation] = useState("");
  const [creating, setCreating] = useState(false);

  const [editingSlot, setEditingSlot] = useState<MentorSlotItem | null>(null);
  const [editStartsAt, setEditStartsAt] = useState("");
  const [editEndsAt, setEditEndsAt] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const [deletingSlot, setDeletingSlot] = useState<MentorSlotItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const selectedCompetition = competitions.find((c) => c.id === competitionId) ?? null;
  const selectedCompetitionRef = useRef(competitionId);
  const loadSeqRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    selectedCompetitionRef.current = competitionId;
  }, [competitionId]);

  const loadData = useCallback(async (compId: string) => {
    if (!compId) return;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    const seq = ++loadSeqRef.current;

    setLoading(true);
    setError(null);
    setSlots([]);
    setBookings([]);
    try {
      const [slotsRes, bookingsRes] = await Promise.all([
        fetch(`/api/v1/mentor/slots?competitionId=${encodeURIComponent(compId)}`, {
          credentials: "include",
          signal: controller.signal,
        }),
        fetch(`/api/v1/mentor/bookings?competitionId=${encodeURIComponent(compId)}`, {
          credentials: "include",
          signal: controller.signal,
        }),
      ]);
      if (seq !== loadSeqRef.current) return;
      if (!slotsRes.ok) {
        setError(asLoadError(await parseApiError(slotsRes, "Không thể tải danh sách khung giờ.")));
        return;
      }
      if (!bookingsRes.ok) {
        setError(
          asLoadError(await parseApiError(bookingsRes, "Không thể tải danh sách lịch hẹn.")),
        );
        return;
      }
      const [nextSlots, nextBookings] = await Promise.all([
        slotsRes.json() as Promise<MentorSlotItem[]>,
        bookingsRes.json() as Promise<MentorBookingItem[]>,
      ]);
      if (seq !== loadSeqRef.current) return;
      setSlots(nextSlots);
      setBookings(nextBookings);
    } catch (err) {
      if (controller.signal.aborted || seq !== loadSeqRef.current) return;
      setError({
        message: err instanceof Error ? err.message : "Đã xảy ra lỗi khi tải dữ liệu.",
      });
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadData(competitionId);
    });
    return () => {
      active = false;
      loadAbortRef.current?.abort();
    };
  }, [competitionId, loadData]);

  if (competitions.length === 0) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8">
        <h1 className="mb-4 text-2xl font-semibold text-text">Khung giờ cố vấn</h1>
        <EmptyState
          title="Chưa có cuộc thi nào đang cố vấn"
          description="Bạn cần chấp nhận lời mời làm Cố vấn chuyên môn của một cuộc thi trước khi tạo khung giờ."
        />
      </div>
    );
  }

  async function handleCreateSlot(e: FormEvent) {
    e.preventDefault();
    if (!competitionId) return;
    setError(null);
    setNotice(null);

    const startsAtIso = parseLocalDateTimeIso(startsAt);
    const endsAtIso = parseLocalDateTimeIso(endsAt);
    if (!startsAtIso || !endsAtIso) {
      setError({
        message: "Thời gian bắt đầu hoặc kết thúc không hợp lệ.",
        hint: "Vui lòng chọn lại ngày và giờ hợp lệ.",
      });
      return;
    }
    if (new Date(endsAtIso).getTime() <= new Date(startsAtIso).getTime()) {
      setError({
        message: "Thời gian kết thúc phải sau thời gian bắt đầu.",
        hint: "Điều chỉnh lại khung giờ trước khi lưu.",
      });
      return;
    }

    const targetCompetitionId = competitionId;
    setCreating(true);
    try {
      const csrfToken = await fetchCsrfToken();
      const res = await fetch("/api/v1/mentor/slots", {
        method: "POST",
        credentials: "include",
        headers: {
          "content-type": "application/json",
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          competitionId: targetCompetitionId,
          roundId: roundId || null,
          startsAt: startsAtIso,
          endsAt: endsAtIso,
          location: location.trim() || null,
        }),
      });
      if (!res.ok) {
        if (selectedCompetitionRef.current === targetCompetitionId) {
          setError(await parseApiError(res, "Không thể tạo khung giờ cố vấn."));
        }
        return;
      }
      if (selectedCompetitionRef.current !== targetCompetitionId) return;
      setNotice("Đã tạo khung giờ cố vấn thành công.");
      setLocation("");
      await loadData(targetCompetitionId);
    } catch (err) {
      if (selectedCompetitionRef.current === targetCompetitionId) {
        setError(
          networkActionError(err) ?? {
            message: err instanceof Error ? err.message : "Không thể tạo khung giờ cố vấn.",
          },
        );
      }
    } finally {
      setCreating(false);
    }
  }

  function openEditDialog(slot: MentorSlotItem) {
    setEditingSlot(slot);
    setEditStartsAt(toDatetimeLocalValue(slot.startsAt));
    setEditEndsAt(toDatetimeLocalValue(slot.endsAt));
    setEditLocation(slot.location ?? "");
    setError(null);
    setNotice(null);
  }

  function closeEditDialog() {
    setEditingSlot(null);
    setError(null);
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingSlot) return;
    setError(null);

    const startsAtIso = parseLocalDateTimeIso(editStartsAt);
    const endsAtIso = parseLocalDateTimeIso(editEndsAt);
    if (!startsAtIso || !endsAtIso) {
      setError({
        message: "Thời gian bắt đầu hoặc kết thúc không hợp lệ.",
        hint: "Vui lòng chọn lại ngày và giờ hợp lệ.",
      });
      return;
    }
    if (new Date(endsAtIso).getTime() <= new Date(startsAtIso).getTime()) {
      setError({
        message: "Thời gian kết thúc phải sau thời gian bắt đầu.",
        hint: "Điều chỉnh lại khung giờ trước khi lưu.",
      });
      return;
    }

    const targetCompetitionId = editingSlot.competitionId;
    setSavingEdit(true);
    try {
      const csrfToken = await fetchCsrfToken();
      const res = await fetch(`/api/v1/mentor/slots/${editingSlot.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "content-type": "application/json",
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          startsAt: startsAtIso,
          endsAt: endsAtIso,
          location: editLocation.trim() || null,
        }),
      });
      if (!res.ok) {
        if (selectedCompetitionRef.current === targetCompetitionId) {
          setError(await parseApiError(res, "Không thể cập nhật khung giờ."));
        }
        return;
      }
      setEditingSlot(null);
      if (selectedCompetitionRef.current !== targetCompetitionId) return;
      setNotice("Đã cập nhật khung giờ cố vấn.");
      await loadData(targetCompetitionId);
    } catch (err) {
      if (selectedCompetitionRef.current === targetCompetitionId) {
        setError(
          networkActionError(err) ?? {
            message: err instanceof Error ? err.message : "Không thể cập nhật khung giờ.",
          },
        );
      }
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingSlot) return;
    const targetCompetitionId = deletingSlot.competitionId;
    setDeleting(true);
    setError(null);
    try {
      const csrfToken = await fetchCsrfToken();
      const res = await fetch(`/api/v1/mentor/slots/${deletingSlot.id}`, {
        method: "DELETE",
        credentials: "include",
        headers: { "x-csrf-token": csrfToken },
      });
      if (!res.ok) {
        if (selectedCompetitionRef.current === targetCompetitionId) {
          setError(await parseApiError(res, "Không thể xóa khung giờ."));
        }
        setDeletingSlot(null);
        return;
      }
      const action = res.headers.get("x-mentor-slot-action");
      setDeletingSlot(null);
      if (selectedCompetitionRef.current !== targetCompetitionId) return;
      setNotice(
        action === "cancelled"
          ? "Đã hủy khung giờ cố vấn (giữ lại lịch sử các lịch hẹn đã hủy)."
          : "Đã xóa khung giờ cố vấn.",
      );
      await loadData(targetCompetitionId);
    } catch (err) {
      if (selectedCompetitionRef.current === targetCompetitionId) {
        setError(
          networkActionError(err) ?? {
            message: err instanceof Error ? err.message : "Không thể xóa khung giờ.",
          },
        );
      }
      setDeletingSlot(null);
    } finally {
      setDeleting(false);
    }
  }

  const dialogError = error ? (
    <ErrorAlert
      title="Có lỗi xảy ra"
      message={error.message}
      hint={error.hint}
      correlationId={error.correlationId}
    />
  ) : null;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-text">Khung giờ cố vấn</h1>
          <p className="mt-1 text-sm text-muted">
            Tạo và quản lý khung giờ trống. Khung giờ đã có lịch hẹn không thể chỉnh sửa hoặc xóa.
          </p>
        </div>

        <div className="min-w-[260px]">
          <label
            htmlFor="mentor-competition-select"
            className="mb-1 block text-sm font-medium text-muted"
          >
            Cuộc thi
          </label>
          <select
            id="mentor-competition-select"
            className="min-h-touch w-full rounded-md border border-border-control bg-surface px-3 py-2 text-base text-text"
            value={competitionId}
            onChange={(e) => {
              setCompetitionId(e.target.value);
              setRoundId("");
            }}
          >
            {competitions.map((comp) => (
              <option key={comp.id} value={comp.id}>
                {comp.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {editingSlot === null ? <ActionError error={error} title="Có lỗi xảy ra" /> : null}
      {notice ? (
        <div
          role="status"
          className="rounded-md border border-success/30 bg-success-subtle px-4 py-3 text-sm text-text"
        >
          {notice}
        </div>
      ) : null}

      <Card title="Tạo khung giờ mới" headingLevel={2}>
        <form
          onSubmit={(e) => {
            void handleCreateSlot(e);
          }}
          className="grid gap-4 md:grid-cols-2 lg:grid-cols-4"
        >
          <div>
            <label htmlFor="slot-round" className="mb-1 block text-sm font-medium text-text">
              Vòng thi (tùy chọn)
            </label>
            <select
              id="slot-round"
              className="min-h-touch w-full rounded-md border border-border-control bg-surface px-3 py-2 text-base text-text"
              value={roundId}
              onChange={(e) => setRoundId(e.target.value)}
            >
              <option value="">Khung giờ chung của cuộc thi</option>
              {(selectedCompetition?.rounds ?? []).map((round) => (
                <option key={round.id} value={round.id}>
                  {round.name}
                </option>
              ))}
            </select>
          </div>

          <TextField
            id="slot-starts-at"
            label="Bắt đầu (UTC+7)"
            type="datetime-local"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            required
          />

          <TextField
            id="slot-ends-at"
            label="Kết thúc (UTC+7)"
            type="datetime-local"
            value={endsAt}
            onChange={(e) => setEndsAt(e.target.value)}
            required
          />

          <TextField
            id="slot-location"
            label="Địa điểm / liên kết họp"
            type="text"
            placeholder="Phòng B102 hoặc https://meet.google.com/..."
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            maxLength={255}
          />

          <div className="flex justify-end md:col-span-2 lg:col-span-4">
            <Button type="submit" loading={creating}>
              {creating ? "Đang tạo..." : "Thêm khung giờ"}
            </Button>
          </div>
        </form>
      </Card>

      <section aria-labelledby="slots-heading" className="space-y-3">
        <h2 id="slots-heading" className="text-lg font-semibold text-text">
          Danh sách khung giờ ({slots.length})
        </h2>

        {loading ? (
          <LoadingSkeleton variant="table" count={3} label="Đang tải danh sách khung giờ" />
        ) : slots.length === 0 ? (
          <EmptyState
            title="Chưa có khung giờ nào"
            description="Hãy thêm khung giờ trống ở biểu mẫu phía trên để các đội thi đặt lịch cố vấn."
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="border-b border-border bg-surface-sunken text-sm font-medium text-muted">
                <tr>
                  <th className="px-4 py-3">Thời gian</th>
                  <th className="px-4 py-3">Vòng thi</th>
                  <th className="px-4 py-3">Địa điểm / Liên kết</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {slots.map((slot) => {
                  const lockedByBooking = slot.hasBooking;
                  return (
                    <tr key={slot.id}>
                      <td className="px-4 py-3 font-medium text-text">
                        <div>{formatDateTime(slot.startsAt)}</div>
                        <div className="text-sm font-normal text-muted">
                          đến {formatDateTime(slot.endsAt)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-text">{slot.roundName ?? "Chung cuộc thi"}</td>
                      <td className="px-4 py-3 text-muted">{slot.location ?? "Chưa cập nhật"}</td>
                      <td className="px-4 py-3">
                        {slot.isCancelled ? (
                          <StatusBadge status="CANCELLED" label="Đã hủy" />
                        ) : slot.activeBooking ? (
                          <div className="flex flex-col gap-1">
                            <StatusBadge
                              status={slot.activeBooking.status === "DONE" ? "DONE" : "BOOKED"}
                              label={
                                slot.activeBooking.status === "DONE"
                                  ? `Đã góp ý · ${slot.activeBooking.teamName}`
                                  : `Đã đặt · ${slot.activeBooking.teamName}`
                              }
                            />
                            <Link
                              href={`/mentor/bookings/${slot.activeBooking.id}`}
                              className="text-sm font-medium text-primary hover:underline"
                            >
                              Xem hồ sơ & góp ý
                            </Link>
                          </div>
                        ) : (
                          <StatusBadge status="OPEN" label="Trống" />
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabledReason={
                              lockedByBooking
                                ? "Khung giờ đã có lịch hẹn"
                                : slot.isCancelled
                                  ? "Khung giờ đã hủy"
                                  : undefined
                            }
                            onClick={() => openEditDialog(slot)}
                          >
                            Sửa
                          </Button>
                          <Button
                            type="button"
                            variant="danger-outline"
                            size="sm"
                            disabledReason={
                              lockedByBooking
                                ? "Không thể xóa khung giờ đã có lịch hẹn"
                                : slot.isCancelled
                                  ? "Khung giờ đã hủy"
                                  : undefined
                            }
                            onClick={() => setDeletingSlot(slot)}
                          >
                            Xóa
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="bookings-heading" className="space-y-3">
        <h2 id="bookings-heading" className="text-lg font-semibold text-text">
          Lịch hẹn của đội thi ({bookings.length})
        </h2>

        {bookings.length === 0 ? (
          <Card title="Chưa có lịch hẹn">
            <p className="text-sm text-muted">Chưa có đội nào đặt lịch cố vấn ở cuộc thi này.</p>
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {bookings.map((booking) => (
              <Card
                key={booking.bookingId}
                title={booking.teamName}
                description={`${booking.roundName} · ${formatDateTime(booking.startsAt)}`}
                className="flex flex-col justify-between gap-3"
                footer={
                  booking.status !== "CANCELLED" ? (
                    <div className="flex justify-end">
                      <Link
                        href={`/mentor/bookings/${booking.bookingId}`}
                        className="text-sm font-medium text-primary hover:underline"
                      >
                        {booking.feedback
                          ? "Xem lại hồ sơ & biên bản góp ý"
                          : "Xem bản nháp & ghi góp ý"}
                      </Link>
                    </div>
                  ) : undefined
                }
              >
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge
                    status={booking.status}
                    label={
                      booking.status === "DONE"
                        ? "Đã góp ý"
                        : booking.status === "CANCELLED"
                          ? "Đã hủy"
                          : "Đã đặt"
                    }
                  />
                  {booking.location ? (
                    <span className="text-sm text-muted">Địa điểm: {booking.location}</span>
                  ) : null}
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <Dialog
        open={editingSlot !== null}
        title="Chỉnh sửa khung giờ cố vấn"
        onClose={closeEditDialog}
      >
        <form
          onSubmit={(e) => {
            void handleSaveEdit(e);
          }}
          className="space-y-4"
        >
          {/* Hộp thoại che trang phía sau nên lỗi khi lưu phải nằm trong hộp. */}
          {dialogError}
          <TextField
            id="edit-starts-at"
            label="Bắt đầu"
            type="datetime-local"
            value={editStartsAt}
            onChange={(e) => setEditStartsAt(e.target.value)}
            required
          />
          <TextField
            id="edit-ends-at"
            label="Kết thúc"
            type="datetime-local"
            value={editEndsAt}
            onChange={(e) => setEditEndsAt(e.target.value)}
            required
          />
          <TextField
            id="edit-location"
            label="Địa điểm / liên kết họp"
            type="text"
            value={editLocation}
            onChange={(e) => setEditLocation(e.target.value)}
            maxLength={255}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={closeEditDialog}>
              Hủy
            </Button>
            <Button type="submit" loading={savingEdit}>
              {savingEdit ? "Đang lưu..." : "Lưu thay đổi"}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={deletingSlot !== null}
        title="Xóa khung giờ cố vấn"
        description={
          deletingSlot
            ? `Bạn có chắc chắn muốn xóa khung giờ ${formatDateTime(deletingSlot.startsAt)} – ${formatDateTime(deletingSlot.endsAt)}?`
            : ""
        }
        confirmLabel="Xóa khung giờ"
        confirmVariant="danger"
        loading={deleting}
        onClose={() => setDeletingSlot(null)}
        onConfirm={() => {
          void handleConfirmDelete();
        }}
      />
    </div>
  );
}
