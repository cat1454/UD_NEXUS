import { DataTable } from "@/components/ui";
import type { RateRow } from "@/lib/admin/n11-statistics/endpoints";

import { formatPercent } from "./format";
import { ValueBar } from "./value-bar";

export function InterSchoolRates({ rows }: { readonly rows: readonly RateRow[] }) {
  return (
    <DataTable
      caption="Tỷ lệ đội liên trường theo trường"
      rows={rows}
      rowKey={(row) => row.universityId}
      columns={[
        { key: "name", header: "Trường", cell: (row) => row.universityName },
        { key: "inter", header: "Đội liên trường", numeric: true, cell: (row) => row.numerator },
        { key: "all", header: "Tổng số đội", numeric: true, cell: (row) => row.denominator },
        {
          key: "rate",
          header: "Tỷ lệ",
          cell: (row) => <ValueBar share={row.value ?? 0} label={formatPercent(row.value)} />,
        },
      ]}
    />
  );
}
