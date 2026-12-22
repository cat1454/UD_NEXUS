import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { GuestFeatures, GuestMoreFeatures } from "./guest-features";
import { GuestFaq, GuestFinalCta, GuestJourney } from "./guest-landing";
import { loadOpenCompetitions, pickOpenCompetitions } from "./open-competitions";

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
      <GuestMoreFeatures />
      <GuestJourney />
      <GuestFaq />
      <GuestFinalCta />
    </>,
  );
  for (const id of ["tinh-nang", "dong-hanh", "hanh-trinh", "hoi-dap", "bat-dau"]) {
    expect(html).toContain(`aria-labelledby="${id}"`);
    expect(html).toContain(`id="${id}"`);
  }
  expect(html.match(/aria-expanded="false"/g)).toHaveLength(6);
  expect(html).not.toContain("<summary");
  expect(html).toContain("Bước 4: </span>Nhận kết quả");
});

it("không hứa giờ ghép đội cố định, hình minh họa ẩn với trình đọc màn hình", () => {
  const features = renderToStaticMarkup(
    <>
      <GuestFeatures />
      <GuestMoreFeatures />
    </>,
  );
  const html = features + renderToStaticMarkup(<GuestJourney />);
  expect(html).not.toContain("20:00");
  expect(features.match(/data-illustration="true"/g)).toHaveLength(4);
  expect(features.match(/aria-hidden="true" data-illustration="true"/g)).toHaveLength(4);
  expect(features.match(/<h3/g)).toHaveLength(7);
  expect(features).toContain('href="/feed"');
});

it("lời mời cuối trang dùng cùng tên nút đăng nhập với hero, tên nút cuộc thi thì khác", async () => {
  const { GuestHero } = await import("./guest-hero");
  const html = renderToStaticMarkup(<GuestFinalCta />);
  expect(html).toContain('href="/login"');
  expect(html).toContain('href="/competitions"');
  expect(html).toContain("Bắt đầu hành trình của bạn</a>");
  expect(renderToStaticMarkup(<GuestHero />)).toContain("Bắt đầu hành trình của bạn</a>");
  expect(html).not.toContain(">Khám phá cuộc thi<");
});

it("dải cuộc thi: còn bao nhiêu ngày đăng ký, cảnh báo khi dưới 72 giờ", async () => {
  const { registrationLeft } = await import("./open-competitions-marquee");
  const now = Date.parse("2026-12-20T08:00:00Z");
  expect(registrationLeft("2026-12-25T09:00:00Z", now)).toEqual({
    text: "Còn 5 ngày",
    soon: false,
  });
  expect(registrationLeft("2026-12-22T09:00:00Z", now)).toEqual({ text: "Còn 2 ngày", soon: true });
  expect(registrationLeft("2026-12-20T20:00:00Z", now)).toEqual({
    text: "Còn dưới 1 ngày",
    soon: true,
  });
});

it("chọn vai trò: bốn tab, mỗi vai trò ba việc, việc chưa làm gắn Sắp có", async () => {
  const { RolePicker } = await import("./role-picker");
  const html = renderToStaticMarkup(<RolePicker />);
  expect(html.match(/role="tab"/g)).toHaveLength(4);
  expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
  expect(html).toContain('role="tabpanel"');
  for (const label of ["Sinh viên", "Cố vấn", "Giám khảo", "Ban tổ chức"])
    expect(html).toContain(label);
});

it("hero của khách giữ hai nút cho mèo đậu và hình đội chỉ để trang trí", async () => {
  const { GuestHero } = await import("./guest-hero");
  const html = renderToStaticMarkup(<GuestHero />);
  expect(html.match(/data-perch="action"/g)).toHaveLength(2);
  expect(html).toContain('href="/competitions"');
  expect(html).toContain('href="/login"');
  expect(html).toMatch(/<div aria-hidden="true"[^>]*>.*Đội liên trường/);
  expect(html).not.toContain("DUT · UTE · SMP");
  expect(html).toContain("3 thành viên · 3 trường");
  expect(html.match(/src="[^"]*schools[^"]*"/g)?.length).toBeGreaterThanOrEqual(9);
});

it("mỗi lượt có 1 đến 5 thành viên, có lượt cả đội cùng một trường, không ai đè lên nhau", async () => {
  const { describeTeam, memberPoints, pickTeam, ringPoint, teamSchools } =
    await import("./team-forming-layout");
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const sizes = new Set<number>();
  let sameSchool = 0;
  let previous: readonly number[] = [0, 3, 6];
  for (let i = 0; i < 400; i++) {
    const team = pickTeam(previous, random);
    expect(team.length).toBeGreaterThanOrEqual(1);
    expect(team.length).toBeLessThanOrEqual(5);
    expect(team.every((s) => s >= 0 && s < 9)).toBe(true);
    expect(team.join()).not.toBe(previous.join());
    sizes.add(team.length);
    if (team.length > 1 && teamSchools(team).length === 1) sameSchool++;
    // Logo rộng 12cqi: tâm cách nhau ít nhất 12cqi thì không đè, kể cả với 9 logo trên vòng.
    const points = [
      ...memberPoints(team.length),
      ...Array.from({ length: 9 }, (_, s) => ringPoint(s)),
    ];
    for (let a = 0; a < points.length; a++)
      for (let b = a + 1; b < points.length; b++) {
        const [ax, ay] = points[a]!;
        const [bx, by] = points[b]!;
        expect(Math.hypot(ax - bx, ay - by)).toBeGreaterThanOrEqual(12);
      }
    previous = team;
  }
  expect([...sizes].sort()).toEqual([1, 2, 3, 4, 5]);
  expect(sameSchool).toBeGreaterThan(0);
  expect(describeTeam([4, 4, 4])).toEqual({
    title: "Đội cùng trường",
    status: "3 thành viên · 1 trường",
  });
  expect(describeTeam([0, 3, 3, 6])).toEqual({
    title: "Đội liên trường",
    status: "4 thành viên · 3 trường",
  });
  expect(describeTeam([2]).status).toBe("Đang tìm thêm thành viên");
});

it("đọc trang sau nếu 10 cuộc thi đầu đều hết hạn", async () => {
  const response = (data: unknown[]) =>
    Response.json(
      { data, meta: { totalPages: 2 } },
      { headers: { Date: new Date(NOW).toUTCString() } },
    );
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response(Array(10).fill(item("cu", "2026-12-19T00:00:00Z"))))
    .mockResolvedValueOnce(response([item("moi", "2026-12-21T00:00:00Z")]));
  vi.stubGlobal("fetch", fetch);
  try {
    expect(await loadOpenCompetitions()).toMatchObject({ kind: "ready", items: [{ slug: "moi" }] });
    expect(fetch.mock.calls[1]?.[0]).toContain("page=2");
  } finally {
    vi.unstubAllGlobals();
  }
});
