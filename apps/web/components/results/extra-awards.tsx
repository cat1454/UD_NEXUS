"use client";
// Chủ trì trao giải phụ cho đội bất kỳ của vòng sau khi công bố (SC-29, API-230 đến API-232).
import { useRef, useState } from "react";

import { SelectField } from "@/components/organizer/select-field";
import {
  ActionError,
  Button,
  ConfirmDialog,
  ErrorAlert,
  TextField,
  networkActionError,
  type ActionErrorValue,
} from "@/components/ui";
import { ApiClientError } from "@/lib/organizer/portal-client";
import {
  grantExtraAward,
  loadExtraAwards,
  removeExtraAward,
  type ExtraAwardItem,
} from "@/lib/results/extra-award-client";

import { useLoaded } from "./use-loaded";

const TITLE_MAX = 100;

function toActionError(cause: unknown): ActionErrorValue {
  if (cause instanceof ApiClientError) {
    return { message: cause.message, hint: cause.hint, errorCode: cause.code };
  }
  return networkActionError(cause) ?? { message: "Chưa lưu được giải phụ. Vui lòng thử lại." };
}

export function ExtraAwards({
  roundId,
  canGrant,
}: {
  readonly roundId: string;
  /** `false` với Cộng tác viên: chỉ xem danh sách. */
  readonly canGrant: boolean;
}) {
  const { data, setData, hasFailed, retry } = useLoaded(loadExtraAwards, roundId);
  const [resultId, setResultId] = useState("");
  const [title, setTitle] = useState("");
  const [isTouched, setIsTouched] = useState(false);
  const [confirming, setConfirming] = useState<"grant" | ExtraAwardItem | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<ActionErrorValue | null>(null);
  const [status, setStatus] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);

  if (hasFailed) {
    return (
      <ErrorAlert
        title="Chưa tải được giải phụ"
        message="Kết quả đã công bố không bị ảnh hưởng."
        hint="Kiểm tra kết nối mạng rồi thử lại."
        onRetry={retry}
      />
    );
  }
  if (data === null || data.teams.length === 0) return null;
  if (!canGrant && data.items.length === 0) return null;

  const cleanTitle = title.trim().replace(/\s+/g, " ");
  const team = data.teams.find((item) => item.resultId === resultId);

  async function run(save: () => Promise<string>) {
    setIsSaving(true);
    setError(null);
    setStatus("");
    try {
      setStatus(await save());
    } catch (cause) {
      setError(toActionError(cause));
    } finally {
      setIsSaving(false);
      setConfirming(null);
    }
  }

  const grant = () =>
    run(async () => {
      const award = await grantExtraAward(roundId, { resultId, title: cleanTitle });
      setData((board) => board && { ...board, items: [...board.items, award] });
      setTitle("");
      setResultId("");
      setIsTouched(false);
      return `Đã trao “${award.title}” cho ${award.teamName}.`;
    });
  const remove = (award: ExtraAwardItem) =>
    run(async () => {
      await removeExtraAward(roundId, award.awardId);
      setData(
        (board) =>
          board && {
            ...board,
            items: board.items.filter(({ awardId }) => awardId !== award.awardId),
          },
      );
      // Nút vừa bấm đã biến mất cùng hàng.
      headingRef.current?.focus();
      return `Đã gỡ “${award.title}” của ${award.teamName}.`;
    });

  const removing = confirming === "grant" ? null : confirming;
  return (
    <section aria-labelledby="extra-awards-heading" className="mt-6">
      <h2 id="extra-awards-heading" ref={headingRef} tabIndex={-1} className="text-xl">
        Giải phụ
      </h2>
      <p className="mt-1 max-w-[70ch] text-muted">
        {canGrant
          ? "Trao thêm giải cho bất kỳ đội nào của vòng này, kể cả đội đã có giải. Kết quả chính không đổi."
          : "Chỉ Chủ trì trao hoặc gỡ được giải phụ."}
      </p>
      <div className="mt-3 rounded-lg border border-border bg-surface px-4">
        {data.items.length > 0 && (
          <ul className="divide-y divide-border">
            {data.items.map((award) => (
              <li
                key={award.awardId}
                className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-3"
              >
                <p className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
                  <span className="font-semibold">{award.title}</span>
                  <span className="text-sm text-muted">{award.teamName}</span>
                </p>
                {canGrant && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="text-danger"
                    onClick={() => setConfirming(award)}
                  >
                    Gỡ giải
                    <span className="sr-only">
                      {" "}
                      {award.title} của {award.teamName}
                    </span>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canGrant && (
          <form
            noValidate
            className="grid gap-4 border-border py-4 not-first:border-t md:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              setIsTouched(true);
              setError(null);
              if (team !== undefined && cleanTitle !== "") setConfirming("grant");
            }}
          >
            <TextField
              label="Tên giải phụ"
              required
              value={title}
              maxLength={TITLE_MAX}
              placeholder="Đội được yêu thích nhất"
              onChange={(event) => setTitle(event.target.value)}
              error={isTouched && cleanTitle === "" ? "Nhập tên giải." : undefined}
            />
            <SelectField
              id="extra-award-team"
              label="Đội nhận giải"
              required
              value={resultId}
              onChange={setResultId}
              {...(isTouched && team === undefined ? { error: "Chọn đội nhận giải." } : {})}
            >
              <option value="">Chọn đội</option>
              {data.teams.map((item) => (
                <option key={item.resultId} value={item.resultId}>
                  {item.teamName}
                </option>
              ))}
            </SelectField>
            <div className="md:col-span-2">
              <Button type="submit" variant="secondary">
                Trao giải phụ
              </Button>
            </div>
          </form>
        )}
        <p role="status" className="pb-4 font-medium text-success empty:hidden">
          {status}
        </p>
        <ActionError error={error} className="pb-4" />
      </div>
      <ConfirmDialog
        open={confirming === "grant" && team !== undefined}
        onClose={() => setConfirming(null)}
        onConfirm={() => void grant()}
        loading={isSaving}
        title={`Trao “${cleanTitle}” cho ${team?.teamName ?? ""}?`}
        description="Giải hiện ngay trên trang kết quả công khai và hồ sơ thành viên. Đội nhận được thông báo."
        confirmLabel="Trao giải phụ"
      />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setConfirming(null)}
        onConfirm={() => {
          if (removing !== null) void remove(removing);
        }}
        loading={isSaving}
        confirmVariant="danger"
        title={`Gỡ “${removing?.title ?? ""}” của ${removing?.teamName ?? ""}?`}
        description="Giải biến mất khỏi trang kết quả và hồ sơ thành viên. Thông báo đã gửi không thu hồi được."
        confirmLabel="Gỡ giải phụ"
      />
    </section>
  );
}
