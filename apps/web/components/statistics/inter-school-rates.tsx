import { DataTable } from "@/components/ui";
import type { RateRow } from "@/lib/admin/n11-statistics/endpoints";

import { formatPercent } from "./format";
import { ValueBar } from "./value-bar";

export function InterSchoolRates({
  rows,
  period,
}: {
  readonly rows: readonly RateRow[];
  /** Khoảng ngày đang áp dụng; bỏ trống khi số liệu không lọc theo ngày. */
  readonly period?: string;
}) {
  return (
    <DataTable
      caption={`Tỷ lệ đội liên trường theo trường${period === undefined ? "" : `, ${period}`}`}
      rows={rows}
      rowKey={(row) => row.universityId}
      columns={[
        { key: "name", header: "Trường", cell: (row) => row.universityName },
        { key: "inter", header: "Đội liên trường", numeric: true, cell: (row) => row.numerator },
        {
          key: "all",
          header: "Đội có thành viên của trường",
          numeric: true,
          cell: (row) => row.denominator,
        },
        {
          key: "rate",
          header: "Tỷ lệ",
          cell: (row) => <ValueBar share={row.value ?? 0} label={formatPercent(row.value)} />,
        },
      ]}
    />
  );
}
