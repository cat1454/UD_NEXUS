"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { DropRoomDetail, DropRoomOutcomePayload } from "@ud-nexus/core";

import { Button, ErrorAlert, Icon, LoadingSkeleton } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";
import { requestPortalJson as api } from "@/lib/portal/api-client";

import {
  DROP_CHOICE_RULES,
  DROP_CHOICE_VALUES,
  OUTCOME_TITLES,
  choiceLabel,
  choiceOptionDescription,
  computeOffsetMs,
  formatTimerSpoken,
  outcomeSummary,
  remainingSecondsFromServer,
  type DropChoiceValue,
} from "./decision";
import {
  DROP_CHOICE_SECONDS,
  DROP_DISCUSSION_SECONDS,
  PhaseTimerBar,
  PhaseTimerChip,
} from "./phase-timer";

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

const CHOICE_TONE: Record<DropChoiceValue, { readonly checked: string; readonly hover: string }> = {
  REVEAL: {
    checked: "border-primary bg-primary-subtle/50 shadow-sm",
    hover: "border-border bg-surface hover:border-primary/60 hover:bg-primary-subtle/20",
  },
  SAVE_CONNECTION: {
    checked: "border-info bg-info-subtle/60 shadow-sm",
    hover: "border-border bg-surface hover:border-info/60 hover:bg-info-subtle/25",
  },
  END: {
    checked: "border-border-control bg-surface-sunken/70 shadow-sm",
    hover: "border-border bg-surface hover:border-border-control hover:bg-surface-sunken/50",
  },
};

const POSITIVE_OUTCOMES: readonly DropRoomOutcomePayload["outcome"][] = [
  "TEAM_FORMED",
  "CANDIDATE_JOINED",
  "CONNECTION_SAVED",
];

