// Kiểm thử logic validation (Zod studentVerificationDecisionBodySchema) và giao diện BTC xác minh sinh viên (B12, SC-25).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CompetitionTeamsVerificationView } from "./competition-teams-verification-view";
import {
  STUDENT_VERIFICATION_REASON_MAX_LENGTH,
  canVerifyInCompetition,
  formatDeclaredUniversity,
  formatTeamMemberRole,
  getFallbackValidPage,
  isAllStudentsVerified,
  isValidUuid,
  validateStudentVerificationDecision,
  type UnverifiedStudentsPageData,
} from "./student-verification-model";
import { CompetitionTeamsWorkspaceTabs } from "@/components/organizer/competition-teams-workspace-tabs";

const html = (node: React.ReactElement) => renderToStaticMarkup(node);

const SAMPLE_COMPETITION_ID = "0194b4d2-8a4f-7b20-9a10-000000000010";

const SAMPLE_PAGE_DATA: UnverifiedStudentsPageData = {
  data: [
    {
      userId: "0194b4d2-8a4f-7b20-9a10-000000000101",
      fullName: "Nguyễn Văn Minh",
      email: "minh.nguyen@gmail.com",
      studentCode: "102240001",
      verificationStatus: "UNVERIFIED",
      universityId: "0194b4d2-8a4f-7b20-9a10-000000000201",
      university: {
        id: "0194b4d2-8a4f-7b20-9a10-000000000201",
        code: "DUT",
        name: "Trường Đại học Bách khoa - Đại học Đà Nẵng",
      },
      team: {
        id: "0194b4d2-8a4f-7b20-9a10-000000000301",
        name: "Đà Nẵng Xanh",
        status: "RECRUITING",
        memberRole: "LEADER",
        joinedAt: "2026-12-01T08:00:00.000Z",
      },
    },
  ],
  meta: {
    page: 1,
    size: 20,
    total: 1,
    totalPages: 1,
  },
};

describe("validateStudentVerificationDecision", () => {
  it("cho phép VERIFY không kèm ghi chú hoặc chỉ có khoảng trắng", () => {
    expect(validateStudentVerificationDecision("VERIFY", "")).toEqual({
      ok: true,
      payload: { decision: "VERIFY" },
    });
    expect(validateStudentVerificationDecision("VERIFY", "   \t  ")).toEqual({
      ok: true,
      payload: { decision: "VERIFY" },
    });
  });

  it("chuẩn hóa ghi chú tùy chọn khi VERIFY", () => {
    expect(validateStudentVerificationDecision("VERIFY", "  Đã đối chiếu thẻ sinh viên  ")).toEqual(
      {
        ok: true,
        payload: {
          decision: "VERIFY",
          reason: "Đã đối chiếu thẻ sinh viên",
        },
      },
    );
  });

  it("chặn REJECT khi thiếu lý do hoặc chỉ có khoảng trắng", () => {
    const emptyResult = validateStudentVerificationDecision("REJECT", "");
    expect(emptyResult.ok).toBe(false);
    if (!emptyResult.ok) {
      expect(emptyResult.error).toContain("Bắt buộc nhập lý do");
    }

    const whitespaceResult = validateStudentVerificationDecision("REJECT", "   \n\t  ");
    expect(whitespaceResult.ok).toBe(false);
    if (!whitespaceResult.ok) {
      expect(whitespaceResult.error).toContain("Bắt buộc nhập lý do");
    }
  });

  it("chặn REJECT khi lý do vượt quá 500 ký tự hoặc chứa ký tự NUL", () => {
    const tooLong = "a".repeat(STUDENT_VERIFICATION_REASON_MAX_LENGTH + 1);
    const longResult = validateStudentVerificationDecision("REJECT", tooLong);
    expect(longResult.ok).toBe(false);

    const nulResult = validateStudentVerificationDecision("REJECT", "Không khớp\u0000MSSV");
    expect(nulResult.ok).toBe(false);
  });

  it("cho phép REJECT khi có lý do hợp lệ và cắt khoảng trắng hai đầu", () => {
    expect(
      validateStudentVerificationDecision(
        "REJECT",
        "  MSSV không khớp danh sách sinh viên khóa 2024 của trường.  ",
      ),
    ).toEqual({
      ok: true,
      payload: {
        decision: "REJECT",
        reason: "MSSV không khớp danh sách sinh viên khóa 2024 của trường.",
      },
    });
  });
});

