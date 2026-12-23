import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { ReceivedInvitationsView } from "./received-invitations-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const NOW = Date.parse("2026-12-20T05:00:00.000Z");

it("mỗi lời mời có loại, tên, hạn và nút nhận riêng", () => {
  const html = renderToStaticMarkup(
    <ReceivedInvitationsView
      nowMs={NOW}
      invitations={[
        {
          id: "1",
          kind: "JUDGE",
          targetName: "Hackathon ĐMST 2027",
          expiresAt: "2026-12-27T16:59:00.000Z",
        },
        {
          id: "2",
          kind: "MENTOR",
          targetName: "AI Challenge",
          expiresAt: "2026-12-21T05:00:00.000Z",
        },
      ]}
    />,
  );
  expect(html).toContain("Lời mời làm giám khảo");
  expect(html).toContain("23:59, 27/12/2026 (GMT+7)");
  expect(html).toContain('aria-label="Chấp nhận lời mời làm giám khảo: Hackathon ĐMST 2027"');
  expect(html).toContain('aria-label="Chấp nhận lời mời làm cố vấn chuyên môn: AI Challenge"');
});

it("không có lời mời thì nói rõ", () => {
  const html = renderToStaticMarkup(<ReceivedInvitationsView nowMs={NOW} invitations={[]} />);
  expect(html).toContain("Bạn không có lời mời nào đang chờ");
});
