import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { JudgeScoreApiError } from "@/lib/judging/score-workspace-api";
import { JudgeCoiReminderBanner } from "./judge-coi-reminder-banner";
import { JudgeConflictsWorkspace } from "./judge-conflicts-workspace";
import { JudgeScoreLoadError } from "./judge-score-workspace";

const navigation = vi.hoisted(() => ({ pathname: "/judge/conflicts" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => navigation.pathname,
}));

const html = (node: React.ReactElement) => renderToStaticMarkup(node);
const competitions = [
  {
    id: "01950000-0000-7000-8000-000000000001",
    title: "Cuộc thi A",
    slug: "a",
    status: "JUDGING",
    coiDeclaredAt: null,
  },
];

describe("judge conflict views", () => {
  it("renders the initial competition and pending state", () => {
    const markup = html(
      <JudgeConflictsWorkspace
        competitions={competitions}
        initialCompetitionId={competitions[0]!.id}
      />,
    );
    expect(markup).toContain("Cuộc thi A");
    expect(markup).toContain("Chưa khai báo");
    expect(markup).toContain("Khai báo xung đột lợi ích");
  });
  it("hides the reminder on conflicts and shows it on an assignment", () => {
    const pending = [{ id: competitions[0]!.id, title: "Cuộc thi A" }];
    navigation.pathname = "/judge/conflicts";
    expect(html(<JudgeCoiReminderBanner competitions={pending} />)).toBe("");
    navigation.pathname = "/judge/assignments/abc";
    const markup = html(<JudgeCoiReminderBanner competitions={pending} />);
    expect(markup).toContain("chưa khai báo xung đột lợi ích");
    expect(markup).toContain(`/judge/conflicts?competitionId=${competitions[0]!.id}`);
  });
  it("renders the COI_UNDECLARED action in the score error state", () => {
    const error = new JudgeScoreApiError({
      statusCode: 409,
      errorCode: "CONFLICT",
      message: "Cần khai báo",
      hint: "Khai báo COI",
      details: { reason: "COI_UNDECLARED" },
    });
    const markup = html(<JudgeScoreLoadError error={error} onRetry={() => {}} />);
    expect(markup).toContain("Đi tới khai báo xung đột lợi ích");
    expect(markup).toContain('href="/judge/conflicts"');
  });
  it("chỉ mời thử lại khi lỗi do mạng hoặc máy chủ", () => {
    const render = (statusCode: number, errorCode: string) =>
      html(
        <JudgeScoreLoadError
          error={
            new JudgeScoreApiError({ statusCode, errorCode, message: "Có lỗi.", hint: "Xem lại." })
          }
          onRetry={() => {}}
        />,
      );
    const closed = render(409, "CONFLICT");
    expect(closed).toContain("Bài này hiện chưa mở để chấm.");
    expect(closed).toContain('href="/judge/assignments"');
    expect(closed).not.toContain("Thử lại");
    expect(render(503, "INTERNAL_ERROR")).toContain("Thử lại");
    expect(render(0, "NETWORK_ERROR")).toContain("Thử lại");
  });
});
