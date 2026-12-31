"use client";
// Bảng xếp hạng dự thảo trên màn xét duyệt của Trưởng BGK: bảng từ `md`, danh sách thẻ trên điện thoại.
import { Fragment, useId, useState } from "react";

import { Button, Icon, StatusBadge } from "@/components/ui";

import { formatRank, formatScore, OUTCOME_BADGE, type CouncilRow } from "./council-model";
import { OUTCOME_LABELS } from "./publishing-logic";

/** Giám khảo chấm mỗi tiêu chí theo thang 10 (API-091), nên điểm trung bình cùng thang. */
const SCORE_SCALE = 10;

function OutcomeBadge({ row }: { readonly row: CouncilRow }) {
  return (
    <StatusBadge
      status={OUTCOME_BADGE[row.outcome]}
      label={OUTCOME_LABELS[row.outcome]}
      className="break-words"
    />
  );
}

/** Danh hiệu tách khỏi kết quả vòng: đội vẫn "Đạt giải" kể cả khi Ban tổ chức chưa đặt tên giải. */
function awardName(row: CouncilRow): string | null {
  return row.awardTitle?.trim() || null;
}

function ScoreValue({ score }: { readonly score: number }) {
  return (
    <>
      {formatScore(score)}
      <span className="font-normal text-muted">/{SCORE_SCALE}</span>
    </>
  );
}

function hasNotes(row: CouncilRow): boolean {
  return Boolean(row.councilComment?.trim() || row.publicSummary?.trim());
}

function RowNotes({ row }: { readonly row: CouncilRow }) {
  return (
    <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
      <dt className="text-muted">Nhận xét riêng cho đội</dt>
      <dd className="break-words whitespace-pre-line text-text">{row.councilComment || "—"}</dd>
      <dt className="text-muted">Tóm tắt công khai</dt>
      <dd className="break-words whitespace-pre-line text-text">{row.publicSummary || "—"}</dd>
    </dl>
  );
}

export function RankingTable({ rows }: { readonly rows: readonly CouncilRow[] }) {
  const [openRows, setOpenRows] = useState<ReadonlySet<string>>(new Set());
  const baseId = useId();
  if (rows.length === 0) {
    return (
      <p className="rounded-md border border-border bg-surface p-4 text-muted">
        Dự thảo chưa có đội nào.
      </p>
    );
  }
  function toggle(teamId: string) {
    setOpenRows((prev) => {
      const next = new Set(prev);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });
  }
  return (
    <>
      <div className="hidden overflow-x-auto rounded-md border border-border bg-surface shadow-sm md:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">Bảng xếp hạng dự thảo</caption>
          <thead className="bg-surface-sunken">
            <tr>
              <th scope="col" className="w-20 px-4 py-3 text-sm font-semibold text-text">
                Hạng
              </th>
              <th scope="col" className="px-4 py-3 text-sm font-semibold text-text">
                Đội
              </th>
              <th scope="col" className="px-4 py-3 text-right text-sm font-semibold text-text">
                Điểm trung bình
              </th>
              <th scope="col" className="px-4 py-3 text-sm font-semibold text-text">
                Kết quả vòng
              </th>
              <th scope="col" className="px-4 py-3 text-sm font-semibold text-text">
                Danh hiệu
              </th>
              <th scope="col" className="px-4 py-3 text-sm font-semibold text-text">
                Ghi chú
              </th>
            </tr>
          </thead>
          <tbody className="ui-stagger">
            {rows.map((row) => {
              const open = openRows.has(row.teamId);
              const detailId = `${baseId}-${row.teamId}`;
              return (
                <Fragment key={row.teamId}>
                  <tr className="border-t border-border transition-colors duration-(--duration-fast) hover:bg-surface-page">
                    <td className="px-4 py-3 align-top font-semibold text-text tabular-nums">
                      {formatRank(row.rank, rows)}
                    </td>
                    <th
                      scope="row"
                      className="px-4 py-3 text-left align-top font-semibold text-text"
                    >
                      <span className="break-words">{row.name}</span>
                    </th>
                    <td className="px-4 py-3 text-right align-top text-text tabular-nums">
                      {row.score === null ? (
                        <span className="inline-flex items-center gap-1 text-sm text-warning">
                          <Icon name="alert" />
                          Chưa có điểm
                        </span>
                      ) : (
                        <ScoreValue score={row.score} />
                      )}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <OutcomeBadge row={row} />
                    </td>
                    <td className="px-4 py-3 align-top text-sm break-words text-text">
                      {awardName(row) ?? "—"}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex flex-col items-start gap-1">
                        <span className="text-sm break-words text-text">
                          {row.tieBreakNote || "—"}
                        </span>
                        {hasNotes(row) && (
                          <Button
                            variant="text"
                            size="sm"
                            className="px-0!"
                            aria-expanded={open}
                            aria-controls={detailId}
                            onClick={() => toggle(row.teamId)}
                          >
                            {open ? "Ẩn nhận xét" : "Xem nhận xét"}
                            <span className="sr-only"> của {row.name}</span>
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {hasNotes(row) && (
                    <tr id={detailId} hidden={!open} className="bg-surface-page">
                      <td colSpan={6} className="px-4 py-3">
                        <div className="ui-enter">
                          <RowNotes row={row} />
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <section aria-label="Bảng xếp hạng dự thảo" className="md:hidden">
        <ul className="ui-stagger flex flex-col gap-3">
          {rows.map((row) => (
            <li
              key={row.teamId}
              className="flex flex-col gap-2 rounded-md border border-border bg-surface p-4 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <span className="inline-flex min-w-10 shrink-0 items-center justify-center rounded-md bg-surface-sunken px-2 py-1 font-semibold text-text tabular-nums">
                  <span className="sr-only">Hạng </span>
                  {formatRank(row.rank, rows)}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <h2 className="text-base font-semibold break-words text-text">{row.name}</h2>
                  <p className="text-sm text-muted">
                    Điểm trung bình{" "}
                    <span className="font-semibold text-text tabular-nums">
                      {row.score === null ? "chưa có" : <ScoreValue score={row.score} />}
                    </span>
                  </p>
                  <OutcomeBadge row={row} />
                  {awardName(row) !== null && (
                    <p className="text-sm break-words text-text">Danh hiệu: {awardName(row)}</p>
                  )}
                  {row.tieBreakNote && (
                    <p className="text-sm break-words text-text">Ghi chú: {row.tieBreakNote}</p>
                  )}
                </div>
              </div>
              {hasNotes(row) && (
                <details className="group">
                  <summary className="flex min-h-touch cursor-pointer list-none items-center gap-2 text-sm font-medium text-primary [&::-webkit-details-marker]:hidden">
                    <Icon
                      name="arrow-right"
                      className="transition-transform duration-(--duration-fast) group-open:rotate-90"
                    />
                    Xem nhận xét<span className="sr-only"> của {row.name}</span>
                  </summary>
                  <div className="pt-1">
                    <RowNotes row={row} />
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
