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

const viDate = (value: string) => value.split("-").reverse().join("/");

/** Khoảng ngày đang áp dụng, ghi cạnh từng khối số liệu và tệp xuất. */
export function describePeriod(from: string, to: string): string {
  if (from !== "" && to !== "") return `từ ${viDate(from)} đến hết ${viDate(to)}`;
  if (from !== "") return `từ ${viDate(from)} đến nay`;
  if (to !== "") return `đến hết ${viDate(to)}`;
  return "toàn bộ thời gian";
}

const vnDateKey = (iso: string | null) =>
  iso === null ? "" : new Date(Date.parse(iso) + 7 * 3_600_000).toISOString().slice(0, 10);

/** Khoảng ngày của chính số liệu máy chủ trả về. */
export function describeReportPeriod(period: {
  readonly from: string | null;
  readonly to: string | null;
}): string {
  return describePeriod(vnDateKey(period.from), vnDateKey(period.to));
}

/** Khoảng ngày GMT+7, bao gồm trọn ngày cuối, thành tham số của API-129. */
export function dateRangeQuery(from: string, to: string): string {
  const params = new URLSearchParams();
  if (from !== "") params.set("from", `${from}T00:00:00.000+07:00`);
  if (to !== "") params.set("to", `${to}T23:59:59.999+07:00`);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}
