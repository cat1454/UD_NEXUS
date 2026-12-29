// E2E cho màn hình Chi tiết cuộc thi (SC-02, T-042): kiểm thử 5 khối nội dung,
// cuộn ngang dòng thời gian vòng thi trên mobile 375px, mở rộng/thu gọn thể lệ,
// hộp thoại mời đăng nhập cho Khách (UF-01), điều hướng Sinh viên đã đăng nhập, trang 404,
// kiểm tra WCAG 2.2 AA và chụp ảnh minh chứng tại 1280px và 375px.
import path from "node:path";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { expectNoWcagViolations, expectNoWcagViolationsFullPage } from "./axe";
import { setPlaceholderSessionCookie } from "./session-cookie";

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
    contactEmail: "btc@dut.udn.vn",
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
  await setPlaceholderSessionCookie(page);
  await page.route(SESSION_API_GLOB, (route) =>
    route.fulfill({
      status: 200,
      json: {
        user: {
          id: "0194b4d2-8a4f-7b20-9a10-000000000101",
          email: "sv@vku.udn.vn",
          fullName: "Sinh viên ĐHĐN",
        },
        roles: { system: "STUDENT", organizerUnits: [] },
        verificationStatus: "DOMAIN_VERIFIED",
        accountStatus: "ACTIVE",
        sessionScope: "FULL",
        csrfToken: "csrf-e2e-token",
        consentRequired: false,
      },
    }),
  );
}

async function mockStaffSession(page: Page) {
  await setPlaceholderSessionCookie(page);
  await page.route(SESSION_API_GLOB, (route) =>
    route.fulfill({
      status: 200,
      json: {
        user: {
          id: "0194b4d2-8a4f-7b20-9a10-000000000102",
          email: "cb@vku.udn.vn",
          fullName: "Cán bộ ĐHĐN",
        },
        roles: { system: "STAFF", organizerUnits: [] },
        verificationStatus: "DOMAIN_VERIFIED",
        accountStatus: "ACTIVE",
        sessionScope: "FULL",
        csrfToken: "csrf-e2e-staff-token",
        consentRequired: false,
      },
    }),
  );
}

async function expectNoHorizontalOverflow(page: Page) {
  const fits = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  expect(fits, "trang không được tràn ngang").toBe(true);
}

async function captureEvidenceIfTargetViewport(page: Page, info: TestInfo, prefix: string) {
  const width = page.viewportSize()?.width;
  if (width !== 1280 && width !== 375) return;
  const filename = `${prefix}-${width}.png`;
  const targetPath =
    // eslint-disable-next-line turbo/no-undeclared-env-vars
    process.env.UPDATE_EVIDENCE === "1"
      ? path.join(EVIDENCE_DIR, filename)
      : info.outputPath(filename);
  await page.screenshot({
    path: targetPath,
    fullPage: true,
  });
}

function trackDetailRequests(page: Page) {
  const tracker = { count: 0 };
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === `/api/v1/competitions/${SLUG}`) tracker.count += 1;
  });
  return tracker;
}

/** Đồng hồ giả + header `Date` máy chủ khớp, hạn đăng ký cách mốc máy chủ `deadlineInSeconds` giây. */
const FAKE_SERVER_NOW_MS = Date.parse("2026-12-20T03:00:00.000Z");

async function openWithFakeClock(page: Page, deadlineInSeconds: number, over = {}) {
  await page.clock.install({ time: FAKE_SERVER_NOW_MS });
  await mockGuestSession(page);
  await page.route(DETAIL_API_GLOB, (route) =>
    route.fulfill({
      status: 200,
      headers: { date: new Date(FAKE_SERVER_NOW_MS).toUTCString() },
      json: sampleCompetitionPayload({
        registrationDeadline: new Date(FAKE_SERVER_NOW_MS + deadlineInSeconds * 1000).toISOString(),
        ...over,
      }),
    }),
  );
  await page.goto(`/competitions/${SLUG}`);
  await expect(page.getByRole("heading", { level: 1, name: "UD Hackathon 2026" })).toBeVisible();
}

