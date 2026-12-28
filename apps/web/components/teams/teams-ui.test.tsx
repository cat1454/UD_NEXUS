// Kiểm thử cấu trúc HTML, trạng thái nghiệp vụ, quyền hạn và thuộc tính tiếp cận (WCAG 2.2 AA)
// cho toàn bộ giao diện T-052: TeamHubView, CreateTeamView, JoinTeamView, TeamWorkspaceView,
// InviteCodeJoinForm và StudentIdentityDialog.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ClientApiError, type CompetitionItem, type TeamSpaceData } from "@/lib/teams/api-client";
import type { MyTeamSummaryItem, StudentIdentityState } from "@/lib/teams/server-data";

import { CreateTeamView } from "./create-team-view";
import { InviteCodeJoinForm } from "./invite-code-join-form";
import { JoinTeamView } from "./join-team-view";
import { StudentIdentityDialog } from "./student-identity-dialog";
import { submittedTeamWarning, TeamMembersSection } from "./team-members-section";
import { TeamHubView } from "./team-hub-view";
import { TeamWorkspaceView } from "./team-workspace-view";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => "/teams",
}));

const html = (node: React.ReactElement) => renderToStaticMarkup(node);

const VERIFIED_IDENTITY: StudentIdentityState = {
  userId: "0194b4d2-8a4f-7b20-9a10-000000000101",
  fullName: "Nguyễn Văn A",
  email: "sv.a@vku.udn.vn",
  schoolEmail: "sv.a@vku.udn.vn",
  verificationStatus: "DOMAIN_VERIFIED",
  hasValidIdentity: true,
  verificationRejected: false,
  hasStudentCodeConsent: false,
  university: {
    id: "0194b4d2-8a4f-7b20-9a10-000000000201",
    code: "VKU",
    name: "Trường Đại học Công nghệ Thông tin và Truyền thông Việt - Hàn",
  },
};

const MISSING_IDENTITY: StudentIdentityState = {
  userId: "0194b4d2-8a4f-7b20-9a10-000000000102",
  fullName: "Trần Thị B",
  email: "tranthib@example.com",
  schoolEmail: null,
  verificationStatus: "UNVERIFIED",
  hasValidIdentity: false,
  verificationRejected: false,
  hasStudentCodeConsent: false,
  university: null,
};

const SAMPLE_TEAM_SUMMARY: MyTeamSummaryItem = {
  teamId: "0194b4d2-8a4f-7b20-9a10-000000000301",
  name: "Đội Xanh Lá",
  status: "RECRUITING",
  source: "DIRECT",
  myRole: "LEADER",
  competition: {
    id: "0194b4d2-8a4f-7b20-9a10-000000000401",
    slug: "hackathon-da-nang-xanh-2027",
    title: "Hackathon Đà Nẵng Xanh 2027",
    registrationDeadline: "2027-01-20T16:59:00.000Z",
    minTeamSize: 3,
    maxTeamSize: 5,
    minUniversities: 2,
  },
  memberCount: 2,
  universityCount: 1,
  eligible: false,
  universityCodes: ["DUE"],
};

const SAMPLE_COMPETITION: CompetitionItem = {
  id: "0194b4d2-8a4f-7b20-9a10-000000000401",
  slug: "hackathon-da-nang-xanh-2027",
  title: "Hackathon Đà Nẵng Xanh 2027",
  template: "HACKATHON_48H",
  status: "PUBLISHED",
  field: "Môi trường & AI",
  registrationDeadline: "2027-01-20T16:59:00.000Z",
  interSchoolRequirement: {
    minTeamSize: 3,
    maxTeamSize: 5,
    minUniversities: 2,
  },
  nextDropSessionAt: null,
  bannerUrl: null,
  appearance: {
    themeColor: null,
    logoUrl: null,
    prizeEmblem: "NONE",
    prizeImageUrl: null,
    resultsBackgroundUrl: null,
  },
  archive: null,
  organizerUnit: {
    id: "0194b4d2-8a4f-7b20-9a10-000000000501",
    name: "CLB IT DUT",
    unitType: "CLUB",
    university: {
      id: "0194b4d2-8a4f-7b20-9a10-000000000202",
      code: "DUT",
      name: "Trường Đại học Bách khoa - ĐHĐN",
    },
    logoUrl: null,
  },
};

