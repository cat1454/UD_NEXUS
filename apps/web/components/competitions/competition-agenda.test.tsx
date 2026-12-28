import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { competitionColor } from "@/lib/competition-color";

import { CompetitionList } from "./competition-list";
import type { CompetitionCardItem } from "./portal-model";

const SERVER_TIME = "2026-12-28T06:00:00Z";
const ITEM = {
  id: "019b1000-0000-7000-8000-000000000301",
  slug: "cuoc-thi-a",
  title: "Cuộc thi A",
  template: "HACKATHON",
  status: "PUBLISHED",
  field: "Du lịch số",
  registrationDeadline: "2027-01-02T13:00:00Z",
  nextDropSessionAt: null,
  interSchoolRequirement: { required: false, minUniversities: 1, minTeamSize: 2, maxTeamSize: 5 },
  organizerUnit: {
    id: "u",
    name: "Đoàn trường",
    university: { id: "dut", code: "DUT", name: "Trường Đại học Bách khoa" },
  },
} as unknown as CompetitionCardItem;

const render = (isAgenda: boolean) =>
  renderToStaticMarkup(
    <CompetitionList
      items={[ITEM]}
      view="card"
      isPast={false}
      isAgenda={isAgenda}
      caption="Cuộc thi"
      serverTime={SERVER_TIME}
      serverOffsetMs={0}
    />,
  );

it("người đã đăng nhập thấy danh sách gom theo ngày, mỗi cuộc thi có ô hình riêng", () => {
  const html = render(true);
  expect(html).toContain(competitionColor(ITEM.id));
  expect(html).toContain("2 tháng 1, 2027");
  expect(html).toContain("Hạn đăng ký 20:00");
  expect(html).toContain('data-competition-logo="initials"');
  expect(html).toContain('href="/competitions/cuoc-thi-a"');
  expect(html).toContain('role="timer"');
  expect(html).toContain("Chưa có lịch ghép đội");
});

it("khách thấy dạng thẻ, vẫn có ô hình riêng của cuộc thi", () => {
  const html = render(false);
  expect(html).toContain("<article");
  expect(html).toContain(competitionColor(ITEM.id));
});
