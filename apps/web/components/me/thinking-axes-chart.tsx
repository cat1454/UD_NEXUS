"use client";
// Biểu đồ 4 trục tư duy (SC-06, QT11): SVG trực quan kèm bảng số liệu truy cập được cho trình đọc màn hình.
import type { DropAxis } from "@ud-nexus/core";
import Link from "next/link";

import { actionStyles } from "@/components/ui/action-styles";
import { Icon } from "@/components/ui/icons";
import type { ThinkingAxesData, ThinkingAxisItem } from "@/lib/me/profile-api-client";

const AXIS_LABELS: Record<DropAxis, { readonly full: string; readonly short: string }> = {
  TECH_DATA: { full: "Công nghệ / Dữ liệu", short: "Công nghệ" },
  BUSINESS_MODEL: { full: "Kinh doanh / Mô hình", short: "Kinh doanh" },
  PEOPLE_EXPERIENCE: { full: "Con người / Trải nghiệm", short: "Con người" },
  OPERATIONS_POLICY: { full: "Nghiệp vụ / Chính sách", short: "Nghiệp vụ" },
};

const AXIS_ORDER: readonly DropAxis[] = [
  "TECH_DATA",
  "BUSINESS_MODEL",
  "PEOPLE_EXPERIENCE",
  "OPERATIONS_POLICY",
];

// Vị trí 4 đỉnh trên hình thoi radar (trên, phải, dưới, trái) trong viewBox 240x240, tâm (120, 120), bán kính tối đa 74.
const CENTER = 120;
const MAX_RADIUS = 74;
const VECTORS: ReadonlyArray<{
  readonly dx: number;
  readonly dy: number;
  readonly tx: number;
  readonly ty: number;
  readonly anchor: "middle" | "start" | "end";
}> = [
  { dx: 0, dy: -1, tx: 120, ty: 26, anchor: "middle" },
  { dx: 1, dy: 0, tx: 198, ty: 124, anchor: "start" },
  { dx: 0, dy: 1, tx: 120, ty: 222, anchor: "middle" },
  { dx: -1, dy: 0, tx: 42, ty: 124, anchor: "end" },
];

function orderedAxes(items: readonly ThinkingAxisItem[]): ThinkingAxisItem[] {
  const map = new Map(items.map((item) => [item.axis, item]));
  return AXIS_ORDER.map((axis) => map.get(axis) ?? { axis, score: 0, count: 0, normalized: 0 });
}

function buildPolygonPoints(ratios: readonly number[]): string {
  return ratios
    .map((ratio, index) => {
      const vec = VECTORS[index]!;
      const r = Math.max(0.08, Math.min(1, ratio)) * MAX_RADIUS;
      const x = (CENTER + vec.dx * r).toFixed(1);
      const y = (CENTER + vec.dy * r).toFixed(1);
      return `${x},${y}`;
    })
    .join(" ");
}

function buildRingPoints(scale: number): string {
  const r = MAX_RADIUS * scale;
  return VECTORS.map(
    (vec) => `${(CENTER + vec.dx * r).toFixed(1)},${(CENTER + vec.dy * r).toFixed(1)}`,
  ).join(" ");
}

