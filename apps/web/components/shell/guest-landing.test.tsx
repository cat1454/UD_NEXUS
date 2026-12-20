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

it("băng chuyền có bản lặp ẩn với trình đọc màn hình và nút tạm dừng", async () => {
  const { ShowcaseMarquee } = await import("./showcase-marquee");
  const html = renderToStaticMarkup(<ShowcaseMarquee />);
  expect(html.match(/<ul/g)).toHaveLength(6);
  expect(html.match(/<ul[^>]*aria-hidden="true"/g)).toHaveLength(3);
  expect(html).toContain('aria-label="Tạm dừng băng chuyền"');
  expect(html).toContain("Hackathon 48h");
});

it("hero của khách giữ hai nút cho mèo đậu và hình đội chỉ để trang trí", async () => {
  const { GuestHero } = await import("./guest-hero");
  const html = renderToStaticMarkup(<GuestHero />);
  expect(html.match(/data-perch="action"/g)).toHaveLength(2);
  expect(html).toContain('href="/competitions"');
  expect(html).toContain('href="/login"');
  expect(html).toMatch(/<div aria-hidden="true"[^>]*>.*Đội liên trường/);
  expect(html).toContain("DUT · UTE · SMP");
  expect(html.match(/src="[^"]*schools[^"]*"/g)?.length).toBeGreaterThanOrEqual(9);
});

it("mỗi lượt ghép 1 đến 5 trường, khác lượt trước, và không trường nào đè lên nhau", async () => {
  const { layout, pickGroup, groupTitle } = await import("./team-forming-layout");
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const sizes = new Set<number>();
  let previous: readonly number[] = [0, 3, 6];
  for (let i = 0; i < 300; i++) {
    const group = pickGroup(previous, random);
    expect(group.length).toBeGreaterThanOrEqual(1);
    expect(group.length).toBeLessThanOrEqual(5);
    expect(new Set(group).size).toBe(group.length);
    expect(group.join()).not.toBe(previous.join());
    sizes.add(group.length);
    const points = layout(group);
    for (let a = 0; a < points.length; a++)
      for (let b = a + 1; b < points.length; b++) {
        const [ax, ay] = points[a]!;
        const [bx, by] = points[b]!;
        // Logo rộng 12cqi: tâm cách nhau ít nhất 12cqi thì không đè.
        expect(Math.hypot(ax - bx, ay - by)).toBeGreaterThanOrEqual(12);
      }
    previous = group;
  }
  expect([...sizes].sort()).toEqual([1, 2, 3, 4, 5]);
  expect(groupTitle(1)).toBe("Đội cùng trường");
  expect(groupTitle(4)).toBe("Đội liên trường");
});
