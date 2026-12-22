import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { AppShell } from "@/components/shell/app-shell";
import type { Viewer } from "@/components/shell/navigation";
import type { MyTeamSummaryItem } from "@/lib/teams/server-data";

import { SignedInHomeView } from "./signed-in-home-view";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/home",
}));

const STUDENT: Viewer = {
  system: "STUDENT",
  suspended: false,
  organizer: false,
  judge: false,
  mentor: false,
  advisor: false,
  researchUnit: false,
  displayName: "Nguyễn Minh An",
};

const NOW_MS = Date.parse("2026-12-22T12:00:00.000Z");

const SAMPLE_TEAM: MyTeamSummaryItem = {
  teamId: "019b0000-0000-7000-8000-000000000010",
  name: "Đội Sáng Tạo",
  status: "ELIGIBLE",
  source: "DIRECT",
  myRole: "LEADER",
  competition: {
    id: "019b0000-0000-7000-8000-000000000020",
    slug: "hackathon-2027",
    title: "Hackathon Đà Nẵng 2027",
    registrationDeadline: "2027-01-10T12:00:00.000Z",
    minTeamSize: 2,
    maxTeamSize: 5,
    minUniversities: 1,
  },
  memberCount: 3,
  universityCount: 1,
  eligible: true,
  universityCodes: ["DUT"],
};

const SAMPLE_DEADLINE = {
  teamId: SAMPLE_TEAM.teamId,
  teamName: SAMPLE_TEAM.name,
  competitionId: SAMPLE_TEAM.competition.id,
  competitionTitle: SAMPLE_TEAM.competition.title,
  roundId: "019b0000-0000-7000-8000-000000000030",
  roundName: "Vòng ý tưởng",
  submissionDeadline: "2026-12-23T12:00:00.000Z",
  state: "DRAFT" as const,
};

const SAMPLE_COMPETITION = {
  id: SAMPLE_TEAM.competition.id,
  slug: SAMPLE_TEAM.competition.slug,
  title: SAMPLE_TEAM.competition.title,
  template: "HACKATHON_48H" as const,
  status: "PUBLISHED" as const,
  field: "Công nghệ",
  registrationDeadline: "2027-01-10T12:00:00.000Z",
  interSchoolRequirement: { minTeamSize: 2, maxTeamSize: 5, minUniversities: 1 },
  organizerUnit: {
    id: "019b0000-0000-7000-8000-000000000040",
    name: "Đoàn Trường Đại học Bách khoa",
    unitType: "YOUTH_UNION" as const,
    university: { id: "dut", code: "DUT", name: "Trường Đại học Bách khoa - Đại học Đà Nẵng" },
  },
  nextDropSessionAt: null,
};

