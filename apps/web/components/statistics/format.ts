const PERCENT = new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1 });
const DECIMAL = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });

export const NO_DATA = "Chưa có dữ liệu";

export const formatPercent = (value: number | null) =>
  value === null ? NO_DATA : PERCENT.format(value);

export const formatNumber = (value: number | null) =>
  value === null ? NO_DATA : DECIMAL.format(value);

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Ngày hợp lệ từ URL hoặc ô chọn ngày; giá trị khác trả chuỗi rỗng. */
export function parseDateParam(value: string | null): string {
  if (value === null || !DATE_PATTERN.test(value)) return "";
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : "";
}

/** Khoảng ngày GMT+7, bao gồm trọn ngày cuối, thành tham số của API-129. */
export function dateRangeQuery(from: string, to: string): string {
  const params = new URLSearchParams();
  if (from !== "") params.set("from", `${from}T00:00:00.000+07:00`);
  if (to !== "") params.set("to", `${to}T23:59:59.999+07:00`);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}