const LEADER_WORKSPACE_DATA: TeamSpaceData = {
  teamId: "0194b4d2-8a4f-7b20-9a10-000000000301",
  name: "Đội Xanh Lá",
  status: "RECRUITING",
  source: "DIRECT",
  neededAxis: null,
  projectSummary: null,
  myRole: "LEADER",
  competition: {
    id: "0194b4d2-8a4f-7b20-9a10-000000000401",
    slug: "hackathon-da-nang-xanh-2027",
    title: "Hackathon Đà Nẵng Xanh 2027",
    status: "PUBLISHED",
    registrationDeadline: "2027-01-20T16:59:00.000Z",
    minTeamSize: 3,
    maxTeamSize: 5,
    minUniversities: 2,
  },
  eligibility: {
    eligible: false,
    status: "RECRUITING",
    memberCount: 2,
    universityCount: 1,
    teamSizeOk: false,
    interSchoolOk: false,
    hasOpenSlot: true,
    reasons: ["TEAM_TOO_SMALL", "INSUFFICIENT_UNIVERSITIES"],
  },
  currentRound: {
    id: "0194b4d2-8a4f-7b20-9a10-000000000601",
    seq: 1,
    name: "Vòng Sơ loại",
    status: "OPEN",
    opensAt: "2027-01-01T00:00:00.000Z",
    submissionDeadline: "2027-01-25T16:59:00.000Z",
    hasOfficialSubmission: false,
  },
  members: [
    {
      userId: "0194b4d2-8a4f-7b20-9a10-000000000101",
      fullName: "Nguyễn Văn A",
      role: "LEADER",
      verificationStatus: "DOMAIN_VERIFIED",
      university: {
        id: "0194b4d2-8a4f-7b20-9a10-000000000203",
        code: "DUE",
        name: "Trường Đại học Kinh tế - ĐHĐN",
      },
      joinedAt: "2027-01-10T08:00:00.000Z",
    },
    {
      userId: "0194b4d2-8a4f-7b20-9a10-000000000103",
      fullName: "Lê Văn C",
      role: "MEMBER",
      verificationStatus: "UNVERIFIED",
      university: {
        id: "0194b4d2-8a4f-7b20-9a10-000000000203",
        code: "DUE",
        name: "Trường Đại học Kinh tế - ĐHĐN",
      },
      joinedAt: "2027-01-10T09:00:00.000Z",
    },
  ],
  invite: {
    code: "K7X-P3M",
    expiresAt: "2027-01-20T00:00:00.000Z",
    isExpired: false,
    hasInviteLink: true,
  },
};

