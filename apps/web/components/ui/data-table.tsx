// Bảng (design-system.md §6): tiêu đề cột dính khi cuộn, có caption cho trình đọc màn hình. Dưới `md`
// (768 px) chuyển thành danh sách thẻ, mỗi thẻ ghi nhãn cột cạnh giá trị. Chọn hàng bằng bàn phím
// làm cùng màn hình cần thao tác hàng loạt.
import type { ReactNode } from "react";

import { cx } from "./cx";

export interface DataTableColumn<Row> {
  readonly key: string;
  readonly header: string;
  /**
   * Nội dung ô. Được gọi hai lần mỗi hàng (bảng và bản thẻ cho màn hình hẹp, chỉ một bản hiển thị),
   * nên phải là hàm thuần và không đặt `id` cố định bên trong.
   */
  readonly cell: (row: Row) => ReactNode;
  /** Căn phải cho cột số. */
  readonly numeric?: boolean;
}

export interface DataTableProps<Row> {
  /** Mô tả ngắn nội dung bảng; bắt buộc để trình đọc màn hình biết bảng nói về gì. */
  readonly caption: string;
  readonly columns: readonly DataTableColumn<Row>[];
  readonly rows: readonly Row[];
  readonly rowKey: (row: Row) => string;
  /** Nội dung khi không có hàng nào. */
  readonly empty?: ReactNode;
  /** Ẩn caption khỏi mắt nhưng vẫn cho trình đọc màn hình đọc. */
  readonly hideCaption?: boolean;
}

export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  empty = "Chưa có dữ liệu.",
  hideCaption = false,
}: DataTableProps<Row>) {
  if (rows.length === 0) {
    return (
      <div className="rounded-md border border-border bg-surface p-4 text-muted">
        <p className={cx("font-medium text-text", hideCaption && "sr-only")}>{caption}</p>
        <p>{empty}</p>
      </div>
    );
  }
  return (
    <>
      {/* Vùng cuộn nhận focus để người dùng bàn phím cuộn được (axe scrollable-region-focusable). */}
      <div
        role="region"
        aria-label={caption}
        tabIndex={0}
        className="relative isolate hidden max-h-[28rem] overflow-auto rounded-md border border-border bg-surface md:block"
      >
        <table className="w-full border-collapse text-left">
          <caption
            className={cx("px-4 py-3 text-left font-medium text-text", hideCaption && "sr-only")}
          >
            {caption}
          </caption>
          <thead className="sticky top-0 z-(--z-sticky) bg-surface-sunken">
            <tr>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={cx(
                    "border-b border-border-control px-4 py-2 text-sm font-semibold text-text",
                    column.numeric && "text-right",
                  )}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                className="border-b border-border transition-colors duration-(--duration-fast) last:border-b-0 hover:bg-primary-subtle/35"
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={cx(
                      "px-4 py-3 align-top",
                      column.numeric && "text-right tabular-nums",
                    )}
                  >
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section aria-label={caption} className="flex flex-col gap-3 md:hidden">
        {!hideCaption && <p className="font-medium text-text">{caption}</p>}
        <ul className="flex flex-col gap-3">
          {rows.map((row) => (
            <li
              key={rowKey(row)}
              className="rounded-md border border-border bg-surface p-4 shadow-sm"
            >
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
                {columns.map((column) => (
                  <div key={column.key} className="contents">
                    <dt className="text-sm text-muted">{column.header}</dt>
                    <dd className={cx(column.numeric && "tabular-nums")}>{column.cell(row)}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
