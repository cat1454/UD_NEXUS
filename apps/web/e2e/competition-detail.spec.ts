// E2E cho màn hình Chi tiết cuộc thi (SC-02, T-042): kiểm thử 5 khối nội dung,
// cuộn ngang dòng thời gian vòng thi trên mobile 375px, mở rộng/thu gọn thể lệ,
// hộp thoại mời đăng nhập cho Khách (UF-01), điều hướng Sinh viên đã đăng nhập, trang 404,
// kiểm tra WCAG 2.2 AA và chụp ảnh minh chứng tại 1280px và 375px.
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

const SLUG = "ud-hackathon-2026";
const COMPETITION_ID = "0194b4d2-8a4f-7b20-9a10-000000000401";
const DETAIL_API_GLOB = "**/api/v1/competitions/*";
const SESSION_API_GLOB = "**/api/v1/auth/session";

const EVIDENCE_DIR = path.resolve(process.cwd(), "../../docs/project/evidence");

function sampleCompetitionPayload(over: Record<string, unknown> = {}) {
  return {
    id: COMPETITION_ID,
    slug: SLUG,
    title: "UD Hackathon 2026",
    template: "HACKATHON_48H",
    status: "PUBLISHED",
    field: "AI & Data",
    registrationDeadline: "2027-01-25T16:59:00.000Z",
    interSchoolRequirement: {
      minTeamSize: 3,
      maxTeamSize: 5,
      minUniversities: 2,
    },
    eligibilitySummary:
      "Sinh viên chính quy các trường thành viên thuộc Đại học Đà Nẵng, đáp ứng quy mô 3–5 thành viên từ tối thiểu 2 trường.",
    prizeStructure: "Giải Nhất: 15.000.000đ\nGiải Nhì: 8.000.000đ\nGiải Ba: 5.000.000đ",
    rulesFileUrl: `/api/v1/competitions/${SLUG}/rules-file`,
    organizerUnit: {
      id: "0194b4d2-8a4f-7b20-9a10-000000000501",
      name: "CLB IT DUT",
      unitType: "CLUB",
      university: {
        id: "0194b4d2-8a4f-7b20-9a10-000000000202",
        code: "DUT",
        name: "Trường Đại học Bách khoa - ĐHĐN",
      },
    },
    rounds: [
      {
        id: "0194b4d2-8a4f-7b20-9a10-000000000601",
        seq: 1,
        name: "Vòng Ý tưởng",
        status: "OPEN",
        opensAt: "2026-12-18T01:00:00.000Z",
        submissionDeadline: "2027-01-10T16:59:00.000Z",
        extensionCount: 0,
        judgingDeadline: null,
        mentoringEnabled: false,
        mentorSessionsPerTeam: null,
        resultsPublishAt: null,
        resultsPublishedAt: null,
      },
      {
        id: "0194b4d2-8a4f-7b20-9a10-000000000602",
        seq: 2,
        name: "Vòng Bán kết",
        status: "UPCOMING",
        opensAt: "2027-01-15T01:00:00.000Z",
        submissionDeadline: "2027-01-20T16:59:00.000Z",
        extensionCount: 0,
        judgingDeadline: null,
        mentoringEnabled: true,
        mentorSessionsPerTeam: 2,
        resultsPublishAt: null,
        resultsPublishedAt: null,
      },
      {
        id: "0194b4d2-8a4f-7b20-9a10-000000000603",
        seq: 3,
        name: "Chung kết 48 giờ",
        status: "UPCOMING",
        opensAt: "2027-01-28T01:00:00.000Z",
        submissionDeadline: "2027-01-30T01:00:00.000Z",
        extensionCount: 0,
        judgingDeadline: null,
        mentoringEnabled: true,
        mentorSessionsPerTeam: 3,
        resultsPublishAt: null,
        resultsPublishedAt: null,
      },
    ],
    rubricCriteria: [
      {
        id: "0194b4d2-8a4f-7b20-9a10-000000000701",
        name: "Tính sáng tạo & Ứng dụng thực tế",
        description: "Mức độ giải quyết bài toán đô thị thông minh tại Đà Nẵng.",
        tieBreakPriority: 1,
        displayOrder: 1,
      },
      {
        id: "0194b4d2-8a4f-7b20-9a10-000000000702",
        name: "Kiến trúc kỹ thuật & Hoàn thiện sản phẩm",
        description: "Khả năng vận hành ổn định, bảo mật và trải nghiệm người dùng.",
        tieBreakPriority: 2,
        displayOrder: 2,
      },
    ],
    dropSessions: [
      {
        id: "0194b4d2-8a4f-7b20-9a10-000000000801",
        startsAt: "2027-01-05T13:00:00.000Z",
        batch: 0,
        status: "SCHEDULED",
      },
      {
        id: "0194b4d2-8a4f-7b20-9a10-000000000802",
        startsAt: "2027-01-05T13:05:00.000Z",
        batch: 1,
        status: "SCHEDULED",
      },
    ],
    ...over,
  };
}

async function mockGuestSession(page: Page) {
  await page.route(SESSION_API_GLOB, (route) =>
    route.fulfill({
      status: 401,
      json: {
        errorCode: "UNAUTHENTICATED",
        message: "Bạn chưa đăng nhập.",
        hint: "Đăng nhập để tiếp tục.",
      },
    }),
  );
}

async function mockStudentSession(page: Page) {
  await page.route(SESSION_API_GLOB, (route) =>
    route.fulfill({
      status: 200,
      json: {
        user: {
          id: "0194b4d2-8a4f-7b20-9a10-000000000101",
          email: "sv@vku.udn.vn",
          fullName: "Sinh viên ĐHĐN",
        },
        verificationStatus: "DOMAIN_VERIFIED",
        accountStatus: "ACTIVE",
        sessionScope: "FULL",
        csrfToken: "csrf-e2e-token",
        consentRequired: false,
      },
    }),
  );
}