describe("TeamHubView (/teams)", () => {
  it("khi chưa có đội: phân tách rõ Tạo đội mới và Gia nhập đội bằng mã mời", () => {
    const markup = html(<TeamHubView initialIdentity={VERIFIED_IDENTITY} initialTeams={[]} />);
    expect(markup).toContain("Đội của tôi");
    expect(markup).toContain("Tạo đội thi mới");
    expect(markup).toContain("Vào đội bằng mã mời");
    expect(markup).toContain('href="/teams/new"');
    // Một nút Tạo đội mới duy nhất ở đầu trang.
    expect(markup.match(/href="\/teams\/new"/g)).toHaveLength(1);
    expect(markup).toContain("Đã xác thực trường");
    // Không yêu cầu khai báo lại khi đã xác minh (WCAG 3.3.7)
    expect(markup).not.toContain("Cần xác minh trường thành viên trước khi lập hoặc vào đội");
  });

  it("khi chưa khai báo trường: hiện cảnh báo giải thích rõ và nút mở xác minh", () => {
    const markup = html(<TeamHubView initialIdentity={MISSING_IDENTITY} initialTeams={[]} />);
    expect(markup).toContain("Cần xác minh trường thành viên trước khi lập hoặc vào đội");
    expect(markup).toContain("Xác minh ngay");
    // Chỉ một nút mở xác minh, không lặp ở đầu trang và thẻ Tạo đội.
    expect(markup).not.toContain("Hoàn thiện thông tin sinh viên");
    expect(markup).not.toContain("Xác minh để tạo đội");
  });

  it("khi đã có đội: hiển thị danh sách đội kèm vai trò, số thành viên, liên trường và liên kết vào không gian đội", () => {
    const markup = html(
      <TeamHubView initialIdentity={VERIFIED_IDENTITY} initialTeams={[SAMPLE_TEAM_SUMMARY]} />,
    );
    expect(markup).toContain("Danh sách đội đang tham gia (1)");
    expect(markup).toContain("Đội Xanh Lá");
    expect(markup).toContain("Hackathon Đà Nẵng Xanh 2027");
    expect(markup).toContain("Trưởng nhóm");
    expect(markup).toContain("2/5");
    expect(markup).toContain("1/2 trường");
    expect(markup).toContain(`/teams/${SAMPLE_TEAM_SUMMARY.teamId}`);
  });

  it("ẩn tỷ lệ số trường trên thẻ đội khi cuộc thi không yêu cầu liên trường (T-419)", () => {
    const optionalTeam: MyTeamSummaryItem = {
      ...SAMPLE_TEAM_SUMMARY,
      status: "ELIGIBLE",
      eligible: true,
      universityCount: 1,
      universityCodes: ["DUT"],
      competition: { ...SAMPLE_TEAM_SUMMARY.competition, minUniversities: 1 },
    };
    const markup = html(
      <TeamHubView initialIdentity={VERIFIED_IDENTITY} initialTeams={[optionalTeam]} />,
    );
    expect(markup).not.toContain("Liên trường:");
    expect(markup).not.toContain("1/1 trường");
  });
});

describe("InviteCodeJoinForm (U06)", () => {
  it("dùng 1 ô nhập mã mời chuẩn hóa trực tiếp chữ thường và dấu cách", () => {
    const markup = html(<InviteCodeJoinForm initialCode="k7x p3m" onJoined={() => {}} />);
    expect(markup).toContain('inputMode="text"');
    expect(markup).toContain('autoComplete="off"');
    expect(markup).toContain("K7X-P3M");
    expect(markup).toContain("Tự chuẩn hóa thành");
  });

  it("khi bị 429 RATE_LIMITED: khóa ô nhập, khóa nút và hiển thị hộp cảnh báo role=alert", () => {
    const markup = html(
      <InviteCodeJoinForm
        initialCode="K7X-P3M"
        initialRateLimitSeconds={2520}
        onJoined={() => {}}
      />,
    );
    expect(markup).toContain('role="alert"');
    expect(markup).toContain("Bạn đã nhập sai mã quá nhiều lần");
    expect(markup).toContain("42 phút");
    expect(markup).toContain('disabled=""');
  });
});