export function ThinkingAxesChart({
  thinkingAxes,
  hideAction = false,
}: {
  readonly thinkingAxes: ThinkingAxesData;
  readonly hideAction?: boolean;
}) {
  const axes = orderedAxes(thinkingAxes.axes);

  if (thinkingAxes.totalSessions === 0) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-start gap-3 py-1">
          <span
            aria-hidden="true"
            className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-muted"
          >
            <Icon name="info" className="size-4" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="text-sm font-medium text-text">Chưa có dữ liệu 4 trục tư duy</p>
            <p className="text-sm text-muted">
              {hideAction
                ? "Chưa có phiên thảo luận nào được tổng hợp trên hồ sơ này."
                : "Tham gia Phiên ghép đội để hệ thống tự động tổng hợp góc nhìn tư duy qua từng phiên."}
            </p>
            {!hideAction && (
              <div className="pt-0.5">
                <Link href={{ pathname: "/drop" }} className={actionStyles("text", "sm")}>
                  Khám phá Phiên ghép đội
                </Link>
              </div>
            )}
          </div>
        </div>
        <div className="sr-only">
          <table>
            <caption>Bảng số liệu 4 trục tư duy (0 phiên)</caption>
            <thead>
              <tr>
                <th scope="col">Trục tư duy</th>
                <th scope="col">Số lượt</th>
                <th scope="col">Mức độ</th>
              </tr>
            </thead>
            <tbody>
              {axes.map((item) => (
                <tr key={item.axis}>
                  <th scope="row">{AXIS_LABELS[item.axis].full}</th>
                  <td>{item.count}</td>
                  <td>{item.normalized}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  const polygonPoints = buildPolygonPoints(axes.map((item) => item.normalized / 100));

  return (
    <div className="grid gap-5 sm:grid-cols-[300px_minmax(0,1fr)] sm:items-center">
      <div className="flex flex-col items-center justify-center rounded-md border border-border bg-surface-page p-3">
        <svg
          // Nới 60 đơn vị mỗi bên để nhãn trục trái/phải (neo end/start) không bị cắt.
          viewBox="-60 0 360 240"
          className="h-auto w-full max-w-[300px]"
          role="img"
          aria-label={`Biểu đồ radar 4 trục tư duy tổng hợp từ ${thinkingAxes.totalSessions} phiên ghép đội`}
        >
          {[0.25, 0.5, 0.75, 1].map((scale) => (
            <polygon
              key={scale}
              points={buildRingPoints(scale)}
              fill="none"
              stroke="var(--color-border)"
              strokeWidth="1"
            />
          ))}
          {VECTORS.map((vec, index) => (
            <line
              key={AXIS_ORDER[index]}
              x1={CENTER}
              y1={CENTER}
              x2={CENTER + vec.dx * MAX_RADIUS}
              y2={CENTER + vec.dy * MAX_RADIUS}
              stroke="var(--color-border)"
              strokeWidth="1"
            />
          ))}
          <polygon
            points={polygonPoints}
            fill="var(--color-primary)"
            fillOpacity="0.2"
            stroke="var(--color-primary)"
            strokeWidth="2"
          />
          {axes.map((item, index) => {
            const vec = VECTORS[index]!;
            const r = Math.max(0.08, Math.min(1, item.normalized / 100)) * MAX_RADIUS;
            return (
              <circle
                key={item.axis}
                cx={CENTER + vec.dx * r}
                cy={CENTER + vec.dy * r}
                r="3.5"
                fill="var(--color-primary)"
              />
            );
          })}
          {axes.map((item, index) => {
            const vec = VECTORS[index]!;
            return (
              <text
                key={item.axis}
                x={vec.tx}
                y={vec.ty}
                textAnchor={vec.anchor}
                fontSize="11"
                fontWeight="600"
                fill="var(--color-text)"
              >
                {AXIS_LABELS[item.axis].short}
              </text>
            );
          })}
        </svg>
        <p className="mt-1 text-xs text-muted">
          Tổng hợp từ {thinkingAxes.totalSessions} phiên đã xác nhận
        </p>
      </div>

      <div className="min-w-0 overflow-x-auto rounded-md border border-border bg-surface">
        <table className="w-full border-collapse text-left text-sm">
          <caption className="border-b border-border px-3 py-2 text-left font-medium text-text">
            Bảng số liệu 4 trục tư duy ({thinkingAxes.totalSessions} phiên)
          </caption>
          <thead>
            <tr className="border-b border-border bg-surface-page text-muted">
              <th scope="col" className="px-3 py-2 font-medium">
                Trục tư duy
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Số lượt
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Mức độ
              </th>
            </tr>
          </thead>
          <tbody>
            {axes.map((item) => (
              <tr key={item.axis} className="border-b border-border last:border-b-0">
                <th scope="row" className="px-3 py-2 font-medium text-text">
                  {AXIS_LABELS[item.axis].full}
                </th>
                <td className="px-3 py-2 text-right font-mono tabular-nums text-muted">
                  {item.count}
                </td>
                <td className="px-3 py-2 text-right font-mono tabular-nums text-text">
                  {item.normalized}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