describe("organizer student verification helpers", () => {
  it("kiểm tra định dạng UUID và hiển thị thông tin trường/vai trò", () => {
    expect(isValidUuid(SAMPLE_COMPETITION_ID)).toBe(true);
    expect(isValidUuid("not-a-uuid")).toBe(false);
    expect(formatTeamMemberRole("LEADER")).toBe("Trưởng nhóm");
    expect(formatTeamMemberRole("MEMBER")).toBe("Thành viên");
    expect(
      formatDeclaredUniversity({
        id: "0194b4d2-8a4f-7b20-9a10-000000000201",
        code: "VKU",
        name: "Trường ĐH CNTT & TT Việt - Hàn",
      }),
    ).toBe("VKU — Trường ĐH CNTT & TT Việt - Hàn");
    expect(formatDeclaredUniversity(null)).toBe("Chưa khai báo");
  });

  it("chỉ cho phép xác minh ở trạng thái cuộc thi đang hoạt động", () => {
    expect(canVerifyInCompetition("PUBLISHED")).toBe(true);
    expect(canVerifyInCompetition("JUDGING")).toBe(true);
    expect(canVerifyInCompetition("DRAFT")).toBe(false);
    expect(canVerifyInCompetition("ARCHIVED")).toBe(false);
  });
});

describe("CompetitionTeamsWorkspaceTabs", () => {
  it("lối quay lại và tên cuộc thi đứng trên dải tab; chỉ tab đang chọn có gạch chân màu", () => {
    const markup = html(
      <CompetitionTeamsWorkspaceTabs
        competitionId={SAMPLE_COMPETITION_ID}
        competitionTitle="AI Challenge 2026"
        competitionStatus="PUBLISHED"
        organizerUnitName="CLB Công nghệ ĐHĐN"
        initialData={SAMPLE_PAGE_DATA}
      />,
    );
    const tabs = markup.indexOf('aria-label="Quản lý đội thi"');
    expect(markup.match(/<h1/g)).toHaveLength(1);
    expect(markup.indexOf("Quay lại không gian Ban tổ chức")).toBeLessThan(tabs);
    expect(markup.indexOf("AI Challenge 2026")).toBeLessThan(tabs);
    const monitoring = /<button[^>]*aria-selected="false"[^>]*>\s*Giám sát đội/.exec(markup)?.[0];
    expect(monitoring).toContain("border-transparent");
  });
});

