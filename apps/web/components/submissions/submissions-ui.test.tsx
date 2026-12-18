// Kiểm thử trình bày, ngữ nghĩa tiếp cận và các trạng thái nghiệp vụ của SC-10 (T-074).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type {
  SubmissionDetailResponse,
  SubmissionVersionItem,
  TeamSpaceContextResponse,
} from "@/lib/submissions/api-client";

import { LocalRecoveryBanner, VersionConflictBanner } from "./conflict-recovery-banner";
import { PreflightSubmitPanel } from "./preflight-submit-panel";
import { SubmissionEditorFields } from "./submission-editor-fields";
import { AutosaveStatusPill, SubmissionWorkspaceHeader } from "./submission-workspace-header";
import { VersionHistoryPanel } from "./version-history-panel";

const html = (node: React.ReactElement) => renderToStaticMarkup(node);

const SAMPLE_TEAM: TeamSpaceContextResponse = {
  teamId: "01950000-0000-7000-8000-000000000101",
  name: "Đội Bách Kinh VKU",
  status: "ELIGIBLE",
  source: "DIRECT",
  neededAxis: null,
  projectSummary: null,
  myRole: "LEADER",
  competition: {
    id: "01950000-0000-7000-8000-000000000010",
    slug: "smart-campus-2026",
    title: "Sáng tạo Đô thị Thông minh ĐHĐN 2026",
    status: "PUBLISHED",
    registrationDeadline: "2027-02-01T12:00:00.000Z",
    minTeamSize: 2,
    maxTeamSize: 5,
    minUniversities: 2,
  },
  eligibility: {
    eligible: true,
    status: "ELIGIBLE",
    memberCount: 2,
    universityCount: 2,
    teamSizeOk: true,
    interSchoolOk: true,
    hasOpenSlot: true,
    reasons: [],
  },
  currentRound: {
    id: "01950000-0000-7000-8000-000000000020",
    seq: 1,
    name: "Vòng Sơ loại",
    status: "OPEN",
    opensAt: "2026-12-01T00:00:00.000Z",
    submissionDeadline: "2027-02-15T16:59:59.000Z",
  },
  members: [],
};

const SAMPLE_SUBMISSION: SubmissionDetailResponse = {
  submissionId: "01950000-0000-7000-8000-000000000201",
  status: "DRAFT",
  fields: {
    solutionTitle: "Cảnh báo ngập cục bộ",
    summary: "Tóm tắt đề tài",
    problemStatement: "Ngập úng đô thị",
  },
  links: [
    {
      id: "01950000-0000-7000-8000-000000000301",
      fieldKey: "slideUrl",
      url: "https://drive.google.com/file/d/demo",
      host: "drive.google.com",
      checkStatus: "PRIVATE",
      failureReason: "Tài liệu đang yêu cầu đăng nhập.",
      checkedAt: "2026-12-16T09:00:00.000Z",
    },
  ],
  files: [],
  currentVersion: 5,
  submittedVersion: null,
  submittedAt: null,
  deadlineAt: "2027-02-15T16:59:59.000Z",
  linkFixDeadline: null,
  fieldLocks: [
    {
      fieldKey: "problemStatement",
      lockedByUserId: "user-b",
      lockedBy: "Trần Thị B",
      expiresAt: "2027-02-15T10:00:00.000Z",
    },
  ],
};