describe("CreateTeamView (/teams/new)", () => {
  it("hiển thị danh sách cuộc thi, điều kiện liên trường và nút tạo đội", () => {
    const markup = html(
      <CreateTeamView
        initialIdentity={VERIFIED_IDENTITY}
        existingTeamCompetitionIds={[]}
        initialCompetitionId={SAMPLE_COMPETITION.id}
        initialCompetitions={[SAMPLE_COMPETITION]}
      />,
    );
    expect(markup).toContain("Tạo đội thi mới");
    expect(markup).toContain("Hackathon Đà Nẵng Xanh 2027");
    expect(markup).toContain("3–5 sinh viên");
    expect(markup).toContain("Tối thiểu 2 trường");
    expect(markup).toContain("Tạo đội thi");
  });

  it("ẩn yêu cầu liên trường khi cuộc thi đặt minUniversities = 1 (T-419)", () => {
    const optionalComp: CompetitionItem = {
      ...SAMPLE_COMPETITION,
      interSchoolRequirement: { minTeamSize: 2, maxTeamSize: 5, minUniversities: 1 },
    };
    const markup = html(
      <CreateTeamView
        initialIdentity={VERIFIED_IDENTITY}
        existingTeamCompetitionIds={[]}
        initialCompetitionId={optionalComp.id}
        initialCompetitions={[optionalComp]}
      />,
    );
    expect(markup).not.toContain("Yêu cầu liên trường");
    expect(markup).not.toContain("Tối thiểu 1 trường");
  });

  it("nêu cách Hội đồng xét chọn trước khi đăng ký, chỉ khi cuộc thi áp dụng (T-339)", () => {
    const view = (competition: CompetitionItem) =>
      html(
        <CreateTeamView
          initialIdentity={VERIFIED_IDENTITY}
          existingTeamCompetitionIds={[]}
          initialCompetitionId={competition.id}
          initialCompetitions={[competition]}
        />,
      );
    expect(view({ ...SAMPLE_COMPETITION, councilRequired: true })).toContain("Cách xét chọn");
    expect(view(SAMPLE_COMPETITION)).not.toContain("Cách xét chọn");
  });

  it("cảnh báo sớm nếu sinh viên đã có đội trong cuộc thi đang chọn", () => {
    const markup = html(
      <CreateTeamView
        initialIdentity={VERIFIED_IDENTITY}
        existingTeamCompetitionIds={[SAMPLE_COMPETITION.id]}
        initialCompetitionId={SAMPLE_COMPETITION.id}
        initialCompetitions={[SAMPLE_COMPETITION]}
      />,
    );
    expect(markup).toContain("Bạn đã thuộc một đội trong cuộc thi này");
    expect(markup).toContain("Bạn đã có đội ở cuộc thi này.");
  });

  it("mở từ kênh Bảng tin đã định danh thì nói rõ liên hệ sẽ vào đội ngay", () => {
    const view = (connectionId?: string) =>
      html(
        <CreateTeamView
          initialIdentity={VERIFIED_IDENTITY}
          existingTeamCompetitionIds={[]}
          initialCompetitions={[SAMPLE_COMPETITION]}
          {...(connectionId ? { connectionId } : {})}
        />,
      );
    expect(view(SAMPLE_COMPETITION.id)).toContain("Bạn ấy vào đội ngay");
    expect(view()).not.toContain("Bạn ấy vào đội ngay");
  });
});

describe("JoinTeamView (/teams/join)", () => {
  it("khách mở đường dẫn mời được hướng dẫn đăng nhập kèm returnTo", () => {
    const markup = html(
      <JoinTeamView viewerRole="GUEST" initialIdentity={null} inviteToken="secret-token-123" />,
    );
    expect(markup).toContain("Đăng nhập để nhận lời mời vào đội");
    expect(markup).toContain("/login?returnTo=");
  });

  it("sinh viên mở đường dẫn mời thấy nút xác nhận gia nhập và lựa chọn nhập mã thay thế", () => {
    const markup = html(
      <JoinTeamView
        viewerRole="STUDENT"
        initialIdentity={VERIFIED_IDENTITY}
        inviteToken="secret-token-123"
      />,
    );
    expect(markup).toContain("Xác nhận vào đội qua đường dẫn mời");
    expect(markup).toContain("Vào đội ngay");
    expect(markup).toContain("Nhập mã mời XXX-XXX thay thế");
  });
});

