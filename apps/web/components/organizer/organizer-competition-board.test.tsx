import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { OrganizerCompetitionBoard, type OrganizerBoardItem } from "./organizer-competition-board";

const item = (id: string, title: string): OrganizerBoardItem => ({
  id,
  title,
  slug: id,
  bannerUrl: null,
  status: "PUBLISHED",
  unitName: "Đoàn trường",
  registrationDeadline: "2027-01-02T13:00:00Z",
  teamCount: 12,
  roundCount: 3,
});

it("chọn sẵn cuộc thi đầu, mỗi cuộc thi vẫn có liên kết Quản trị riêng", () => {
  const html = renderToStaticMarkup(
    <OrganizerCompetitionBoard items={[item("a", "Cuộc thi A"), item("b", "Cuộc thi B")]} />,
  );
  expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  for (const [id, title] of [
    ["a", "Cuộc thi A"],
    ["b", "Cuộc thi B"],
  ] as const) {
    expect(html).toContain(`aria-label="Quản trị ${title}"`);
    expect(html).toContain(`href="/organizer/competitions/${id}"`);
  }
  expect(html).toContain("02/01/2027");
  expect(html).toContain('aria-label="Xác minh sinh viên: Cuộc thi A"');
  expect(html).not.toContain('aria-label="Xác minh sinh viên: Cuộc thi B"');
});

it("không có cuộc thi thì không vẽ khung trống", () => {
  expect(renderToStaticMarkup(<OrganizerCompetitionBoard items={[]} />)).toBe("");
});