async function readRemainingSeconds(page: Page): Promise<number> {
  const raw = await page.getByTestId("deadline-countdown").getAttribute("data-remaining-seconds");
  return Number(raw);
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
    await expect(page.getByText("Tối thiểu 2 trường Đại học Đà Nẵng")).toBeVisible();
    await expect(page.getByText("CLB IT DUT").first()).toBeVisible();

    // Khối 2: Dòng thời gian vòng thi ngang
    const timeline = page.getByRole("region", { name: "Dòng thời gian các vòng thi" });
    await expect(timeline).toBeVisible();
    await expect(timeline.getByText("Vòng Ý tưởng")).toBeVisible();
    await expect(timeline.getByText("Chung kết 48 giờ")).toBeVisible();

    // Kiểm tra không tràn ngang trang và chụp ảnh trạng thái bình thường
    await expectNoHorizontalOverflow(page);
    await captureEvidenceIfTargetViewport(page, info, "t-042-detail");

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
    await captureEvidenceIfTargetViewport(page, info, "t-042-rules-expanded");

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
    await captureEvidenceIfTargetViewport(page, info, "t-042-guest-login-modal");

    // Kiểm tra WCAG 2.2 AA trên trang + modal
    await expectNoWcagViolations(page, info);

    // Nhấn ESC đóng modal và trả focus về nút mở
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(hasTeamButton).toBeFocused();
  });

  test("Cuộc thi có Hội đồng: thể lệ nêu cách xét chọn trước khi đăng ký; cuộc thi khác thì không (T-339)", async ({
    page,
  }, info) => {
    await mockGuestSession(page);
    let councilRequired = true;
    await page.route(DETAIL_API_GLOB, (route) =>
      route.fulfill({
        json: sampleCompetitionPayload(councilRequired ? { councilRequired } : {}),
      }),
    );
    const note = page.getByText(/Trưởng Ban giám khảo xác nhận trước khi Ban tổ chức công bố/);

    await page.goto(`/competitions/${SLUG}`);
    await expect(note).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolationsFullPage(page, info);

    councilRequired = false;
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "UD Hackathon 2026" })).toBeVisible();
    await expect(note).toHaveCount(0);
  });

  test("Modal đăng nhập cho Khách: đóng bằng nút Đóng, focus vào trong modal và trả về nút mở, không refetch", async ({
    page,
  }) => {
    await mockGuestSession(page);
    const detailRequests = trackDetailRequests(page);
    await page.route(DETAIL_API_GLOB, (route) =>
      route.fulfill({ status: 200, json: sampleCompetitionPayload() }),
    );
    await page.goto(`/competitions/${SLUG}`);

    const dropButton = page.getByRole("button", { name: "Đăng ký ghép đội" });
    await dropButton.click();
    const dialog = page.getByRole("dialog", { name: "Đăng nhập để tiếp tục" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("tham gia Phiên ghép đội");
    const focusInside = await page.evaluate(
      () => document.querySelector("dialog")?.contains(document.activeElement) ?? false,
    );
    expect(focusInside).toBe(true);

    await dialog.getByRole("button", { name: "Đóng hộp thoại" }).click();
    await expect(dialog).toBeHidden();
    await expect(dropButton).toBeFocused();
    expect(detailRequests.count).toBe(1);
  });

  test("Sinh viên thấy đúng hai liên kết đăng ký và competitionId", async ({ page }, info) => {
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
    await expectNoWcagViolationsFullPage(page, info);
  });

  test("Tài khoản STAFF không nhận 2 liên kết CTA, bị vô hiệu hóa và thấy giải thích lý do", async ({
    page,
  }, info) => {
    await mockStaffSession(page);
    await page.route(DETAIL_API_GLOB, (route) =>
      route.fulfill({ status: 200, json: sampleCompetitionPayload() }),
    );

    await page.goto(`/competitions/${SLUG}`);
    await expect(page.getByRole("heading", { level: 1, name: "UD Hackathon 2026" })).toBeVisible();

    await expect(page.getByRole("link", { name: "Đã có đội" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Đăng ký ghép đội" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Đã có đội" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Đăng ký ghép đội" })).toBeDisabled();
    await expect(page.getByTestId("registration-note")).toContainText("sinh viên");

    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolationsFullPage(page, info);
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
    await captureEvidenceIfTargetViewport(page, info, "t-042-not-found");
  });

  test("PUBLISHED quá hạn: nhãn 'Đã công bố' + 'Đã hết hạn', không có 'Đang mở đăng ký', cả 2 CTA bị khóa", async ({
    page,
  }, info) => {
    await mockStudentSession(page);
    await page.route(DETAIL_API_GLOB, (route) =>
      route.fulfill({
        status: 200,
        json: sampleCompetitionPayload({ registrationDeadline: "2020-01-01T00:00:00.000Z" }),
      }),
    );
    await page.goto(`/competitions/${SLUG}`);
    await expect(page.getByRole("heading", { level: 1, name: "UD Hackathon 2026" })).toBeVisible();

    await expect(page.getByText("Đã công bố", { exact: true })).toBeVisible();
    await expect(page.getByText("Đang mở đăng ký")).toHaveCount(0);
    await expect(page.getByText("Đã hết hạn đăng ký").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Đã có đội" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Đăng ký ghép đội" })).toBeDisabled();
    await expect(page.getByRole("link", { name: "Đã có đội" })).toHaveCount(0);

    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolationsFullPage(page, info);
  });

  for (const status of ["JUDGING", "RESULTS_STAGED", "RESULTS_PUBLISHED", "ARCHIVED"] as const) {
    test(`Trạng thái ${status}: khóa CTA đăng ký dù sinh viên đã đăng nhập`, async ({ page }) => {
      await mockStudentSession(page);
      await page.route(DETAIL_API_GLOB, (route) =>
        route.fulfill({ status: 200, json: sampleCompetitionPayload({ status }) }),
      );
      await page.goto(`/competitions/${SLUG}`);
      await expect(page.getByRole("button", { name: "Đã có đội" })).toBeDisabled();
      await expect(page.getByRole("button", { name: "Đăng ký ghép đội" })).toBeDisabled();
      await expect(page.getByRole("link", { name: "Đăng ký ghép đội" })).toHaveCount(0);
    });
  }

  test("Đếm ngược phút cuối tới 0s tự chuyển 'Đã hết hạn', khóa CTA, không reload và không gọi thêm API-17", async ({
    page,
  }) => {
    const detailRequests = trackDetailRequests(page);
    await openWithFakeClock(page, 75);
    await page.evaluate(() => {
      (window as unknown as { __noReload: boolean }).__noReload = true;
    });
    expect(await readRemainingSeconds(page)).toBeGreaterThan(60);

    await page.clock.runFor(30_000);
    const critical = await readRemainingSeconds(page);
    expect(critical).toBeLessThanOrEqual(60);
    expect(critical).toBeGreaterThan(0);
    await expect(page.getByTestId("deadline-countdown")).toHaveAttribute("data-tone", "critical");

    // Đi qua mốc hạn: tự chuyển trạng thái, vẫn cùng một trang, không gọi lại API.
    await page.clock.runFor(60_000);
    await expect(page.getByTestId("deadline-countdown")).toHaveAttribute("data-tone", "expired");
    await expect(page.getByText("Đã hết hạn đăng ký").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Đăng ký ghép đội" })).toBeDisabled();
    await expect(page.getByText("Đang mở đăng ký")).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload),
    ).toBe(true);
    expect(detailRequests.count).toBe(1);
  });

  test("Mở rộng thể lệ và mở/đóng modal không tua ngược đồng hồ, không refetch API-17", async ({
    page,
  }) => {
    const detailRequests = trackDetailRequests(page);
    await openWithFakeClock(page, 90);
    await page.clock.runFor(20_000);
    const before = await readRemainingSeconds(page);

    await page.getByRole("button", { name: "Mở rộng" }).click();
    await page.getByRole("button", { name: "Đã có đội" }).click();
    await expect(page.getByRole("dialog", { name: "Đăng nhập để tiếp tục" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Thu gọn" }).click();

    const after = await readRemainingSeconds(page);
    expect(after).toBeLessThanOrEqual(before);
    expect(before - after).toBeLessThanOrEqual(3);
    expect(detailRequests.count).toBe(1);
  });

  test("Có file thể lệ: tải PDF qua API-18 với tên tệp an toàn", async ({ page }) => {
    await mockGuestSession(page);
    await page.route(DETAIL_API_GLOB, (route) =>
      route.fulfill({ status: 200, json: sampleCompetitionPayload() }),
    );
    await page.route(`**/api/v1/competitions/${SLUG}/rules-file`, (route) =>
      route.fulfill({
        status: 200,
        headers: {
          "content-type": "application/pdf",
          "content-disposition": 'attachment; filename="the-le-ud-hackathon.pdf"',
        },
        body: "%PDF-1.4\n%%EOF",
      }),
    );
    await page.goto(`/competitions/${SLUG}`);

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Tải thể lệ PDF" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^[A-Za-z0-9_.-]+\.pdf$/);
  });

  test("Không có file thể lệ: ẩn nút tải, hiện trạng thái rõ ràng và không gọi API-18", async ({
    page,
  }, info) => {
    await mockGuestSession(page);
    let rulesFileRequests = 0;
    await page.route(`**/api/v1/competitions/${SLUG}/rules-file`, (route) => {
      rulesFileRequests += 1;
      return route.fulfill({ status: 404, json: { errorCode: "NOT_FOUND" } });
    });
    await page.route(DETAIL_API_GLOB, (route) =>
      route.fulfill({ status: 200, json: sampleCompetitionPayload({ rulesFileUrl: null }) }),
    );
    await page.goto(`/competitions/${SLUG}`);

    await expect(page.getByText("Chưa có tệp thể lệ PDF.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Tải thể lệ PDF" })).toHaveCount(0);
    expect(rulesFileRequests).toBe(0);
    await expectNoWcagViolationsFullPage(page, info);
  });

  test("Lỗi mạng: hiện thông báo thân thiện có nút thử lại và phục hồi khi mạng về", async ({
    page,
  }, info) => {
    await mockGuestSession(page);
    let online = false;
    await page.route(DETAIL_API_GLOB, (route) =>
      online
        ? route.fulfill({ status: 200, json: sampleCompetitionPayload() })
        : route.abort("failed"),
    );
    await page.goto(`/competitions/${SLUG}`);

    await expect(page.getByText("Không kết nối được tới máy chủ.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Quay lại danh sách cuộc thi" })).toBeVisible();
    await expectNoWcagViolations(page, info);

    online = true;
    await page.getByRole("button", { name: /thử lại/i }).click();
    await expect(page.getByRole("heading", { level: 1, name: "UD Hackathon 2026" })).toBeVisible();
  });

  test("Tiêu đề dài và URL 120 ký tự không gây tràn ngang ở 320, 375, 768, 1024, 1280px trước và sau khi mở rộng thể lệ", async ({
    page,
  }) => {
    const longTitle = "UDNEXUS".repeat(12);
    const longUrl = `https://udnexus.udn.vn/the-le/${"a".repeat(90)}`;
    expect(longUrl.length).toBe(120);

    await mockGuestSession(page);
    await page.route(DETAIL_API_GLOB, (route) =>
      route.fulfill({
        status: 200,
        json: sampleCompetitionPayload({
          title: longTitle,
          eligibilitySummary: `Xem chi tiết điều kiện dự thi tại ${longUrl} trước khi đăng ký.`,
        }),
      }),
    );

    await page.goto(`/competitions/${SLUG}`);
    await expect(page.getByRole("heading", { level: 1, name: longTitle })).toBeVisible();

    for (const width of [320, 375, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expectNoHorizontalOverflow(page);
    }

    await page.getByRole("button", { name: "Mở rộng" }).click();
    await expect(page.getByText(longUrl)).toBeVisible();

    for (const width of [320, 375, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expectNoHorizontalOverflow(page);
    }
  });

  test("JUDGING dù hạn còn dưới 72 giờ vẫn hiện 'Đã đóng đăng ký' thay vì cảnh báo đếm ngược", async ({
    page,
  }) => {
    await openWithFakeClock(page, 10 * 3600, {
      status: "JUDGING",
      rounds: [],
      dropSessions: [],
    });

    await expect(page.getByText("Đã đóng đăng ký").first()).toBeVisible();
    await expect(page.getByText("Dưới 72 giờ")).toHaveCount(0);
    await expect(page.getByText("Vuốt ngang để xem các vòng")).toHaveCount(0);
    await expect(page.getByText("tự lập đội")).toHaveCount(0);
  });

  test("Hết hạn khi đang mở modal đăng nhập sẽ đóng modal và chuyển focus tới lý do đóng đăng ký", async ({
    page,
  }) => {
    await openWithFakeClock(page, 10);
    await page.getByRole("button", { name: "Đã có đội" }).click();
    const dialog = page.getByRole("dialog", { name: "Đăng nhập để tiếp tục" });
    await expect(dialog).toBeVisible();

    await page.clock.runFor(15_000);
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("registration-note")).toBeFocused();
  });
});