describe("TeamMembersSection (SC-09, U06, T-117)", () => {
  const LEADER_ID = LEADER_WORKSPACE_DATA.members[0]!.userId;
  const MEMBER_ID = LEADER_WORKSPACE_DATA.members[1]!.userId;
  const render = (team: Partial<TeamSpaceData>, currentUserId: string, serverNowIso?: string) =>
    html(
      <TeamMembersSection
        team={{ ...LEADER_WORKSPACE_DATA, ...team }}
        currentUserId={currentUserId}
        serverNowIso={serverNowIso}
        onChanged={vi.fn()}
        onLeft={vi.fn()}
      />,
    );
  const OPEN = "2027-01-15T00:00:00.000Z";

  it("Trưởng nhóm có nút cho người khác, không có cho mình và phải chuyển giao trước khi rời", () => {
    const view = render({}, LEADER_ID, OPEN);
    expect(view).toContain("Chuyển quyền Trưởng nhóm cho Lê Văn C");
    expect(view).toContain("Loại Lê Văn C khỏi đội");
    expect(view).not.toContain("Loại Nguyễn Văn A khỏi đội");
    expect(view).toContain("hãy chuyển Trưởng nhóm cho người khác trước");
    expect(view).not.toContain("Rời đội…");
  });

  it("thành viên thường và Trưởng nhóm duy nhất chỉ thấy nút Rời đội", () => {
    const solo = render({ members: [LEADER_WORKSPACE_DATA.members[0]!] }, LEADER_ID, OPEN);
    for (const view of [render({ myRole: "MEMBER" }, MEMBER_ID, OPEN), solo]) {
      expect(view).toContain("Rời đội…");
      expect(view).not.toContain("khỏi đội");
    }
  });

  it("quá hạn nộp hoặc đội đã rút thì không còn thao tác", () => {
    const late = render({}, LEADER_ID, "2027-01-26T00:00:00.000Z");
    expect(late).toContain("Danh sách thành viên đã chốt");
    for (const view of [late, render({ status: "WITHDRAWN" }, LEADER_ID, OPEN)]) {
      expect(view).not.toContain("<button");
    }
  });
});

describe("submittedTeamWarning", () => {
  const [leader, member] = LEADER_WORKSPACE_DATA.members;
  const submitted: TeamSpaceData = {
    ...LEADER_WORKSPACE_DATA,
    competition: { ...LEADER_WORKSPACE_DATA.competition, minTeamSize: 2, minUniversities: 2 },
    currentRound: { ...LEADER_WORKSPACE_DATA.currentRound!, hasOfficialSubmission: true },
    members: [
      { ...leader!, university: { id: "u1", code: "A", name: "A" } },
      { ...member!, university: { id: "u2", code: "B", name: "B" } },
    ],
  };
  const leave = { action: "LEAVE" as const, member: submitted.members[1]! };

  it("nêu phần còn thiếu khi đội đã nộp bài mất điều kiện vì có người rời", () => {
    const warning = submittedTeamWarning(submitted, leave);
    expect(warning).toContain("còn 1/2 thành viên tối thiểu và còn 1/2 trường tối thiểu");
    expect(submittedTeamWarning(submitted, { ...leave, action: "REMOVE" })).toBe(warning);
  });

  it("im lặng khi chưa nộp, vẫn đủ điều kiện hoặc thao tác không bớt người", () => {
    const extra = { ...submitted.members[1]!, userId: "u-extra" };
    expect(submittedTeamWarning(LEADER_WORKSPACE_DATA, leave)).toBeNull();
    expect(
      submittedTeamWarning({ ...submitted, members: [...submitted.members, extra] }, leave),
    ).toBeNull();
    expect(submittedTeamWarning(submitted, { ...leave, action: "TRANSFER" })).toBeNull();
  });
});