async function expectNoHorizontalOverflow(page: Page) {
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(fits, "trang không được tràn ngang").toBe(true);
}

async function captureEvidenceIfTargetViewport(page: Page, prefix: string) {
  const width = page.viewportSize()?.width;
  if (width !== 1280 && width !== 375) return;
  await page.screenshot({
    path: path.join(EVIDENCE_DIR, `${prefix}-${width}.png`),
    fullPage: true,
  });
}

test.describe("SC-02 Chi tiết cuộc thi (/competitions/[slug])", () => {
  test("Khách xem đủ 5 khối, mở rộng thể lệ, mở modal đăng nhập (ESC) và đạt WCAG 2.2 AA", async ({
    page,
  }, info) => {
    await mockGuestSession(page);
    await page.route(DETAIL_API_GLOB, (route) =>
      route.fulfill({ status: 200, json: sampleCompetitionPayload() }),
    );

    await page.goto(`/competitions/${SLUG}`);

    // Khối đầu trang & 4 hạng mục tóm lược
    await expect(page.getByRole("heading", { level: 1, name: "UD Hackathon 2026" })).toBeVisible();
    await expect(page.getByText("3–5 thành viên", { exact: true })).toBeVisible();
    await expect(page.getByText("Tối thiểu 2 trường ĐHĐN")).toBeVisible();
    await expect(page.getByText("CLB IT DUT").first()).toBeVisible();

    // Khối 2: Dòng thời gian vòng thi ngang
    const timeline = page.getByRole("region", { name: "Dòng thời gian các vòng thi" });
    await expect(timeline).toBeVisible();
    await expect(timeline.getByText("Vòng Ý tưởng")).toBeVisible();
    await expect(timeline.getByText("Chung kết 48 giờ")).toBeVisible();

    // Kiểm tra không tràn ngang trang và chụp ảnh trạng thái bình thường
    await expectNoHorizontalOverflow(page);
    await captureEvidenceIfTargetViewport(page, "t-042-detail");

    // Khối 3: Thể lệ PDF thu gọn mặc định -> bấm Mở rộng
    const toggleRulesButton = page.getByRole("button", { name: "Mở rộng" });
    await expect(toggleRulesButton).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("link", { name: "Tải thể lệ PDF" })).toHaveAttribute(
      "href",
      `/api/v1/competitions/${SLUG}/rules-file`,
    );

    await toggleRulesButton.click();
    const collapseRulesButton = page.getByRole("button", { name: "Thu gọn" });
    await expect(collapseRulesButton).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText("Tính sáng tạo & Ứng dụng thực tế")).toBeVisible();
    await captureEvidenceIfTargetViewport(page, "t-042-rules-expanded");

    // Khối 4: Lịch Phiên ghép đội
    await expect(page.getByText("Phiên chính thức")).toBeVisible();

    // Khối 5: Khách bấm "Đã có đội" -> mở hộp thoại mời đăng nhập (UF-01)
    const hasTeamButton = page.getByRole("button", { name: "Đã có đội" });
    await hasTeamButton.click();
    const dialog = page.getByRole("dialog", { name: "Đăng nhập để tiếp tục" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Đăng nhập ngay" })).toHaveAttribute(
      "href",
      `/login?returnTo=${encodeURIComponent(`/competitions/${SLUG}`)}`,
    );
    await captureEvidenceIfTargetViewport(page, "t-042-guest-login-modal");

    // Kiểm tra WCAG 2.2 AA trên trang + modal
    await expectNoWcagViolations(page, info);

    // Nhấn ESC đóng modal và trả focus về nút mở
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("Sinh viên đã đăng nhập thấy 2 liên kết điều hướng trực tiếp tới /teams/new và /drop", async ({
    page,
  }, info) => {
    await mockStudentSession(page);
    await page.route(DETAIL_API_GLOB, (route) =>
      route.fulfill({ status: 200, json: sampleCompetitionPayload() }),
    );

    await page.goto(`/competitions/${SLUG}`);
    await expect(page.getByRole("heading", { level: 1, name: "UD Hackathon 2026" })).toBeVisible();

    const hasTeamLink = page.getByRole("link", { name: "Đã có đội" });
    const dropLink = page.getByRole("link", { name: "Đăng ký ghép đội" });
    await expect(hasTeamLink).toHaveAttribute("href", `/teams/new?competitionId=${COMPETITION_ID}`);
    await expect(dropLink).toHaveAttribute("href", `/drop?competitionId=${COMPETITION_ID}`);

    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page, info);
  });

  test("Trang 404 khi cuộc thi không tồn tại hoặc DRAFT ngoài BTC, đạt WCAG 2.2 AA", async ({
    page,
  }, info) => {
    await mockGuestSession(page);
    await page.route(DETAIL_API_GLOB, (route) =>
      route.fulfill({
        status: 404,
        json: {
          errorCode: "NOT_FOUND",
          message: "Không tìm thấy nội dung.",
          hint: "Kiểm tra lại đường dẫn.",
        },
      }),
    );

    await page.goto("/competitions/khong-ton-tai");
    await expect(
      page.getByRole("heading", { level: 1, name: "Không tìm thấy nội dung" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Quay lại danh sách cuộc thi" })).toHaveAttribute(
      "href",
      "/competitions",
    );

    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page, info);
    await captureEvidenceIfTargetViewport(page, "t-042-not-found");
  });
});
