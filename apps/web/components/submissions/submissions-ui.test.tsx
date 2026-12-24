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
import { SubmissionFilesSection } from "./submission-files-section";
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
    expect(offline).toContain("Mất kết nối — bản nháp còn trên trình duyệt này");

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
    expect(versionLimit).toContain("Đạt giới hạn phiên bản — bản nháp còn trên trình duyệt này");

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

  it("hiển thị danh sách kiểm tra trước khi nộp bằng biểu tượng + chữ, khóa nút nộp cho Thành viên và hiển thị lỗi nghiệp vụ rõ ràng", () => {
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
    expect(errorMarkup).toContain("Không kiểm tra được bài nộp");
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
    expect(stalePreflightMarkup).toContain("hãy kiểm tra lại trước khi nộp");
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
    expect(localHtml).toContain("Khôi phục bản nháp này");
    expect(localHtml).toContain("Giữ bản trong hồ sơ");
  });

  it("hiển thị khu vực tệp đính kèm với đầy đủ trạng thái rỗng, chờ quét, an toàn, không an toàn và chế độ chỉ đọc (T-089)", () => {
    const baseHandlers = {
      onUploadFile: vi.fn().mockResolvedValue(undefined),
      onClientValidationError: vi.fn(),
      onClearUploadFeedback: vi.fn(),
      onRefreshFiles: vi.fn().mockResolvedValue(undefined),
      onDownloadFile: vi.fn().mockResolvedValue(undefined),
      onDeleteFile: vi.fn().mockResolvedValue(true),
    };

    const emptyHtml = html(
      <SubmissionFilesSection
        files={[]}
        editable={true}
        uploading={false}
        uploadingFileName={null}
        refreshing={false}
        downloadingFileIds={new Set()}
        deletingFileId={null}
        uploadError={null}
        uploadSuccessMessage={null}
        refreshError={null}
        fileActionErrors={{}}
        fileActionSuccessMessage={null}
        {...baseHandlers}
      />,
    );
    expect(emptyHtml).toContain("Chưa có tệp đính kèm nào trong hồ sơ này");
    expect(emptyHtml).toContain("Bạn có thể tải lên tệp");
    expect(emptyHtml).toContain('accept=".pdf,application/pdf"');
    expect(emptyHtml).toContain("0/5");

    const sampleFiles = [
      {
        id: "f-clean",
        originalName: "bao-cao-tong-quan-rat-dai-khong-lam-vo-bo-cuc-tren-man-hinh-nho.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1_500_000,
        scanStatus: "CLEAN" as const,
        uploadedById: "user-a",
        createdAt: "2026-12-20T01:00:00.000Z",
      },
      {
        id: "f-pending",
        originalName: "slide-thuyet-trinh.pptx",
        mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        sizeBytes: 2_500_000,
        scanStatus: "PENDING" as const,
        uploadedById: "user-a",
        createdAt: "2026-12-20T01:05:00.000Z",
      },
      {
        id: "f-infected",
        originalName: "tep-loi.png",
        mimeType: "image/png",
        sizeBytes: 640_000,
        scanStatus: "INFECTED" as const,
        uploadedById: "user-a",
        createdAt: "2026-12-20T01:06:00.000Z",
      },
    ];

    const listHtml = html(
      <SubmissionFilesSection
        files={sampleFiles}
        editable={true}
        uploading={false}
        uploadingFileName={null}
        refreshing={false}
        downloadingFileIds={new Set()}
        deletingFileId={null}
        uploadError={{
          message: "Định dạng tệp không hợp lệ.",
          hint: "Xuất tài liệu sang PDF.",
          correlationId: "corr-upload-1",
        }}
        uploadSuccessMessage="Đã tải tệp lên. Tệp đã đạt kiểm tra an toàn."
        refreshError={null}
        fileActionErrors={{
          "f-clean": {
            message: "Tệp đang thuộc phiên bản nộp chính thức.",
            hint: "Không thể xóa tệp thuộc manifest chính thức.",
          },
        }}
        fileActionSuccessMessage={null}
        {...baseHandlers}
      />,
    );

    expect(listHtml).toContain("3/5");
    expect(listHtml).toContain("An toàn");
    expect(listHtml).toContain("Đang chờ kiểm tra an toàn");
    expect(listHtml).toContain("Không an toàn");
    expect(listHtml).toContain("overflow-wrap:anywhere");
    expect(listHtml).toContain("Tải xuống bao-cao-tong-quan");
    expect(listHtml).not.toContain("Tải xuống slide-thuyet-trinh.pptx");
    expect(listHtml).not.toContain("Tải xuống tep-loi.png");
    expect(listHtml).toContain("Chưa thể tải tệp lên");
    expect(listHtml).toContain("corr-upload-1");
    expect(listHtml).toContain("Tệp đang thuộc phiên bản nộp chính thức.");

    const readonlyHtml = html(
      <SubmissionFilesSection
        files={sampleFiles}
        editable={false}
        editabilityReason="Hồ sơ đang trong giai đoạn chấm điểm."
        uploading={false}
        uploadingFileName={null}
        refreshing={false}
        downloadingFileIds={new Set()}
        deletingFileId={null}
        uploadError={null}
        uploadSuccessMessage={null}
        refreshError={null}
        fileActionErrors={{}}
        fileActionSuccessMessage={null}
        {...baseHandlers}
      />,
    );
    expect(readonlyHtml).toContain("Hồ sơ đang trong giai đoạn chấm điểm.");
    expect(readonlyHtml).not.toContain("Chọn tệp tải lên");
    expect(readonlyHtml).not.toContain('aria-label="Xóa ');
    expect(readonlyHtml).toContain("Tải xuống bao-cao-tong-quan");

    const limitHtml = html(
      <SubmissionFilesSection
        files={[
          ...sampleFiles,
          { ...sampleFiles[0]!, id: "f-4", originalName: "f4.pdf" },
          { ...sampleFiles[0]!, id: "f-5", originalName: "f5.pdf" },
        ]}
        editable={true}
        uploading={false}
        uploadingFileName={null}
        refreshing={false}
        downloadingFileIds={new Set()}
        deletingFileId={null}
        uploadError={null}
        uploadSuccessMessage={null}
        refreshError={null}
        fileActionErrors={{}}
        fileActionSuccessMessage={null}
        {...baseHandlers}
      />,
    );
    expect(limitHtml).toContain("Đã đủ 5/5 tệp");
  });

  it("checklist FILE_FORMAT liệt kê đúng các tệp chưa CLEAN và báo kết quả cũ khi tệp đổi (T-089)", () => {
    const markup = html(
      <PreflightSubmitPanel
        team={SAMPLE_TEAM}
        submissionStatus="DRAFT"
        currentVersion={5}
        submittedVersion={null}
        files={[
          {
            id: "f-clean",
            originalName: "an-toan.pdf",
            mimeType: "application/pdf",
            sizeBytes: 1024,
            scanStatus: "CLEAN",
            uploadedById: "user-a",
            createdAt: "2026-12-20T01:00:00.000Z",
          },
          {
            id: "f-pending",
            originalName: "dang-cho.pptx",
            mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            sizeBytes: 2048,
            scanStatus: "PENDING",
            uploadedById: "user-a",
            createdAt: "2026-12-20T01:01:00.000Z",
          },
          {
            id: "f-infected",
            originalName: "doc-hai.png",
            mimeType: "image/png",
            sizeBytes: 3072,
            scanStatus: "INFECTED",
            uploadedById: "user-a",
            createdAt: "2026-12-20T01:02:00.000Z",
          },
        ]}
        filesChangedAfterPreflight={true}
        hasUnsavedChanges={false}
        isSavingDraft={false}
        restoringVersion={null}
        hasValidationErrors={false}
        preflightResult={{
          passed: false,
          checkedVersion: 5,
          checks: [
            {
              key: "FILE_FORMAT",
              ok: false,
              severity: "BLOCKING",
              message: "Định dạng và kết quả kiểm tra an toàn của tệp đính kèm.",
              hint: "Chờ kiểm tra xong hoặc thay tệp không an toàn bằng PDF khác.",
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

    expect(markup).toContain("preflight-non-clean-files");
    expect(markup).toContain("dang-cho.pptx");
    expect(markup).toContain("doc-hai.png");
    expect(markup).not.toContain("an-toan.pdf");
    expect(markup).toContain("Danh sách hoặc trạng thái tệp đính kèm đã thay đổi");
    expect(markup).toContain("Tệp đính kèm đã thay đổi sau lần kiểm tra bản #5");
  });

  it("ẩn điều kiện và tỷ lệ liên trường khi cuộc thi đặt minUniversities = 1 (T-419)", () => {
    const markup = html(
      <PreflightSubmitPanel
        team={{
          ...SAMPLE_TEAM,
          competition: { ...SAMPLE_TEAM.competition, minUniversities: 1 },
          eligibility: { ...SAMPLE_TEAM.eligibility, universityCount: 1 },
        }}
        submissionStatus="DRAFT"
        currentVersion={5}
        submittedVersion={null}
        hasUnsavedChanges={false}
        isSavingDraft={false}
        restoringVersion={null}
        hasValidationErrors={false}
        preflightResult={{
          passed: true,
          checkedVersion: 5,
          checks: [
            { key: "TEAM_SIZE", ok: true, severity: "BLOCKING", message: "Quy mô đội thi." },
            {
              key: "INTER_SCHOOL",
              ok: true,
              severity: "BLOCKING",
              message: "Số trường khác nhau trong đội.",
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

    expect(markup).toContain("Đội đã đủ quy mô dự thi");
    expect(markup).not.toContain("điều kiện liên trường");
    expect(markup).not.toContain("1/1 trường thành viên");
    expect(markup).not.toContain("Số trường khác nhau trong đội.");
  });
});
