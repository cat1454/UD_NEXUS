import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { CompetitionJudgeItem, RoundJudgeAssignmentRow } from "@/lib/judging/api-client";

import { AssignmentMatrix, type AssignmentMatrixProps } from "./assignment-matrix";
import { JudgeCouncilTable } from "./judge-council-table";
import { JudgeInviteForm } from "./judge-invite-form";

const html = (node: React.ReactElement) => renderToStaticMarkup(node);

const sampleJudges: readonly CompetitionJudgeItem[] = [
  {
    invitationId: "01950000-0000-7000-8000-000000000011",
    judgeId: "01950000-0000-7000-8000-000000000111",
    name: "TS. Trần Bình",
    invitationStatus: "ACCEPTED",
    coiDeclared: true,
    conflictTeamIds: [],
    conflictFaculties: [],
    facultyReviews: [],
    assignmentCount: 2,
    openAssignmentCount: 2,
  },
  {
    invitationId: "01950000-0000-7000-8000-000000000012",
    judgeId: "01950000-0000-7000-8000-000000000112",
    name: "ThS. Lê Hoa",
    invitationStatus: "ACCEPTED",
    coiDeclared: false,
    conflictTeamIds: [],
    conflictFaculties: [],
    facultyReviews: [],
    assignmentCount: 0,
    openAssignmentCount: 0,
  },
  {
    invitationId: "01950000-0000-7000-8000-000000000013",
    judgeId: null,
    name: null,
    invitationStatus: "PENDING",
    coiDeclared: false,
    conflictTeamIds: [],
    conflictFaculties: [],
    facultyReviews: [],
    assignmentCount: 0,
    openAssignmentCount: 0,
  },
  {
    invitationId: "01950000-0000-7000-8000-000000000014",
    judgeId: null,
    name: null,
    invitationStatus: "EXPIRED",
    coiDeclared: false,
    conflictTeamIds: [],
    conflictFaculties: [],
    facultyReviews: [],
    assignmentCount: 0,
    openAssignmentCount: 0,
  },
];

const sampleAssignments: readonly RoundJudgeAssignmentRow[] = [
  {
    assignmentId: "01950000-0000-7000-8000-000000000211",
    submissionId: "01950000-0000-7000-8000-000000000311",
    teamId: "team1",
    teamName: "Đội Bách Khoa",
    judgeId: "01950000-0000-7000-8000-000000000111",
    judgeName: "TS. Trần Bình",
    status: "ASSIGNED",
    dueAt: "2026-12-18T12:00:00.000Z",
    scoreId: null,
    scoreStatus: null,
  },
  {
    assignmentId: "01950000-0000-7000-8000-000000000212",
    submissionId: "01950000-0000-7000-8000-000000000311",
    teamId: "team1",
    teamName: "Đội Bách Khoa",
    judgeId: "01950000-0000-7000-8000-000000000112",
    judgeName: "ThS. Lê Hoa",
    status: "REPLACED",
    dueAt: "2026-12-18T12:00:00.000Z",
    scoreId: null,
    scoreStatus: null,
  },
];

describe("JudgeInviteForm", () => {
  it("hiển thị nhãn bắt buộc, hỗ trợ email ngoài ĐHĐN và bộ đếm", () => {
    const markup = html(<JudgeInviteForm competitionId="c1" onSuccess={() => {}} />);
    expect(markup).toContain("Danh sách email giám khảo");
    expect(markup).toContain("chuyên gia ngoài trường dùng email Google");
    expect(markup).toContain("0/50 email");
  });
});

describe("JudgeCouncilTable", () => {
  it("phân biệt trạng thái lời mời, chưa khai báo COI và đã khai báo không xung đột", () => {
    const markup = html(<JudgeCouncilTable judges={sampleJudges} onRequestRevoke={() => {}} />);
    expect(markup).toContain("Đã khai báo — không xung đột");
    expect(markup).toContain("Chưa khai báo");
    expect(markup).toContain("Chưa nhận lời mời");
    expect(markup).toContain("Đã hết hạn");
    expect(markup).toContain("Rút giám khảo");
    expect(markup).toContain("Lời mời đã hết hạn");
  });

  it("hiện trạng thái rỗng rõ ràng khi chưa có giám khảo", () => {
    const markup = html(<JudgeCouncilTable judges={[]} onRequestRevoke={() => {}} />);
    expect(markup).toContain("Chưa có giám khảo nào được mời");
  });
});

describe("AssignmentMatrix", () => {
  const round = {
    id: "r1",
    seq: 1,
    name: "Chung kết",
    status: "JUDGING",
    opensAt: "2026-12-01T00:00:00.000Z",
    deadlineAt: "2026-12-15T00:00:00.000Z",
    judgingDeadlineAt: "2026-12-25T00:00:00.000Z",
    mentoringEnabled: false,
    mentorSessionsPerTeam: null,
  };

  const renderMatrix = (overrides: Partial<AssignmentMatrixProps> = {}) =>
    html(
      <AssignmentMatrix
        round={round}
        judges={sampleJudges}
        assignments={sampleAssignments}
        meta={{ page: 1, size: 50, total: 2, totalPages: 1 }}
        statusFilter=""
        pageSize={50}
        loading={false}
        error={null}
        serverNowMs={Date.parse("2026-12-19T12:00:00.000Z")}
        onChangeStatusFilter={() => {}}
        onChangePage={() => {}}
        onChangePageSize={() => {}}
        onRetry={() => {}}
        onMutationSuccess={() => {}}
        onRequestReplace={() => {}}
        onRequestUnlock={() => {}}
        {...overrides}
      />,
    );

  it("cảnh báo bài thiếu giám khảo (không tính REPLACED), hiện nút Thay thế khi chưa khóa điểm và ghi rõ vùng cuộn bàn phím", () => {
    const markup = renderMatrix();
    expect(markup).toContain('role="region"');
    expect(markup).toContain('tabindex="0"');
    expect(markup).toContain("1 giám khảo phụ trách");
    expect(markup).toContain("Cảnh báo: thiếu giám khảo (cần tối thiểu 2)");
    expect(markup).toContain("Quá hạn:");
    expect(markup).toContain("Thay thế");
    expect(markup).toContain("Chưa khai báo xung đột lợi ích");
    expect(markup).toContain("không tính vào tổng hiện hành");
    expect(markup).toContain("bài chưa có giám khảo");
  });

  it("vòng JUDGING đã quá hạn vẫn cho Thay thế nhưng không có cột Thao tác phân công", () => {
    const markup = renderMatrix({ serverNowMs: Date.parse("2026-12-26T12:00:00.000Z") });
    expect(markup).toMatch(/>Thay thế</);
    expect(markup).not.toContain("Thao tác phân công");
  });

  it("vòng đã xong thì chỉ xem, không có cột và nút phân công", () => {
    const markup = renderMatrix({ round: { ...round, status: "DONE" } });
    expect(markup).toContain("Đội Bách Khoa");
    expect(markup).not.toContain("Thao tác phân công");
    expect(markup).not.toMatch(/>Thay thế</);
    expect(markup).not.toMatch(/>Phân công</);
  });

  it("không kết luận thiếu giám khảo khi đang phân trang nhiều trang", () => {
    const markup = renderMatrix({
      meta: { page: 1, size: 20, total: 25, totalPages: 2 },
      pageSize: 20,
    });
    expect(markup).toContain("trang 1/2");
    expect(markup).toContain("1 trên trang này");
    expect(markup).not.toContain("Cảnh báo: thiếu giám khảo");
  });
});
