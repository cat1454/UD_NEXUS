"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { DropRoomDetail, DropRoomOutcomePayload } from "@ud-nexus/core";

import { ErrorAlert, StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { requestPortalJson as api } from "@/lib/portal/api-client";

import {
  DROP_CHOICE_VALUES,
  OUTCOME_TITLES,
  choiceLabel,
  choiceOptionDescription,
  computeOffsetMs,
  formatMmSs,
  formatTimerSpoken,
  outcomeSummary,
  remainingSecondsFromServer,
  type DropChoiceValue,
} from "./decision";

interface TakeawayCard {
  readonly takeawayCardId: string;
  readonly prompt: string;
  readonly ownStatement: string;
  readonly pinnedPoints: readonly { readonly alias: string | null; readonly body: string }[];
}

export interface ChoiceProps {
  readonly id: string;
  readonly initialRoom?: DropRoomDetail;
  /** Khi tích hợp SC-14 & SC-15 trên cùng URL /drop/rooms/[roomId], gọi hàm này nếu phòng đang DISCUSSING. */
  readonly onDiscussing?: (room: DropRoomDetail) => void;
}

export function Choice({ id, initialRoom, onDiscussing }: ChoiceProps) {
  const base = `/api/v1/drop-rooms/${id}`;
  const onDiscussingRef = useRef(onDiscussing);

  const [room, setRoom] = useState<DropRoomDetail | undefined>(initialRoom);
  const [result, setResult] = useState<DropRoomOutcomePayload | undefined>();
  const [card, setCard] = useState<TakeawayCard | undefined>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<DropChoiceValue | null>(null);
  const [savedChoice, setSavedChoice] = useState<DropChoiceValue | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [left, setLeft] = useState(() =>
    initialRoom
      ? Math.max(
          0,
          Math.ceil(
            (Date.parse(initialRoom.phaseEndsAt) - Date.parse(initialRoom.serverTime)) / 1000,
          ),
        )
      : 0,
  );
  const [announcement, setAnnouncement] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    onDiscussingRef.current = onDiscussing;
  }, [onDiscussing]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let offsetMs = 0;
    let deadlineIso = "";

    async function loadOutcome() {
      const r = await api<DropRoomOutcomePayload>(`${base}/outcome`);
      if (!alive) return;
      if (!r.ok) {
        if (r.status === 409) {
          timer = setTimeout(() => void loadOutcome(), 2000);
        } else {
          setError(r.problem.message);
        }
        return;
      }
      setResult(r.data);
      setError("");
      setAnnouncement(`Đã có kết quả: ${OUTCOME_TITLES[r.data.outcome]}.`);
      if (!r.data.takeawayCardId) return;
      for (let page = 1; alive; page++) {
        const cards = await api<{ data: TakeawayCard[]; meta: { totalPages: number } }>(
          `/api/v1/me/takeaway-cards?page=${page}`,
        );
        if (!alive) return;
        if (!cards.ok) {
          setError(cards.problem.message);
          return;
        }
        const match = cards.data.data.find((c) => c.takeawayCardId === r.data.takeawayCardId);
        if (match) {
          setCard(match);
          return;
        }
        if (page >= cards.data.meta.totalPages || cards.data.data.length === 0) return;
      }
    }

    async function loadRoom() {
      const r = await api<DropRoomDetail>(base);
      if (!alive) return;
      if (!r.ok) {
        setError(r.problem.message);
        return;
      }
      setRoom(r.data);
      setError("");
      deadlineIso = r.data.phaseEndsAt;
      offsetMs = computeOffsetMs(r.data.serverTime, Date.now());

      if (r.data.status === "DISCUSSING") {
        if (onDiscussingRef.current) {
          onDiscussingRef.current(r.data);
          return;
        }
        // Chạy độc lập nhánh #107: chờ hết giờ thảo luận rồi đọc lại thay vì redirect vòng.
        const tickDiscussing = () => {
          const remaining = remainingSecondsFromServer(deadlineIso, offsetMs, Date.now());
          setLeft(remaining);
          if (remaining > 0) timer = setTimeout(tickDiscussing, 1000);
          else void loadRoom();
        };
        tickDiscussing();
        return;
      }

      if (r.data.status !== "CHOOSING") {
        setLeft(0);
        void loadOutcome();
        return;
      }

      let lastMilestone = -1;
      const tickChoosing = () => {
        const remaining = remainingSecondsFromServer(deadlineIso, offsetMs, Date.now());
        setLeft(remaining);
        if (
          (remaining === 30 || remaining === 10 || remaining === 0) &&
          remaining !== lastMilestone
        ) {
          lastMilestone = remaining;
          setAnnouncement(formatTimerSpoken(remaining));
        }
        if (remaining > 0) {
          timer = setTimeout(tickChoosing, 500);
        } else {
          void loadOutcome();
        }
      };
      tickChoosing();
    }

    function handleVisibility() {
      if (document.visibilityState === "visible" && deadlineIso) {
        setLeft(remainingSecondsFromServer(deadlineIso, offsetMs, Date.now()));
      }
    }

    document.addEventListener("visibilitychange", handleVisibility);
    void loadRoom();

    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [attempt, base]);

  async function submitChoice() {
    if (!selected || !room || busy) return;
    setBusy(true);
    setError("");
    const r = await api<{ accepted: true; choice: DropChoiceValue }>(`${base}/choice`, {
      method: "PUT",
      body: { choice: selected },
    });
    setBusy(false);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setSavedChoice(r.data.choice);
    setStatusMessage(
      `Đã lưu lựa chọn: ${choiceLabel(r.data.choice, room.me.side)}. Lựa chọn được giữ kín; bạn vẫn có thể đổi trước khi hết giờ.`,
    );
  }

  return (
    <section className="mx-auto max-w-2xl space-y-5 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-text">
            {result ? OUTCOME_TITLES[result.outcome] : "Lựa chọn cuối phiên"}
          </h1>
          <p className="text-sm text-muted">
            {result
              ? outcomeSummary(result.outcome)
              : "Không bên nào thấy lựa chọn của bên kia. Kết quả chung là lựa chọn kín hơn."}
          </p>
        </div>

        {!result && room && (
          <span
            role="timer"
            tabIndex={0}
            aria-label={formatTimerSpoken(
              left,
              room.status === "DISCUSSING" ? "thảo luận" : "lựa chọn",
            )}
            className={`rounded-md border px-4 py-2 font-mono text-xl font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
              left <= 15 && room.status === "CHOOSING"
                ? "border-danger bg-danger-subtle text-danger"
                : "border-border bg-surface-sunken text-text"
            }`}
          >
            <span className="sr-only">
              {formatTimerSpoken(left, room.status === "DISCUSSING" ? "thảo luận" : "lựa chọn")}
            </span>
            <span aria-hidden="true">{formatMmSs(left)}</span>
          </span>
        )}
      </header>

      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </span>

      {error && (
        <ErrorAlert
          message={error}
          onRetry={() => {
            setError("");
            setAttempt((v) => v + 1);
          }}
          retryLabel="Tải lại"
        />
      )}

      {!room && !result && !error && (
        <p role="status" className="text-sm text-muted">
          Đang tải trạng thái phòng…
        </p>
      )}

      {!result && room && room.status === "DISCUSSING" && (
        <article className="space-y-2 rounded-xl border border-border bg-surface p-5">
          <StatusBadge status="DISCUSSING" label="Đang thảo luận" />
          <p className="text-sm text-text">
            Phòng vẫn đang trong thời gian thảo luận. Màn hình sẽ tự chuyển sang bước lựa chọn khi
            hết giờ.
          </p>
        </article>
      )}

      {!result && room && room.status !== "DISCUSSING" && (
        <>
          {statusMessage && (
            <p
              role="status"
              className="rounded-md border border-success bg-success-subtle px-4 py-3 text-sm text-text"
            >
              {statusMessage}
            </p>
          )}

          {room.status !== "CHOOSING" || left === 0 ? (
            <div className="rounded-xl border border-border bg-surface p-5" role="status">
              <p className="font-medium text-text">Đang tổng hợp kết quả chung…</p>
              <p className="mt-1 text-sm text-muted">
                Vui lòng giữ màn hình trong giây lát. Hệ thống sẽ hiển thị ngay khi hoàn tất.
              </p>
            </div>
          ) : !room.me.isDecider ? (
            <div className="rounded-xl border border-border bg-surface p-5" role="status">
              <p className="font-medium text-text">Trưởng nhóm đang quyết định cho đội</p>
              <p className="mt-1 text-sm text-muted">
                Thành viên đội không cần bấm chọn. Kết quả chung sẽ tự hiển thị khi hết giờ.
              </p>
            </div>
          ) : (
            <form
              className="space-y-4 rounded-xl border border-border bg-surface p-5"
              onSubmit={(e) => {
                e.preventDefault();
                void submitChoice();
              }}
            >
              <fieldset className="space-y-3" disabled={busy}>
                <legend className="text-base font-semibold text-text">
                  {room.kind === "ONE_ON_ONE"
                    ? "Bạn muốn làm gì tiếp với người cùng phòng?"
                    : room.me.side === "TEAM"
                      ? "Quyết định của đội về ứng viên này"
                      : "Bạn có muốn gia nhập đội này không?"}
                </legend>
                <p className="text-xs text-muted">
                  Hết giờ mà chưa chọn được tính là Kết thúc. Bạn đổi được lựa chọn trước khi đồng
                  hồ về 0.
                </p>

                <div role="radiogroup" className="space-y-2">
                  {DROP_CHOICE_VALUES.map((value) => {
                    const checked = selected === value;
                    const isSaved = savedChoice === value;
                    return (
                      <label
                        key={value}
                        className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors ${
                          checked
                            ? "border-accent bg-surface-sunken"
                            : "border-border bg-surface hover:bg-surface-sunken/60"
                        }`}
                      >
                        <input
                          type="radio"
                          name="drop-choice"
                          value={value}
                          checked={checked}
                          onChange={() => setSelected(value)}
                          className="mt-1 size-4 accent-accent"
                        />
                        <span className="min-w-0 flex-1 space-y-1">
                          <span className="flex flex-wrap items-center gap-2 font-semibold text-text">
                            <span>{choiceLabel(value, room.me.side)}</span>
                            {isSaved && (
                              <span className="rounded bg-success-subtle px-2 py-0.5 text-xs font-medium text-success">
                                Đang lưu
                              </span>
                            )}
                          </span>
                          <span className="block text-sm text-muted">
                            {choiceOptionDescription(value, room.me.side)}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <button
                type="submit"
                className={`${actionStyles("primary")} w-full sm:w-auto`}
                disabled={busy || selected === null || selected === savedChoice}
              >
                {busy ? "Đang lưu…" : savedChoice ? "Cập nhật lựa chọn" : "Xác nhận lựa chọn"}
              </button>
            </form>
          )}
        </>
      )}

      {result && (
        <div className="space-y-5">
          <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
            <StatusBadge status={result.outcome} label={OUTCOME_TITLES[result.outcome]} />

            {result.revealedMembers && result.revealedMembers.length > 0 && (
              <div className="space-y-2">
                <h2 className="text-sm font-semibold text-text">Thành viên đã lộ diện</h2>
                <ul className="space-y-2">
                  {result.revealedMembers.map((member) => (
                    <li
                      key={member.userId}
                      className="rounded-md border border-border bg-surface-sunken px-3 py-2 text-sm text-text"
                    >
                      <strong>{member.fullName}</strong> · {member.universityName}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {result.teamId && (
                <Link
                  className={actionStyles("primary", "sm")}
                  href={{ pathname: `/teams/${result.teamId}` }}
                >
                  Mở Không gian đội
                </Link>
              )}
              {result.savedConnectionId && (
                <Link
                  className={actionStyles("primary", "sm")}
                  href={{ pathname: `/saved-connections/${result.savedConnectionId}` }}
                >
                  Mở kênh kết nối 7 ngày
                </Link>
              )}
              <Link className={actionStyles("secondary", "sm")} href={{ pathname: "/drop" }}>
                Về Phiên ghép đội
              </Link>
            </div>
          </div>

          {card && (
            <article className="space-y-3 rounded-xl border border-border bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-text">Thẻ tổng kết riêng tư</h2>
                <span className="rounded bg-surface-sunken px-2 py-0.5 text-xs font-medium text-muted">
                  Chỉ bạn thấy
                </span>
              </div>
              <div className="space-y-2 text-sm">
                <p>
                  <strong className="text-text">Đề bài:</strong>{" "}
                  <span className="text-muted">{card.prompt}</span>
                </p>
                <p>
                  <strong className="text-text">Nhận định của bạn:</strong>{" "}
                  <span className="text-muted">{card.ownStatement}</span>
                </p>
              </div>
              {card.pinnedPoints.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-text">
                    Các ý đã ghim ({card.pinnedPoints.length})
                  </h3>
                  {card.pinnedPoints.map((point, index) => (
                    <blockquote
                      key={index}
                      className="border-l-4 border-border pl-3 text-sm text-text"
                    >
                      {point.alias && <strong className="mr-1">{point.alias}:</strong>}
                      {point.body}
                    </blockquote>
                  ))}
                </div>
              )}
            </article>
          )}
        </div>
      )}
    </section>
  );
}