describe("TeamWorkspaceView (SC-09 /teams/[teamId])", () => {
  it("chỉ Trưởng nhóm của đội RECRUITING còn chỗ thấy link đã điền sẵn đội và cuộc thi", () => {
    const markup = html(
      <TeamWorkspaceView
        teamId={LEADER_WORKSPACE_DATA.teamId}
        currentUserId={VERIFIED_IDENTITY.userId}
        initialIdentity={VERIFIED_IDENTITY}
        initialTeam={LEADER_WORKSPACE_DATA}
      />,
    );
    expect(markup).toContain(
      `href="/drop?teamId=${LEADER_WORKSPACE_DATA.teamId}&amp;competitionId=${LEADER_WORKSPACE_DATA.competition.id}"`,
    );
  });

  it.each([
    ["thành viên thường", { myRole: "MEMBER" as const }],
    ["đội đủ người", { eligibility: { ...LEADER_WORKSPACE_DATA.eligibility, hasOpenSlot: false } }],
    ["đội không còn RECRUITING", { status: "ELIGIBLE" as const }],
  ])("ẩn link Phiên ghép đội khi %s", (_case, overrides) => {
    const team = { ...LEADER_WORKSPACE_DATA, ...overrides };
    const markup = html(
      <TeamWorkspaceView
        teamId={team.teamId}
        currentUserId={VERIFIED_IDENTITY.userId}
        initialIdentity={VERIFIED_IDENTITY}
        initialTeam={team}
      />,
    );
    expect(markup).not.toContain("Tìm đồng đội khác trường ở Phiên ghép đội");
  });

  it("đội lập từ Bảng tin có đường dẫn xem lịch sử trao đổi khi API-22 trả kênh nguồn", () => {
    const connectionId = "0194b4d2-8a4f-7b20-9a10-000000000701";
    const view = (sourceConnectionId: string | null) =>
      html(
        <TeamWorkspaceView
          teamId={LEADER_WORKSPACE_DATA.teamId}
          currentUserId={VERIFIED_IDENTITY.userId}
          initialIdentity={VERIFIED_IDENTITY}
          initialTeam={{ ...LEADER_WORKSPACE_DATA, source: "FEED", sourceConnectionId }}
        />,
      );
    expect(view(connectionId)).toContain(`/connections/${connectionId}`);
    expect(view(null)).not.toContain("Xem lịch sử trao đổi");
  });

  it("Trưởng nhóm thấy mã mời XXX-XXX, nút sao chép, nút tạo lại mã và cảnh báo QT3 còn thiếu", () => {
    const markup = html(
      <TeamWorkspaceView
        teamId={LEADER_WORKSPACE_DATA.teamId}
        currentUserId={VERIFIED_IDENTITY.userId}
        initialIdentity={VERIFIED_IDENTITY}
        bannerNotice="created"
        initialTeam={LEADER_WORKSPACE_DATA}
        initialOneTimeInviteLink="http://localhost:3000/teams/join?token=rawtoken"
      />,
    );
    expect(markup).toContain("Đội Xanh Lá");
    expect(markup).toContain("Đang tìm thêm thành viên");
    expect(markup).toContain("Cần thêm tối thiểu 1 thành viên");
    expect(markup).toContain(
      "Cần thêm thành viên từ tối thiểu 1 trường thành viên Đại học Đà Nẵng khác",
    );
    expect(markup).toContain("K7X-P3M");
    expect(markup).toContain("Sao chép mã mời");
    expect(markup).toContain("Sao chép đường dẫn mời");
    expect(markup).toContain("Tạo lại mã mời…");
    expect(markup).toContain("Nguyễn Văn A");
    expect(markup).toContain("Lê Văn C");
    expect(markup).toContain("Đội thi đã được tạo thành công");
  });

  it("Thành viên thường không thấy khung mã mời mà thấy thông tin vai trò và quyền hạn rõ ràng", () => {
    const memberWorkspace: TeamSpaceData = {
      ...LEADER_WORKSPACE_DATA,
      myRole: "MEMBER",
      invite: null,
      status: "ELIGIBLE",
      eligibility: {
        eligible: true,
        status: "ELIGIBLE",
        memberCount: 3,
        universityCount: 2,
        teamSizeOk: true,
        interSchoolOk: true,
        hasOpenSlot: true,
        reasons: [],
      },
    };
    const markup = html(
      <TeamWorkspaceView
        teamId={memberWorkspace.teamId}
        currentUserId="0194b4d2-8a4f-7b20-9a10-000000000103"
        initialIdentity={VERIFIED_IDENTITY}
        initialTeam={memberWorkspace}
      />,
    );
    expect(markup).toContain("Đội đã đủ điều kiện quy mô và liên trường để dự thi");
    expect(markup).toContain("Quyền hạn của bạn trong đội");
    expect(markup).toContain("Chỉ Trưởng nhóm");
    expect(markup).not.toContain("Tạo lại mã mời…");
    expect(markup).not.toContain('data-testid="team-invite-code"');
  });

  it("ẩn điều kiện và tỷ lệ liên trường trong không gian đội khi minUniversities = 1 (T-419)", () => {
    const optionalWorkspace: TeamSpaceData = {
      ...LEADER_WORKSPACE_DATA,
      status: "ELIGIBLE",
      competition: { ...LEADER_WORKSPACE_DATA.competition, minUniversities: 1 },
      eligibility: {
        eligible: true,
        status: "ELIGIBLE",
        memberCount: 3,
        universityCount: 1,
        teamSizeOk: true,
        interSchoolOk: true,
        hasOpenSlot: true,
        reasons: [],
      },
    };
    const markup = html(
      <TeamWorkspaceView
        teamId={optionalWorkspace.teamId}
        currentUserId={VERIFIED_IDENTITY.userId}
        initialIdentity={VERIFIED_IDENTITY}
        initialTeam={optionalWorkspace}
      />,
    );
    expect(markup).toContain("Đội đã đủ điều kiện quy mô để dự thi");
    expect(markup).not.toContain("Liên trường:");
    expect(markup).not.toContain("tối thiểu 1 trường");
  });

  it("hiển thị trạng thái 404 chung (QT10) khi API-22 trả 404 NOT_FOUND", () => {
    const markup = html(
      <TeamWorkspaceView
        teamId={LEADER_WORKSPACE_DATA.teamId}
        currentUserId={VERIFIED_IDENTITY.userId}
        initialIdentity={VERIFIED_IDENTITY}
        initialError={
          new ClientApiError({
            statusCode: 404,
            errorCode: "NOT_FOUND",
            message: "Không tìm thấy tài nguyên.",
            hint: "Quay lại danh sách.",
          })
        }
      />,
    );
    expect(markup).toContain("Không tìm thấy nội dung");
    expect(markup).toContain("Về Đội của tôi");
  });

  it("hiển thị lỗi kèm nút Thử lại khi gặp lỗi mạng", () => {
    const markup = html(
      <TeamWorkspaceView
        teamId={LEADER_WORKSPACE_DATA.teamId}
        currentUserId={VERIFIED_IDENTITY.userId}
        initialIdentity={VERIFIED_IDENTITY}
        initialError={
          new ClientApiError({
            statusCode: 0,
            errorCode: "NETWORK_ERROR",
            message: "Không thể kết nối tới máy chủ.",
            hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
          })
        }
      />,
    );
    expect(markup).toContain('role="alert"');
    expect(markup).toContain("Không thể kết nối tới máy chủ.");
    expect(markup).toContain("Thử lại");
  });

  it("tự động vô hiệu hóa cả hai nút sao chép khi mốc giờ máy chủ đã qua expiresAt dù cờ isExpired từ API là false", () => {
    const markup = html(
      <TeamWorkspaceView
        teamId={LEADER_WORKSPACE_DATA.teamId}
        currentUserId={VERIFIED_IDENTITY.userId}
        initialIdentity={VERIFIED_IDENTITY}
        serverNowIso="2027-01-19T00:00:05.000Z"
        initialOneTimeInviteLink="http://localhost:3000/teams/join?token=stale-token"
        initialTeam={{
          ...LEADER_WORKSPACE_DATA,
          invite: {
            code: "K7X-P3M",
            expiresAt: "2027-01-19T00:00:00.000Z",
            isExpired: false,
            hasInviteLink: true,
          },
        }}
      />,
    );
    expect(markup).toContain("Đã hết hạn");
    expect(markup).toContain("Mã đã hết hạn, hãy tạo mã mới.");
    expect(markup).toContain("Đường dẫn đã hết hạn.");
  });
});

