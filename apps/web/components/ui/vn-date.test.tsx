import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DeadlineStrip } from "./deadline-strip";
import { groupByVnDay, vnCalendarDays, vnDateParts, vnDayIndex, vnDayLabel } from "./vn-date";

const NOW = Date.parse("2026-12-28T06:00:00Z");

describe("ngày giờ GMT+7", () => {
  it("mốc sau 17:00 UTC thuộc ngày hôm sau ở Việt Nam", () => {
    expect(vnDateParts("2026-12-31T17:30:00Z")).toEqual({ day: 1, month: 1, time: "00:30" });
    expect(vnDayIndex(Date.parse("2026-12-31T17:30:00Z"))).toBe(
      vnDayIndex(Date.parse("2027-01-01T10:00:00Z")),
    );
  });

  it("chuỗi thời gian sai trả null", () => {
    expect(vnDateParts("không phải ngày")).toBeNull();
    expect(vnDayLabel("sai", NOW)).toBeNull();
  });

  it("dải ngày bắt đầu từ hôm nay và sang tháng đúng thứ", () => {
    const days = vnCalendarDays(NOW, 5);
    expect(days.map((d) => `${d.weekday} ${d.day}/${d.month}`)).toEqual([
      "T2 28/12",
      "T3 29/12",
      "T4 30/12",
      "T5 31/12",
      "T6 1/1",
    ]);
  });
});

describe("tiêu đề ngày và nhóm theo ngày", () => {
  it("gọi tên hôm nay, ngày mai; ngày khác ghi đủ ngày tháng năm", () => {
    expect(vnDayLabel("2026-12-28T10:00:00Z", NOW)).toEqual({ day: "Hôm nay", weekday: "Thứ Hai" });
    expect(vnDayLabel("2026-12-29T10:00:00Z", NOW)?.day).toBe("Ngày mai");
    expect(vnDayLabel("2027-01-05T10:00:00Z", NOW)).toEqual({
      day: "5 tháng 1, 2027",
      weekday: "Thứ Ba",
    });
  });

  it("gom mục liền nhau cùng ngày, trả null khi danh sách không xếp theo ngày", () => {
    const [a, b, c] = ["2026-12-29T01:00:00Z", "2026-12-29T09:00:00Z", "2026-12-30T01:00:00Z"];
    expect(groupByVnDay([a, b, c], (iso) => iso)?.map((g) => g.items.length)).toEqual([2, 1]);
    expect(groupByVnDay([a, c, b], (iso) => iso)).toBeNull();
  });
});

describe("DeadlineStrip", () => {
  it("đánh dấu hôm nay, đọc tên từng hạn và bỏ hạn ngoài ba tuần", () => {
    const entry = { kind: "open", color: "red" } as const;
    const html = renderToStaticMarkup(
      <DeadlineStrip
        label="Hạn trong ba tuần tới"
        nowMs={NOW}
        entries={[
          { ...entry, key: "a", iso: "2026-12-31T10:00:00Z", label: "Hạn đăng ký: A" },
          { ...entry, key: "b", iso: "2027-03-01T10:00:00Z", label: "Hạn đăng ký: B" },
        ]}
      />,
    );
    expect(html.match(/<li/g)).toHaveLength(21);
    expect(html.match(/aria-current="date"/g)).toHaveLength(1);
    expect(html).toContain('<span class="sr-only">Hạn đăng ký: A</span>');
    expect(html).not.toContain("Hạn đăng ký: B");
  });
});
