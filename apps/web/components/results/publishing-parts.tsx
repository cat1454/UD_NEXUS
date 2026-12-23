"use client";
// Các khối giao diện của SC-29 (T-184): bảng xếp hạng nhập kết quả, nhóm đồng điểm, xem trước hai lớp.
// Chỉ hiển thị dữ liệu backend trả về; thứ hạng không được tính lại ở đây.
import { Button } from "@/components/ui";

import {
  EMPTY_DRAFT,
  MAX_AWARD_TITLE_LENGTH,
  AWARDS,
  AWARD_LABELS,
  MAX_TEXT_LENGTH,
  OUTCOMES,
  OUTCOME_LABELS,
  moveItem,
  type DraftRow,
  type Outcome,
  type PreviewResponse,
  type RankingItem,
  type TieDraft,
} from "./publishing-logic";

const FIELD =
  "min-h-touch w-full rounded-md border border-border-control bg-surface px-3 py-2 text-base disabled:bg-surface-sunken";
const PANEL = "rounded-lg border border-border bg-surface p-4 shadow-sm";
const ERROR_TEXT = "mt-1 text-sm text-danger";
const scoreFormatter = new Intl.NumberFormat("vi-VN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

interface RankingTableProps {
  readonly items: readonly RankingItem[];
  readonly rows: Readonly<Record<string, DraftRow>>;
  readonly errors: Readonly<Record<string, string>>;
  readonly final?: boolean | undefined;
  readonly isLocked: boolean;
  readonly onChange: (teamId: string, patch: Partial<DraftRow>) => void;
}

export function RankingTable({
  final,
  items,
  rows,
  errors,
  isLocked,
  onChange,
}: RankingTableProps) {
  return (
    <div
      className="overflow-x-auto rounded-md border border-border"
      tabIndex={0}
      role="region"
      aria-label="Bảng xếp hạng, cuộn ngang được bằng bàn phím"
    >
      <table className="w-full min-w-[60rem] border-collapse text-left">
        <caption className="sr-only">
          Bảng xếp hạng theo điểm trung bình, kèm lựa chọn kết quả và nhận xét Hội đồng cho từng đội
        </caption>
        <thead className="bg-surface-sunken text-sm">
          <tr>
            <th scope="col" className="p-3">
              Hạng
            </th>
            <th scope="col" className="p-3">
              Đội
            </th>
            <th scope="col" className="p-3 text-right">
              Điểm TB
            </th>
            <th scope="col" className="p-3">
              Phá hòa
            </th>
            <th scope="col" className="p-3">
              Kết quả
            </th>
            <th scope="col" className="p-3">
              Nhận xét Hội đồng và tóm tắt công khai
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <RankingRow
              final={final}
              key={item.teamId}
              item={item}
              row={rows[item.teamId] ?? EMPTY_DRAFT}
              errors={errors}
              isLocked={isLocked}
              onChange={onChange}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface RankingRowProps {
  readonly item: RankingItem;
  readonly row: DraftRow;
  readonly errors: Readonly<Record<string, string>>;
  readonly final?: boolean | undefined;
  readonly isLocked: boolean;
  readonly onChange: (teamId: string, patch: Partial<DraftRow>) => void;
}

function RankingRow({ final, item, row, errors, isLocked, onChange }: RankingRowProps) {
  const id = item.teamId;
  const outcomeError = errors[`outcome:${id}`];
  const awardError = errors[`award:${id}`];
  const commentError = errors[`comment:${id}`];
  return (
    <tr className="border-t border-border align-top">
      <td className="p-3 font-semibold">{item.rank}</td>
      <th scope="row" className="p-3 font-medium">
        {item.teamName}
      </th>
      <td className="p-3 text-right tabular-nums">{scoreFormatter.format(item.averageScore)}</td>
      <td className="p-3 text-sm text-muted">
        {item.tieNeedsDecision ? "Đồng hạng, BTC quyết định thứ tự" : "Không"}
      </td>
      <td className="p-3">
        <label className="block text-sm font-medium" htmlFor={`outcome-${id}`}>
          Kết quả của {item.teamName}
        </label>
        <select
          id={`outcome-${id}`}
          className={FIELD}
          value={row.outcome}
          disabled={isLocked}
          aria-invalid={outcomeError !== undefined}
          aria-describedby={outcomeError ? `outcome-${id}-error` : undefined}
          onChange={(event) => onChange(id, { outcome: event.target.value as Outcome | "" })}
        >
          <option value="">Chọn kết quả</option>
          {OUTCOMES.filter(
            (o) => final === undefined || o !== (final ? "ADVANCED" : "AWARDED"),
          ).map((outcome) => (
            <option key={outcome} value={outcome}>
              {OUTCOME_LABELS[outcome]}
            </option>
          ))}
        </select>
        {outcomeError && (
          <p id={`outcome-${id}-error`} className={ERROR_TEXT}>
            {outcomeError}
          </p>
        )}
        {row.outcome === "AWARDED" && (
          <div className="mt-2">
            <label className="block text-sm font-medium" htmlFor={`award-${id}`}>
              Giải của {item.teamName}
            </label>
            <select
              id={`award-${id}`}
              className={FIELD}
              value={row.award}
              disabled={isLocked}
              aria-invalid={awardError !== undefined}
              aria-describedby={awardError ? `award-${id}-error` : undefined}
              onChange={(event) => onChange(id, { award: event.target.value as DraftRow["award"] })}
            >
              <option value="">Chọn giải</option>
              {AWARDS.map((award) => (
                <option key={award} value={award}>
                  {AWARD_LABELS[award]}
                </option>
              ))}
            </select>
            {row.award === "OTHER" && (
              <>
                <label className="mt-2 block text-sm font-medium" htmlFor={`award-title-${id}`}>
                  Tên giải của {item.teamName}
                </label>
                <input
                  id={`award-title-${id}`}
                  className={FIELD}
                  value={row.awardTitle}
                  maxLength={MAX_AWARD_TITLE_LENGTH}
                  disabled={isLocked}
                  aria-invalid={awardError !== undefined}
                  aria-describedby={awardError ? `award-${id}-error` : undefined}
                  onChange={(event) => onChange(id, { awardTitle: event.target.value })}
                />
              </>
            )}
            {awardError && (
              <p id={`award-${id}-error`} className={ERROR_TEXT}>
                {awardError}
              </p>
            )}
          </div>
        )}
      </td>
      <td className="p-3">
        <label className="block text-sm font-medium" htmlFor={`comment-${id}`}>
          Nhận xét Hội đồng cho {item.teamName} (chỉ đội này thấy)
        </label>
        <textarea
          id={`comment-${id}`}
          className={FIELD}
          rows={2}
          value={row.councilComment}
          maxLength={MAX_TEXT_LENGTH}
          disabled={isLocked}
          aria-invalid={commentError !== undefined}
          aria-describedby={commentError ? `comment-${id}-error` : undefined}
          onChange={(event) => onChange(id, { councilComment: event.target.value })}
        />
        {commentError && (
          <p id={`comment-${id}-error`} className={ERROR_TEXT}>
            {commentError}
          </p>
        )}
        {row.outcome !== "" && row.outcome !== "ELIMINATED" && (
          <div className="mt-2">
            <label className="block text-sm font-medium" htmlFor={`summary-${id}`}>
              Tóm tắt công khai của {item.teamName}
            </label>
            <textarea
              id={`summary-${id}`}
              className={FIELD}
              rows={2}
              value={row.publicSummary}
              maxLength={MAX_TEXT_LENGTH}
              disabled={isLocked}
              onChange={(event) => onChange(id, { publicSummary: event.target.value })}
            />
          </div>
        )}
      </td>
    </tr>
  );
}

interface TieSectionProps {
  readonly ties: readonly TieDraft[];
  readonly names: Readonly<Record<string, string>>;
  readonly isRequired: boolean;
  readonly errors: Readonly<Record<string, string>>;
  readonly isLocked: boolean;
  readonly onChange: (index: number, next: TieDraft) => void;
}

export function TieSection({
  ties,
  names,
  isRequired,
  errors,
  isLocked,
  onChange,
}: TieSectionProps) {
  if (ties.length === 0) return null;
  return (
    <section aria-labelledby="tie-heading" className="mt-6">
      <h2 id="tie-heading" className="text-xl">
        Đội đồng điểm
      </h2>
      <p className="mt-1 text-muted">
        {isRequired
          ? "Các đội dưới đây vẫn đồng điểm sau các tiêu chí phá hòa. Sắp xếp thứ tự và ghi lý do trước khi lưu. Thứ tự và lý do đã lưu không được tải lại, nên mỗi lần lưu lại cần nhập lại."
          : "Các đội dưới đây đồng điểm; ghi lý do nếu bạn thay đổi thứ tự."}
      </p>
      <div className="mt-3 flex flex-col gap-4">
        {ties.map((tie, index) => {
          const error = errors[`tie:${index}`];
          return (
            <div key={tie.teamIds.join("|")} className={PANEL}>
              <h3 className="text-base font-semibold">Nhóm đồng điểm {index + 1}</h3>
              <ol className="mt-2 flex flex-col gap-2">
                {tie.orderedTeamIds.map((teamId, position) => (
                  <li key={teamId} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-8 font-semibold">{position + 1}.</span>
                    <span className="min-w-40 flex-1">{names[teamId] ?? teamId}</span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      aria-disabled={isLocked || position === 0}
                      aria-label={`Đưa ${names[teamId] ?? teamId} lên trên`}
                      onClick={() =>
                        onChange(index, {
                          ...tie,
                          orderedTeamIds: moveItem(tie.orderedTeamIds, position, -1),
                        })
                      }
                    >
                      Lên
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      aria-disabled={isLocked || position === tie.orderedTeamIds.length - 1}
                      aria-label={`Đưa ${names[teamId] ?? teamId} xuống dưới`}
                      onClick={() =>
                        onChange(index, {
                          ...tie,
                          orderedTeamIds: moveItem(tie.orderedTeamIds, position, 1),
                        })
                      }
                    >
                      Xuống
                    </Button>
                  </li>
                ))}
              </ol>
              <label className="mt-3 block text-sm font-medium" htmlFor={`tie-reason-${index}`}>
                Lý do quyết định thứ tự nhóm {index + 1}
              </label>
              <textarea
                id={`tie-reason-${index}`}
                className={FIELD}
                rows={2}
                value={tie.reason}
                maxLength={MAX_TEXT_LENGTH}
                disabled={isLocked}
                aria-invalid={error !== undefined}
                aria-describedby={error ? `tie-reason-${index}-error` : undefined}
                onChange={(event) => onChange(index, { ...tie, reason: event.target.value })}
              />
              {error && (
                <p id={`tie-reason-${index}-error`} className={ERROR_TEXT}>
                  {error}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function PreviewPanels({ preview }: { readonly preview: PreviewResponse }) {
  return (
    <div className="mt-3 grid gap-4 lg:grid-cols-2">
      <div className={PANEL}>
        <h3 className="text-base font-semibold">Lớp 1 · Công khai</h3>
        <p className="text-sm text-muted">
          Chỉ đội đạt giải hoặc đi tiếp; không có điểm và thứ hạng.
        </p>
        {preview.publicLayer.length === 0 ? (
          <p className="mt-3 text-muted">Chưa có đội nào được hiển thị công khai.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-3">
            {preview.publicLayer.map((item) => (
              <li key={item.teamId}>
                <p className="font-medium">
                  {item.outcome === "AWARDED" ? (item.awardTitle ?? "Đạt giải") : "Đi tiếp"} ·{" "}
                  {item.teamName}
                </p>
                {item.publicSummary && <p className="text-sm">{item.publicSummary}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={PANEL}>
        <h3 className="text-base font-semibold">Lớp 2 · Thông báo riêng từng đội</h3>
        <p className="text-sm text-muted">Mỗi đội chỉ thấy kết quả và nhận xét của đội mình.</p>
        {preview.privateLayer.length === 0 ? (
          <p className="mt-3 text-muted">Chưa có thông báo nào.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-3">
            {preview.privateLayer.map((item) => (
              <li key={item.teamId}>
                <p className="font-medium">
                  {item.teamName} · {OUTCOME_LABELS[item.outcome]}
                  {item.outcome === "AWARDED" && item.awardTitle ? ` (${item.awardTitle})` : ""}
                </p>
                {item.councilComment && (
                  <p className="text-sm">Nhận xét Hội đồng: {item.councilComment}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