describe("CreateTeamView — chống chọn nhầm cuộc thi (P2 review #287)", () => {
  it("không tự chuyển sang cuộc thi khác khi competitionId từ đường dẫn đã hết hạn đăng ký", () => {
    const expiredCompetition: CompetitionItem = {
      ...SAMPLE_COMPETITION,
      id: "0194b4d2-8a4f-7b20-9a10-000000000499",
      title: "Cuộc thi đã hết hạn",
      registrationDeadline: "2026-12-10T00:00:00.000Z",
    };

    const markup = html(
      <CreateTeamView
        initialIdentity={VERIFIED_IDENTITY}
        existingTeamCompetitionIds={[]}
        initialCompetitionId={expiredCompetition.id}
        serverNowIso="2026-12-16T12:00:00.000Z"
        initialCompetitions={[expiredCompetition, SAMPLE_COMPETITION]}
      />,
    );

    expect(markup).toContain('data-testid="requested-competition-unavailable"');
    expect(markup).toContain("không còn nhận đăng ký");
    expect(markup).not.toContain("Cuộc thi đã hết hạn");
    // Ô chọn trở về trống; lỗi chỉ hiện sau khi bấm Tạo đội thi.
    expect(markup).toContain('<option value="" selected="">');
    expect(markup).not.toContain("Chọn cuộc thi bạn muốn lập đội.");
  });

  it("giữ đúng cuộc thi từ đường dẫn khi cuộc thi đó còn mở đăng ký", () => {
    const secondCompetition: CompetitionItem = {
      ...SAMPLE_COMPETITION,
      id: "0194b4d2-8a4f-7b20-9a10-000000000402",
      title: "Cuộc thi trang 2",
      registrationDeadline: "2027-02-01T16:59:00.000Z",
    };

    const markup = html(
      <CreateTeamView
        initialIdentity={VERIFIED_IDENTITY}
        existingTeamCompetitionIds={[]}
        initialCompetitionId={secondCompetition.id}
        serverNowIso="2026-12-16T12:00:00.000Z"
        initialCompetitions={[SAMPLE_COMPETITION, secondCompetition]}
      />,
    );

    expect(markup).not.toContain('data-testid="requested-competition-unavailable"');
    expect(markup).toContain(`value="${secondCompetition.id}" selected=""`);
  });
});

describe("StudentIdentityDialog (SC-08 / U02)", () => {
  it("hiển thị 2 tab Cách 1 (Email trường) và Cách 2 (Trường + MSSV) với đầy đủ thuộc tính ARIA", () => {
    const markup = html(
      <StudentIdentityDialog
        open
        onClose={() => {}}
        initialHasStudentCodeConsent={false}
        onCompleted={() => {}}
      />,
    );
    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('role="tab"');
    expect(markup).toContain("Cách 1 · Email trường");
    expect(markup).toContain("Cách 2 · Trường + MSSV");
    expect(markup).toContain("Email trường Đại học Đà Nẵng");
    expect(markup).toContain("Gửi mã OTP");
  });

  it("tab Cách 2 hiển thị checkbox chấp thuận QT12 ở trạng thái chưa chọn sẵn", () => {
    const markup = html(
      <StudentIdentityDialog
        open
        defaultTab="fallback"
        onClose={() => {}}
        initialHasStudentCodeConsent={false}
        onCompleted={() => {}}
      />,
    );
    expect(markup).toContain("Mã số sinh viên");
    expect(markup).toContain('type="checkbox"');
    expect(markup).not.toContain('checked=""');
    expect(markup).toContain("Lưu thông tin sinh viên");
  });
});