function peerAliasOf(room: DropRoomDetail): string | null {
  // Dữ liệu cũ có thể thiếu danh sách người trong phòng.
  const participants = (room.participants as DropRoomDetail["participants"] | undefined) ?? [];
  return participants.find((p) => p.alias !== room.me.alias)?.alias ?? null;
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
    if (!selected || !room || busy || selected === savedChoice) return;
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
  }

  const isDiscussingPhase = room?.status === "DISCUSSING";
  const showTimer = !result && room && (room.status === "CHOOSING" || isDiscussingPhase);
  const totalSeconds = isDiscussingPhase ? DROP_DISCUSSION_SECONDS : DROP_CHOICE_SECONDS;
  const spokenTimer = formatTimerSpoken(left, isDiscussingPhase ? "thảo luận" : "lựa chọn");
  const peerAlias = room ? peerAliasOf(room) : null;
  const positive = result ? POSITIVE_OUTCOMES.includes(result.outcome) : false;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <div className="sticky top-0 z-(--z-sticky) -mx-4 border-b border-border bg-surface-page/95 px-4 py-2 backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-xl text-text sm:text-2xl">
            {result ? OUTCOME_TITLES[result.outcome] : "Lựa chọn cuối phiên"}
          </h1>
          {showTimer && (
            <div className="flex shrink-0 items-center gap-2">
              <span aria-hidden="true" className="text-sm text-muted max-sm:hidden">
                {isDiscussingPhase ? "Còn lại để thảo luận" : "Còn lại để chọn"}
              </span>
              <PhaseTimerChip
                remainingSeconds={left}
                totalSeconds={totalSeconds}
                spokenText={spokenTimer}
              />
            </div>
          )}
        </div>
        {showTimer && (
          <PhaseTimerBar remainingSeconds={left} totalSeconds={totalSeconds} className="mt-2" />
        )}
      </div>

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
        <LoadingSkeleton variant="lines" count={5} label="Đang tải bước lựa chọn" />
      )}

      {!result && room && isDiscussingPhase && (
        <p
          role="status"
          className="rounded-lg border border-border bg-surface p-4 text-sm text-text shadow-sm"
        >
          Phòng vẫn đang thảo luận. Màn hình tự chuyển sang bước lựa chọn khi hết giờ.
        </p>
      )}

      {!result && room && !isDiscussingPhase && (
        <>
          {room.status !== "CHOOSING" || left === 0 ? (
            <div
              role="status"
              className="ui-enter flex items-start gap-3 rounded-lg border border-border bg-surface p-5 shadow-sm"
            >
              <Icon name="spinner" className="mt-1 text-primary" />
              <div>
                <p className="font-medium text-text">Đang tổng hợp kết quả…</p>
                <p className="mt-1 text-sm text-muted">
                  Giữ màn hình trong giây lát, kết quả hiện ngay khi xong.
                </p>
              </div>
            </div>
          ) : !room.me.isDecider ? (
            <div
              role="status"
              className="ui-enter rounded-lg border border-border bg-surface p-5 shadow-sm"
            >
              <p className="font-medium text-text">Trưởng nhóm đang quyết định cho đội</p>
              <p className="mt-1 text-sm text-muted">
                Bạn không cần chọn. Kết quả tự hiện khi hết giờ.
              </p>
            </div>
          ) : (
            <form
              className="ui-enter flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 shadow-sm sm:p-5"
              onSubmit={(e) => {
                e.preventDefault();
                void submitChoice();
              }}
            >
              <fieldset className="flex min-w-0 flex-col gap-3">
                <legend className="text-lg font-semibold text-text">
                  {room.kind === "ONE_ON_ONE"
                    ? `Bạn muốn làm gì tiếp với ${peerAlias ?? "người cùng phòng"}?`
                    : room.me.side === "TEAM"
                      ? "Đội có muốn nhận ứng viên này không?"
                      : "Bạn có muốn vào đội này không?"}
                </legend>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted">
                  {DROP_CHOICE_RULES.map((rule) => (
                    <li key={rule}>{rule}</li>
                  ))}
                </ul>

                <div className="flex flex-col gap-2">
                  {DROP_CHOICE_VALUES.map((value) => {
                    const checked = selected === value;
                    const isSaved = savedChoice === value;
                    return (
                      <label
                        key={value}
                        className={cx(
                          "flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-[background-color,border-color,box-shadow] duration-(--duration-fast)",
                          "has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus",
                          checked ? CHOICE_TONE[value].checked : CHOICE_TONE[value].hover,
                        )}
                      >
                        <input
                          type="radio"
                          name="drop-choice"
                          value={value}
                          checked={checked}
                          onChange={() => setSelected(value)}
                          className="mt-1 size-5 shrink-0 accent-primary focus-visible:outline-none"
                        />
                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                          <span className="flex flex-wrap items-center gap-2 font-semibold text-text">
                            <span>{choiceLabel(value, room.me.side)}</span>
                            {isSaved && (
                              <span className="ui-pop inline-flex items-center gap-1 rounded-sm bg-success-subtle px-2 py-0.5 text-xs font-medium text-success">
                                <Icon name="check" className="size-3.5" />
                                Đã lưu
                              </span>
                            )}
                            {checked && !isSaved && (
                              <span className="text-sm font-medium text-muted">
                                Đang chọn, chưa lưu
                              </span>
                            )}
                          </span>
                          <span className="text-sm text-muted">
                            {choiceOptionDescription(value, room.me.side)}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="submit"
                  variant="cta"
                  loading={busy}
                  aria-disabled={selected === null || selected === savedChoice || undefined}
                  className="w-full aria-disabled:not-aria-busy:opacity-55 sm:w-auto"
                >
                  {busy ? "Đang lưu…" : savedChoice ? "Đổi sang lựa chọn này" : "Xác nhận lựa chọn"}
                </Button>
                <p role="status" className="text-sm text-muted">
                  {savedChoice
                    ? `Đã lưu: ${choiceLabel(savedChoice, room.me.side)}. Đổi được tới hết giờ.`
                    : selected === null
                      ? "Chọn một hướng rồi bấm Xác nhận."
                      : ""}
                </p>
              </div>
            </form>
          )}
        </>
      )}

      {result && (
        <div className="flex flex-col gap-5">
          <section className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm">
            <div className="flex items-start gap-4">
              <span
                aria-hidden="true"
                className={cx(
                  "ui-pop inline-flex size-12 shrink-0 items-center justify-center rounded-full",
                  positive ? "bg-success-subtle text-success" : "bg-surface-sunken text-muted",
                )}
              >
                <Icon name={positive ? "check" : "dot"} className="size-6" />
              </span>
              <p className="text-text">{outcomeSummary(result.outcome)}</p>
            </div>

            {result.revealedMembers && result.revealedMembers.length > 0 && (
              <div className="flex flex-col gap-2">
                <h2 className="text-base text-text">Đồng đội mới</h2>
                <ul className="ui-stagger flex flex-col gap-2">
                  {result.revealedMembers.map((member) => (
                    <li
                      key={member.userId}
                      className="flex flex-col rounded-md border border-border bg-surface-sunken px-3 py-2 text-sm"
                    >
                      <strong className="text-text">{member.fullName}</strong>
                      <span className="text-muted">{member.universityName}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {result.teamId && (
                <Link
                  className={actionStyles("primary")}
                  href={{ pathname: `/teams/${result.teamId}` }}
                >
                  Mở không gian đội
                </Link>
              )}
              {result.savedConnectionId && (
                <Link
                  className={actionStyles("primary")}
                  href={{ pathname: `/saved-connections/${result.savedConnectionId}` }}
                >
                  Mở kênh kết nối 7 ngày
                </Link>
              )}
              <Link className={actionStyles("secondary")} href={{ pathname: "/drop" }}>
                Về Phiên ghép đội
              </Link>
            </div>
          </section>

          {card && (
            <article className="ui-enter flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base text-text">Thẻ tổng kết riêng tư</h2>
                <span className="inline-flex items-center gap-1 rounded-sm bg-surface-sunken px-2 py-0.5 text-xs font-medium text-muted">
                  <Icon name="lock" className="size-3.5" />
                  Chỉ bạn thấy
                </span>
              </div>
              <dl className="flex flex-col gap-2 text-sm">
                <div>
                  <dt className="font-medium text-text">Đề bài</dt>
                  <dd className="text-muted">{card.prompt}</dd>
                </div>
                <div>
                  <dt className="font-medium text-text">Nhận định của bạn</dt>
                  <dd className="break-words text-muted">{card.ownStatement}</dd>
                </div>
              </dl>
              {card.pinnedPoints.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm text-text">Ý đã ghim ({card.pinnedPoints.length})</h3>
                  {card.pinnedPoints.map((point, index) => (
                    <blockquote
                      key={index}
                      className="border-l-4 border-warning-strong pl-3 text-sm break-words text-text"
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
    </div>
  );
}
