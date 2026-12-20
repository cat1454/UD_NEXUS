import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { GuestFaq, GuestFeatures, GuestFinalCta, GuestJourney } from "./guest-landing";
import { pickOpenCompetitions } from "./open-competitions";

const NOW = Date.parse("2026-12-20T08:00:00Z");
const item = (slug: string, registrationDeadline: string) => ({ slug, registrationDeadline });

it("chỉ giữ cuộc thi còn hạn đăng ký theo giờ máy chủ, giữ thứ tự API", () => {
  const body = {
    data: [
      item("da-qua-han", "2026-12-20T07:59:59Z"),
      item("dung-luc-nay", "2026-12-20T08:00:00Z"),
      item("gan-nhat", "2026-12-21T00:00:00Z"),
      item("sau-do", "2027-01-05T00:00:00Z"),
    ],
  };
  expect(pickOpenCompetitions(body, NOW).map((c) => c.slug)).toEqual(["gan-nhat", "sau-do"]);
});

it("phản hồi lạ không làm vỡ trang chủ", () => {
  for (const body of [null, "x", {}, { data: "x" }]) {
    expect(pickOpenCompetitions(body, NOW)).toEqual([]);
  }
});

it("các mục giới thiệu có tiêu đề riêng, bước đọc được thứ tự cho trình đọc màn hình", () => {
  const html = renderToStaticMarkup(
    <>
      <GuestFeatures />
      <GuestJourney />
      <GuestFaq />
      <GuestFinalCta />
    </>,
  );
  for (const id of ["tinh-nang", "hanh-trinh", "hoi-dap", "bat-dau"]) {
    expect(html).toContain(`aria-labelledby="${id}"`);
    expect(html).toContain(`id="${id}"`);
  }
  expect(html.match(/<details/g)).toHaveLength(6);
  expect(html).toContain("Bước 4: </span>Nhận kết quả");
});

it("lời mời cuối trang không trùng tên với hai nút ở hero", () => {
  const html = renderToStaticMarkup(<GuestFinalCta />);
  expect(html).toContain('href="/login"');
  expect(html).toContain('href="/competitions"');
  expect(html).not.toContain(">Đăng nhập bằng Google<");
  expect(html).not.toContain(">Khám phá cuộc thi<");
});