describe("SignedInHomeView (T-420)", () => {
  it("sinh viên thấy đội của mình, hạn nộp gần nhất và cuộc thi đang mở", () => {
    const html = renderToStaticMarkup(
      <SignedInHomeView
        viewer={STUDENT}
        initialTeams={[SAMPLE_TEAM]}
        initialDeadlinesState={{
          kind: "ready",
          items: [SAMPLE_DEADLINE],
          serverNowMs: NOW_MS,
        }}
        initialCompetitionsState={{
          kind: "ready",
          items: [SAMPLE_COMPETITION],
          serverTime: new Date(NOW_MS).toISOString(),
        }}
        referenceNowMs={NOW_MS}
      />,
    );

    expect(html).toContain("Trang chủ");
    expect(html).toContain("Xin chào, Nguyễn Minh An.");
    expect(html).toContain("Đội Sáng Tạo");
    expect(html).toContain("Vòng ý tưởng");
    expect(html).toContain("Còn 1 ngày");
    expect(html).toContain("Bản nháp");
    expect(html).toContain(`/teams/${SAMPLE_TEAM.teamId}/submissions/${SAMPLE_DEADLINE.roundId}`);
    expect(html).toContain(`/competitions/${SAMPLE_COMPETITION.slug}`);
    expect(html).toContain("3/5");
    expect(html).not.toContain("Số trường:");
    expect(html).not.toContain("ĐHĐN");
  });

  it("hiện đầy đủ trạng thái tải, trống và lỗi cho sinh viên", () => {
    const loadingHtml = renderToStaticMarkup(
      <SignedInHomeView viewer={STUDENT} initialTeams={[]} />,
    );
    expect(loadingHtml).toContain("Đang tải hạn nộp gần nhất");
    expect(loadingHtml).toContain("Đang tải cuộc thi đang mở");
    expect(loadingHtml).toContain("Bạn chưa tham gia đội thi nào");

    const emptyHtml = renderToStaticMarkup(
      <SignedInHomeView
        viewer={STUDENT}
        initialTeams={[]}
        initialDeadlinesState={{ kind: "ready", items: [], serverNowMs: NOW_MS }}
        initialCompetitionsState={{
          kind: "ready",
          items: [],
          serverTime: new Date(NOW_MS).toISOString(),
        }}
      />,
    );
    expect(emptyHtml).toContain("Chưa có hạn nộp bài nào sắp tới");
    expect(emptyHtml).toContain("Bạn chưa tham gia đội thi nào");
    expect(emptyHtml).toContain("Hiện chưa có cuộc thi nào đang mở đăng ký");

    const errorHtml = renderToStaticMarkup(
      <SignedInHomeView
        viewer={STUDENT}
        initialTeams={[]}
        teamsLoadError
        initialDeadlinesState={{ kind: "error", message: "Lỗi tải hạn nộp." }}
        initialCompetitionsState={{ kind: "error" }}
      />,
    );
    expect(errorHtml).toContain("Không tải được hạn nộp bài");
    expect(errorHtml).toContain("Không tải được danh sách đội");
    expect(errorHtml).toContain("Không tải được cuộc thi đang mở");
    expect(errorHtml).toContain("Thử lại");
  });

  it("vai trò khác thấy lối tắt không gian làm việc của mình hoặc trạng thái trống", () => {
    const adminHtml = renderToStaticMarkup(
      <SignedInHomeView viewer={{ ...STUDENT, system: "ADMIN" }} initialTeams={[]} />,
    );
    expect(adminHtml).toContain("Không gian làm việc của bạn");
    expect(adminHtml).toContain('href="/admin"');
    expect(adminHtml).toContain("Quản trị");

    const staffHtml = renderToStaticMarkup(
      <SignedInHomeView
        viewer={{ ...STUDENT, system: "STAFF", organizer: true, judge: true, mentor: true }}
        initialTeams={[]}
      />,
    );
    expect(staffHtml).toContain('href="/organizer"');
    expect(staffHtml).toContain('href="/judge/assignments"');
    expect(staffHtml).toContain('href="/mentor/slots"');

    const unassignedStaffHtml = renderToStaticMarkup(
      <SignedInHomeView viewer={{ ...STUDENT, system: "STAFF" }} initialTeams={[]} />,
    );
    expect(unassignedStaffHtml).toContain("Chưa có không gian làm việc nào được gán");
    expect(unassignedStaffHtml).toContain('href="/organizer/units/new"');
  });

  it("logo và tên thương hiệu trong AppShell dẫn về /home kèm nhãn Trang chủ cho người đã đăng nhập", () => {
    const signedInHtml = renderToStaticMarkup(
      <AppShell viewer={STUDENT} previewPath="/feed">
        <div>Nội dung</div>
      </AppShell>,
    );
    expect(signedInHtml).toContain('href="/design-system/shell?path=%2Fhome"');
    expect(signedInHtml).toContain('<span class="sr-only"> — Trang chủ</span>');
    expect(signedInHtml).not.toContain('aria-label="Trang chủ — Tuổi trẻ Đại học Đà Nẵng"');
    expect(signedInHtml).toContain('data-nav-tip=""');
    expect(signedInHtml).toContain(">Trang chủ<");

    const guestHtml = renderToStaticMarkup(
      <AppShell viewer={null}>
        <div>Nội dung</div>
      </AppShell>,
    );
    expect(guestHtml).toContain('href="/"');
    expect(guestHtml).not.toContain('<span class="sr-only"> — Trang chủ</span>');
  });
});
