import type { AdminN11Report } from "@/lib/admin/n11-statistics/endpoints";
import { interSchoolMatrix } from "@/lib/admin/n11-statistics/matrix";

const MIN_TINT_PERCENT = 8;
const MAX_TINT_PERCENT = 40;

/** Nền càng đậm khi càng nhiều đội; giới hạn 40% để chữ tối luôn đủ tương phản. */
function tint(count: number, max: number): string | undefined {
  if (count === 0) return undefined;
  const percent = MIN_TINT_PERCENT + (MAX_TINT_PERCENT - MIN_TINT_PERCENT) * (count / max);
  return `color-mix(in srgb, var(--color-primary) ${percent}%, var(--color-surface))`;
}

const HEADER_CLASS =
  "sticky top-0 border-b border-border-control bg-surface-sunken px-3 py-2 text-sm";

export function InterSchoolMatrix(
  props: Pick<AdminN11Report, "universities" | "pairs"> & { readonly period: string },
) {
  const max = Math.max(1, ...props.pairs.map((pair) => pair.teamCount));
  return (
    <div
      role="region"
      aria-label="Ma trận đội liên trường"
      tabIndex={0}
      // `relative` giữ chữ ẩn cho trình đọc màn hình trong khung cuộn, không làm trang tràn ngang.
      className="relative isolate max-h-[36rem] overflow-auto rounded-md border border-border bg-surface"
    >
      <table className="w-full border-collapse text-left">
        <caption className="px-4 py-3 text-left text-sm text-muted">
          <span className="block font-medium text-text">Đội liên trường, {props.period}</span>
          Mỗi ô là số đội có thành viên của cả hai trường, nền càng đậm là càng nhiều đội. Dấu – là
          cùng một trường. Đội từ ba trường trở lên có mặt ở nhiều ô, nên đừng cộng các ô để ra tổng
          số đội.
        </caption>
        <thead>
          <tr>
            <th scope="col" className={`${HEADER_CLASS} left-0 z-2`}>
              Trường
            </th>
            {props.universities.map((university) => (
              <th
                key={university.universityId}
                scope="col"
                className={`${HEADER_CLASS} z-1 text-center font-mono`}
              >
                <abbr title={university.name} className="no-underline">
                  {university.code}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {interSchoolMatrix(props).map(({ university, cells }) => (
            <tr key={university.universityId} className="border-b border-border last:border-b-0">
              <th
                scope="row"
                className="sticky left-0 z-1 max-w-44 min-w-32 border-r border-border bg-surface px-3 py-2 text-sm font-medium sm:max-w-none sm:min-w-40"
              >
                <span className="block font-mono">{university.code}</span>
                <span className="block font-normal text-muted">{university.name}</span>
              </th>
              {cells.map((count, index) => (
                <td
                  key={props.universities[index]!.universityId}
                  className="min-w-14 px-3 py-2 text-center text-text tabular-nums"
                  style={{ backgroundColor: count === null ? undefined : tint(count, max) }}
                >
                  {count === null ? (
                    <span className="text-muted">
                      <span aria-hidden="true">–</span>
                      <span className="sr-only">cùng trường</span>
                    </span>
                  ) : (
                    count
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