describe("SC-10 Submission UI components", () => {
  it("hiển thị rõ trạng thái tự lưu bình tĩnh khi gặp 429 RATE_LIMITED và trạng thái offline", () => {
    const rateLimited = html(
      <AutosaveStatusPill
        state={{ phase: "rate_limited", retryAfterSeconds: 12 }}
        currentVersion={5}
      />,
    );
    expect(rateLimited).toContain("Đang chờ lưu… (thử lại sau 12 giây)");
    expect(rateLimited).toContain('role="status"');

    const offline = html(<AutosaveStatusPill state={{ phase: "offline" }} currentVersion={5} />);
    expect(offline).toContain("Mất kết nối — đang giữ bản nháp cục bộ");

    const versionLimit = html(
      <AutosaveStatusPill
        state={{
          phase: "version_limit_reached",
          message: "Hồ sơ đã đạt giới hạn phiên bản.",
          hint: "Giữ bản cục bộ.",
        }}
        currentVersion={5}
      />,
    );
    expect(versionLimit).toContain("Đã đạt giới hạn phiên bản — giữ bản cục bộ");

    const header = html(
      <SubmissionWorkspaceHeader
        team={SAMPLE_TEAM}
        submission={SAMPLE_SUBMISSION}
        roundLabel="Vòng 1: Vòng Sơ loại"
        saveUiState={{ phase: "saved", savedAtIso: "2026-12-16T09:15:00.000Z", version: 5 }}
        editable={true}
        restoringVersion={null}
        hasValidationErrors={false}
        reloadingLatest={false}
        onManualSave={vi.fn()}
        onReloadLatest={vi.fn()}
      />,
    );
    expect(header).toContain("Soạn hồ sơ dự thi");
    expect(header).toContain("Lưu bản thủ công");
    expect(header).toContain("Trưởng nhóm");
  });

  it("phân biệt trường bị thành viên khác khóa (readOnly + nhãn khóa) với trường đang mở sửa và lỗi đường dẫn", () => {
    const markup = html(
      <SubmissionEditorFields
        content={{
          fields: {
            solutionTitle: "Cảnh báo ngập cục bộ",
            summary: "Tóm tắt",
            problemStatement: "Đang bị B sửa",
            proposedSolution: "",
            impactAndFeasibility: "",
          },
          linkValues: {
            slideUrl: "https://drive.google.com/file/d/demo",
            repoUrl: "http://khong-hop-le.vn",
            demoUrl: "",
          },
        }}
        serverLinks={SAMPLE_SUBMISSION.links}
        files={[]}
        fieldLocks={SAMPLE_SUBMISSION.fieldLocks}
        currentUserId="user-a"
        activeOwnLockField="solutionTitle"
        linkErrors={{ repoUrl: "Đường dẫn phải bắt đầu bằng https:// và có tên miền hợp lệ." }}
        editable={true}
        lockNotice={null}
        onFieldChange={vi.fn()}
        onLinkChange={vi.fn()}
        onFieldFocus={vi.fn()}
        onFieldBlur={vi.fn()}
      />,
    );

    expect(markup).toContain("Đang được Trần Thị B chỉnh sửa");
    expect(markup).toContain("Bạn đang giữ khóa sửa");
    expect(markup).toContain("Đang hạn chế quyền xem");
    expect(markup).toContain("Tài liệu đang yêu cầu đăng nhập.");
    expect(markup).toContain('aria-invalid="true"');
  });

  it("hiển thị lịch sử phiên bản với số phiên bản không liên tiếp, ghi chú T-112 và phân loại nguồn", () => {
    const versions: SubmissionVersionItem[] = [
      {
        version: 214,
        createdBy: { id: "user-a", fullName: "Nguyễn Văn A" },
        createdAt: "2026-12-16T09:20:00.000Z",
        source: "MANUAL",
      },
      {
        version: 213,
        createdBy: { id: "user-b", fullName: "Trần Thị B" },
        createdAt: "2026-12-16T09:18:00.000Z",
        source: "LOCAL_RECOVERY",
      },
      {
        version: 12,
        createdBy: { id: "user-a", fullName: "Nguyễn Văn A" },
        createdAt: "2026-12-15T14:00:00.000Z",
        source: "OFFICIAL",
      },
    ];

    const markup = html(
      <VersionHistoryPanel
        versions={versions}
        page={1}
        totalPages={2}
        total={20}
        loading={false}
        error={null}
        restoreFeedback={null}
        currentVersion={214}
        submittedVersion={12}
        editable={true}
        hasUnsavedChanges={false}
        restoringVersion={null}
        onPageChange={vi.fn()}
        onRefresh={vi.fn()}
        onRestore={vi.fn().mockResolvedValue(true)}
      />,
    );

    expect(markup).toContain(
      "Chỉ giữ 200 bản tự lưu gần nhất; bản lưu thủ công và bản xung đột luôn được giữ.",
    );
    expect(markup).toContain("#214");
    expect(markup).toContain("#213");
    expect(markup).toContain("#12");
    expect(markup).toContain("Lưu thủ công");
    expect(markup).toContain("Bản khôi phục");
    expect(markup).toContain("Đã nộp chính thức");
    expect(markup).toContain("Hiện hành");
    expect(markup).toContain("Khôi phục");
  });

  it("hiển thị danh sách kiểm tra tiền nộp bằng biểu tượng + chữ, khóa nút nộp cho Thành viên và hiển thị lỗi nghiệp vụ rõ ràng", () => {
    const memberMarkup = html(
      <PreflightSubmitPanel
        team={{ ...SAMPLE_TEAM, myRole: "MEMBER" }}
        submissionStatus="DRAFT"
        currentVersion={5}
        submittedVersion={null}
        hasUnsavedChanges={false}
        isSavingDraft={false}
        restoringVersion={null}
        hasValidationErrors={false}
        preflightResult={{
          passed: false,
          checkedVersion: 5,
          checks: [
            {
              key: "TEAM_SIZE",
              ok: true,
              severity: "BLOCKING",
              message: "Đội có 2/2 thành viên.",
            },
            {
              key: "MEMBER_VERIFIED",
              ok: false,
              severity: "WARNING",
              message: "1 thành viên chưa xác minh email trường.",
            },
            {
              key: "LINK_PUBLIC",
              ok: false,
              severity: "BLOCKING",
              message: "Đường dẫn slide đang hạn chế quyền xem.",
              hint: "Bật chế độ bất kỳ ai có đường liên kết đều xem được.",
            },
          ],
        }}
        preflightLoading={false}
        preflightError={null}
        submitLoading={false}
        submitError={null}
        submitSuccessMessage={null}
        onRunPreflight={vi.fn().mockResolvedValue(undefined)}
        onSubmitOfficial={vi.fn().mockResolvedValue(true)}
        onJumpToSection={vi.fn()}
      />,
    );

    expect(memberMarkup).toContain("Chưa đạt (chặn nộp)");
    expect(memberMarkup).toContain("Cảnh báo (không chặn nộp)");
    expect(memberMarkup).toContain("Đạt yêu cầu");
    expect(memberMarkup).toContain("Chỉ Trưởng nhóm mới có quyền nộp bài chính thức.");
    // Mục chặn nộp phải xuất hiện trước mục cảnh báo và mục đạt.
    expect(memberMarkup.indexOf("Đường dẫn slide đang hạn chế quyền xem.")).toBeLessThan(
      memberMarkup.indexOf("1 thành viên chưa xác minh email trường."),
    );

    const errorMarkup = html(
      <PreflightSubmitPanel
        team={SAMPLE_TEAM}
        submissionStatus="DRAFT"
        currentVersion={5}
        submittedVersion={null}
        hasUnsavedChanges={false}
        isSavingDraft={false}
        restoringVersion={null}
        hasValidationErrors={false}
        preflightResult={null}
        preflightLoading={false}
        preflightError={{
          message: "Không tìm thấy hồ sơ dự thi hoặc bạn không còn quyền truy cập.",
          hint: "Kiểm tra lại trạng thái đội thi hoặc tải lại trang.",
          correlationId: "corr-404",
        }}
        submitLoading={false}
        submitError={null}
        submitSuccessMessage={null}
        onRunPreflight={vi.fn().mockResolvedValue(undefined)}
        onSubmitOfficial={vi.fn().mockResolvedValue(true)}
        onJumpToSection={vi.fn()}
      />,
    );
    expect(errorMarkup).toContain("Không chạy được kiểm tra tiền nộp");
    expect(errorMarkup).toContain("corr-404");
    expect(errorMarkup).not.toContain("submit-success-banner");

    const stalePreflightMarkup = html(
      <PreflightSubmitPanel
        team={SAMPLE_TEAM}
        submissionStatus="DRAFT"
        currentVersion={6}
        submittedVersion={null}
        hasUnsavedChanges={false}
        isSavingDraft={false}
        restoringVersion={null}
        hasValidationErrors={false}
        preflightResult={{
          passed: true,
          checkedVersion: 5,
          checks: [{ key: "TEAM_SIZE", ok: true, severity: "BLOCKING", message: "Đủ thành viên." }],
        }}
        preflightLoading={false}
        preflightError={null}
        submitLoading={false}
        submitError={null}
        submitSuccessMessage={null}
        onRunPreflight={vi.fn().mockResolvedValue(undefined)}
        onSubmitOfficial={vi.fn().mockResolvedValue(true)}
        onJumpToSection={vi.fn()}
      />,
    );
    expect(stalePreflightMarkup).toContain('data-testid="preflight-stale-notice"');
    expect(stalePreflightMarkup).toContain("chạy lại kiểm tra tiền nộp trước khi nộp");
  });

  it("hiển thị biểu ngữ xung đột phiên bản và khôi phục bản nháp cục bộ không ghi đè ngầm", () => {
    const conflictHtml = html(
      <VersionConflictBanner
        currentVersion={8}
        recoveryVersion={9}
        reloading={false}
        onReloadLatest={vi.fn()}
        onOpenVersionHistory={vi.fn()}
      />,
    );
    expect(conflictHtml).toContain("phiên bản #8");
    expect(conflictHtml).toContain("bản khôi phục #9");

    const localHtml = html(
      <LocalRecoveryBanner
        snapshot={{
          version: 1,
          submissionId: "sub-1",
          userId: "user-a",
          baseVersion: 4,
          fields: { solutionTitle: "Bản cục bộ" },
          linkValues: {},
          updatedAtMs: Date.parse("2026-12-16T09:00:00.000Z"),
        }}
        serverVersion={5}
        onRestoreLocal={vi.fn()}
        onDiscardLocal={vi.fn()}
      />,
    );
    expect(localHtml).toContain("Khôi phục bản nháp cục bộ");
    expect(localHtml).toContain("Giữ bản trên máy chủ");
  });
});