describe("CompetitionTeamsVerificationView", () => {
  it("hiển thị số sinh viên chờ đối chiếu, thông tin sinh viên và nút Xác nhận/Từ chối", () => {
    const markup = html(
      <CompetitionTeamsVerificationView
        competitionId={SAMPLE_COMPETITION_ID}
        competitionTitle="AI Challenge 2026"
        competitionStatus="PUBLISHED"
        organizerUnitName="CLB Công nghệ ĐHĐN"
        initialData={SAMPLE_PAGE_DATA}
      />,
    );

    // Tên cuộc thi và lối quay lại nằm ở khung trang chung, không lặp trong từng tab.
    expect(markup).not.toContain("<h1");
    expect(markup).toContain("Sinh viên chờ đối chiếu (");
    expect(markup).toContain("Chưa xác minh");
    expect(markup).toContain("Nguyễn Văn Minh");
    expect(markup).toContain("minh.nguyen@gmail.com");
    expect(markup).toContain("DUT — Trường Đại học Bách khoa - Đại học Đà Nẵng");
    expect(markup).toContain("102240001");
    expect(markup).toContain("Đà Nẵng Xanh");
    expect(markup).toContain("Trưởng nhóm");
    expect(markup).toContain('aria-label="Xác nhận sinh viên Nguyễn Văn Minh"');
    expect(markup).toContain('aria-label="Từ chối xác minh sinh viên Nguyễn Văn Minh"');
  });

  it("hiển thị trạng thái trống khi không còn sinh viên chưa xác minh", () => {
    const markup = html(
      <CompetitionTeamsVerificationView
        competitionId={SAMPLE_COMPETITION_ID}
        competitionTitle="AI Challenge 2026"
        competitionStatus="PUBLISHED"
        organizerUnitName="CLB Công nghệ ĐHĐN"
        initialData={{
          data: [],
          meta: { page: 1, size: 20, total: 0, totalPages: 0 },
        }}
      />,
    );

    expect(markup).toContain("Không có sinh viên chưa xác minh");
  });

  it("hiển thị ErrorAlert khi tải danh sách thất bại", () => {
    const markup = html(
      <CompetitionTeamsVerificationView
        competitionId={SAMPLE_COMPETITION_ID}
        competitionTitle="AI Challenge 2026"
        competitionStatus="PUBLISHED"
        organizerUnitName="CLB Công nghệ ĐHĐN"
        initialError={{
          code: "FORBIDDEN",
          message: "Bạn không có quyền xem danh sách sinh viên của cuộc thi này.",
          hint: "Chỉ thành viên Ban tổ chức thuộc đơn vị tổ chức mới được phép truy cập.",
          correlationId: "corr-105",
        }}
      />,
    );

    expect(markup).toContain('role="alert"');
    expect(markup).toContain("Bạn không có quyền xem danh sách sinh viên của cuộc thi này.");
    expect(markup).toContain("corr-105");
  });

  it("vô hiệu hóa nút xác minh và cảnh báo khi cuộc thi đang ở trạng thái DRAFT", () => {
    const markup = html(
      <CompetitionTeamsVerificationView
        competitionId={SAMPLE_COMPETITION_ID}
        competitionTitle="AI Challenge 2026"
        competitionStatus="DRAFT"
        organizerUnitName="CLB Công nghệ ĐHĐN"
        initialData={SAMPLE_PAGE_DATA}
      />,
    );

    expect(markup).toContain("Cuộc thi chưa ở trạng thái cho phép xác minh");
    expect(markup).toContain("Cuộc thi chưa mở xác minh");
    expect(markup).toMatch(/aria-label="Xác nhận sinh viên Nguyễn Văn Minh"[^>]*disabled=""/);
    expect(markup).toMatch(
      /aria-label="Từ chối xác minh sinh viên Nguyễn Văn Minh"[^>]*disabled=""/,
    );
  });

  it("không báo đã đối chiếu hết khi xác nhận người cuối ở trang 2 (21 → 20)", () => {
    expect(getFallbackValidPage(2, 0, { total: 20, totalPages: 1 })).toBe(1);
    expect(isAllStudentsVerified(0, { total: 20 })).toBe(false);

    const stalePage2: UnverifiedStudentsPageData = {
      data: [],
      meta: { page: 2, size: 20, total: 20, totalPages: 1 },
    };
    const markup = html(
      <CompetitionTeamsVerificationView
        competitionId={SAMPLE_COMPETITION_ID}
        competitionTitle="AI Challenge 2026"
        competitionStatus="REGISTRATION"
        organizerUnitName="CLB Công nghệ ĐHĐN"
        initialData={stalePage2}
      />,
    );

    expect(markup).not.toContain("Không có sinh viên chưa xác minh");
    expect(markup).toContain("vẫn còn");
    expect(markup).toContain("Quay về trang 1");
  });

  it("báo đã hoàn tất khi xác nhận người cuối cùng (1 → 0) và giữ nguyên trang khi ở giữa danh sách", () => {
    // 1 → 0: total === 0 nên báo hoàn tất, không tải lại trang khác
    expect(getFallbackValidPage(1, 0, { total: 0, totalPages: 0 })).toBeNull();
    expect(isAllStudentsVerified(0, { total: 0 })).toBe(true);

    // Ở giữa danh sách (còn 19 dòng trên trang 1 / 20 tổng): giữ nguyên trang hiện tại
    expect(getFallbackValidPage(1, 19, { total: 20, totalPages: 1 })).toBeNull();
    expect(isAllStudentsVerified(19, { total: 20 })).toBe(false);
  });
});
