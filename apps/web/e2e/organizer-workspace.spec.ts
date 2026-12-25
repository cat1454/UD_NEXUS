import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import type { MonitoredTeam, PaginatedResponse } from "../lib/organizer/workspace-api";
import { expectNoWcagViolations } from "./axe";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

const DAY_MS = 24 * 60 * 60 * 1000;

async function expectNoHorizontalOverflow(page: Page) {
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
  }
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function monitorResponse(group: MonitoredTeam["group"], name: string, total: number) {
  return {
    data: [
      {
        teamId: randomUUID(),
        name,
        group,
        teamStatus: group === "SUBMITTED" ? "ELIGIBLE" : "RECRUITING",
        memberCount: 3,
        universityCount: 2,
        reasons: [],
        submissionStatus: group === "SUBMITTED" ? "SUBMITTED" : null,
        createdAt: "2026-12-15T00:00:00.000Z",
      },
    ],
    meta: { page: 1, size: 20, total, totalPages: Math.ceil(total / 20) },
  } satisfies PaginatedResponse<MonitoredTeam>;
}

// Đợi trình duyệt nhận hết phản hồi và có cơ hội render state từ request đã hoàn thành.
async function waitForMonitorResponse(page: Page, group: MonitoredTeam["group"], roundId?: string) {
  const response = await page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname.endsWith("/teams") &&
      url.searchParams.get("group") === group &&
      url.searchParams.get("roundId") === (roundId ?? null)
    );
  });
  await response.finished();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

async function expectLatestMonitorRequestWins(page: Page, competitionId: string, roundId: string) {
  const teamsRoute = `**/api/v1/organizer/competitions/${competitionId}/teams?*`;
  const groupSelect = page.getByLabel("Nhóm trạng thái");
  const list = page.getByRole("region", { name: "Danh sách đội" });
  const current = monitorResponse("SUBMITTED", "Đội B mới nhất", 42);
  const stale = monitorResponse("NOT_INTER_SCHOOL", "Đội A lỗi thời", 1);

  // A chạy trước nhưng trả kết quả sau B: không được ghi đè hàng hay metadata của B.
  const aStarted = deferred();
  const releaseA = deferred();
  await page.route(teamsRoute, async (route) => {
    const group = new URL(route.request().url()).searchParams.get("group");
    if (group === "NOT_INTER_SCHOOL") {
      aStarted.resolve();
      await releaseA.promise;
      await route.fulfill({ json: stale });
    } else {
      await route.fulfill({ json: current });
    }
  });
  try {
    await groupSelect.selectOption("NOT_INTER_SCHOOL");
    await aStarted.promise;
    await groupSelect.selectOption("SUBMITTED");
    await expect(list.getByRole("cell", { name: "Đội B mới nhất" })).toBeVisible();
    await expect(list.getByText("42 đội · Trang 1/3")).toBeVisible();
    const aFinished = waitForMonitorResponse(page, "NOT_INTER_SCHOOL");
    releaseA.resolve();
    await aFinished;
    await expect(groupSelect).toHaveValue("SUBMITTED");
    await expect(page.getByText("Nhóm hiện chọn: Đã nộp hợp lệ")).toBeVisible();
    await expect(list.getByRole("cell", { name: "Đội B mới nhất" })).toBeVisible();
    await expect(list.getByRole("cell", { name: "Đội A lỗi thời" })).toHaveCount(0);
    await expect(list.getByText("42 đội · Trang 1/3")).toBeVisible();
    await expect(list.getByRole("navigation", { name: "Phân trang đội thi" })).toBeVisible();
    await expect(list).toHaveAttribute("aria-busy", "false");
  } finally {
    releaseA.resolve();
    await page.unroute(teamsRoute);
  }

  // Đổi vòng trong cùng nhóm: A trả lỗi khi B còn đang tải, không được báo lỗi hoặc
  // kết thúc loading của B.
  const roundSelect = page.getByLabel("Vòng thi");
  const errorStarted = deferred();
  const releaseError = deferred();
  const bStarted = deferred();
  const releaseB = deferred();
  await page.route(teamsRoute, async (route) => {
    const selectedRound = new URL(route.request().url()).searchParams.get("roundId");
    if (selectedRound === roundId) {
      errorStarted.resolve();
      await releaseError.promise;
      await route.fulfill({
        status: 409,
        json: {
          statusCode: 409,
          errorCode: "CONFLICT",
          message: "Lỗi từ request A",
          hint: "Thử lại.",
        },
      });
    } else {
      bStarted.resolve();
      await releaseB.promise;
      await route.fulfill({ json: current });
    }
  });
  try {
    await roundSelect.selectOption(roundId);
    await errorStarted.promise;
    await roundSelect.selectOption("");
    await bStarted.promise;
    await expect(list).toHaveAttribute("aria-busy", "true");
    const aFinished = waitForMonitorResponse(page, "SUBMITTED", roundId);
    releaseError.resolve();
    await aFinished;
    await expect(list).toHaveAttribute("aria-busy", "true");
    await expect(page.getByText("Lỗi từ request A")).toHaveCount(0);
    const bFinished = waitForMonitorResponse(page, "SUBMITTED");
    releaseB.resolve();
    await bFinished;
    await expect(list).toHaveAttribute("aria-busy", "false");
    await expect(page.getByText("Lỗi từ request A")).toHaveCount(0);
    await expect(roundSelect).toHaveValue("");
    await expect(list.getByRole("cell", { name: "Đội B mới nhất" })).toBeVisible();
    await expect(list.getByText("42 đội · Trang 1/3")).toBeVisible();
  } finally {
    releaseError.resolve();
    releaseB.resolve();
    await page.unroute(teamsRoute);
  }

  // Lỗi của request hiện hành vẫn phải hiển thị và nút Thử lại tải đúng bộ lọc.
  let requests = 0;
  await page.route(teamsRoute, (route) => {
    expect(new URL(route.request().url()).searchParams.get("group")).toBe("NOT_INTER_SCHOOL");
    requests += 1;
    return requests === 1
      ? route.fulfill({
          status: 409,
          json: {
            statusCode: 409,
            errorCode: "CONFLICT",
            message: "Lỗi hiện hành",
            hint: "Thử lại.",
          },
        })
      : route.fulfill({ json: stale });
  });
  try {
    await groupSelect.selectOption("NOT_INTER_SCHOOL");
    const error = page.getByRole("alert").filter({ hasText: "Lỗi hiện hành" });
    await expect(error).toBeVisible();
    await expect(list).toHaveAttribute("aria-busy", "false");
    await error.getByRole("button", { name: "Thử lại" }).click();
    await expect(list.getByRole("cell", { name: "Đội A lỗi thời" })).toBeVisible();
    await expect(list.getByText("1 đội · Trang 1/1")).toBeVisible();
    await expect(error).toHaveCount(0);
    expect(requests).toBe(2);
  } finally {
    await page.unroute(teamsRoute);
  }
}

test("SC-24/25 quản trị và giám sát đội, không lộ bản nháp cho sinh viên", async ({
  page,
  baseURL,
}, info) => {
  test.skip(
    info.project.name !== "chromium-desktop",
    "Kiểm tra nhiều kích thước màn hình trong một ca desktop",
  );
  const url = process.env.DATABASE_URL;
  if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");
  const db = createPrismaClient(url);
  try {
    const factories = createTestFactories(db);
    const organizer = await factories.user({ systemRole: "STAFF" });
    const student = await factories.user({ systemRole: "STUDENT" });
    const unit = await factories.organizerUnit({ contactUserId: organizer.id, status: "APPROVED" });
    await db.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: organizer.id, role: "LEAD" },
    });
    const competition = await factories.competition({
      organizerUnitId: unit.id,
      createdById: organizer.id,
      slug: `organizer-workspace-${randomUUID()}`,
      title: "Cuộc thi bản nháp T-076",
      status: "DRAFT",
      dropPrompt: "Tìm đồng đội cho ý tưởng của bạn.",
    });
    const round = await db.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng hồ sơ",
        status: "UPCOMING",
        opensAt: new Date(Date.now() + 60 * 60 * 1000),
        submissionDeadline: new Date(Date.now() + 10 * DAY_MS),
      },
    });

    const session = await createSession(db, {
      userId: organizer.id,
      systemRole: organizer.systemRole,
      now: new Date(),
      userAgent: "Playwright T-076",
    });
    if (!session) throw new Error("Không tạo được phiên BTC cho E2E");
    await page.context().addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);

    const detailResponse = await page.goto(`/organizer/competitions/${competition.id}`);
    expect(detailResponse?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { level: 1, name: "Cuộc thi bản nháp T-076" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Vòng 1: Vòng hồ sơ" })).toBeVisible();
    await expectNoWcagViolations(page, info);
    await expectNoHorizontalOverflow(page);

    await page.screenshot({ path: info.outputPath("t-076-sc24-admin-1280.png"), fullPage: true });

    await test.step("Sửa email liên hệ: sai định dạng báo lỗi, đúng thì lưu (T-440)", async () => {
      const email = page.getByLabel("Email liên hệ");
      await expect(page.getByText("Email này hiện công khai trên trang cuộc thi")).toBeVisible();
      await email.fill("btc@udn");
      await page.getByRole("button", { name: "Lưu thông tin" }).click();
      await expect(page.getByRole("alert").first()).toBeVisible();
      await email.fill("btc@udn.vn");
      await page.getByRole("button", { name: "Lưu thông tin" }).click();
      await expect(page.getByText("Đã lưu thông tin cuộc thi.")).toBeVisible();
      await page.reload();
      await expect(email).toHaveValue("btc@udn.vn");
    });

    await test.step("Nút chuyển vòng nêu lý do; dời lịch phiên sau phát hành cần lý do", async () => {
      await expect(page.getByText("Cuộc thi chưa phát hành.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Mở nhận bài" })).toBeDisabled();
      const dateInDays = (days: number) =>
        new Date(Date.now() + days * DAY_MS).toLocaleDateString("en-CA", {
          timeZone: "Asia/Ho_Chi_Minh",
        });
      const saved = page.getByText("Đã lưu lịch Phiên ghép đội.");
      await page.getByRole("button", { name: "Đổi lịch" }).click();
      await page.getByLabel("Ngày phiên 1").fill(dateInDays(20));
      await page.getByRole("button", { name: "Lưu lịch" }).click();
      await expect(
        page.getByText("Phiên ghép đội phải diễn ra trước hạn nộp bài của vòng 1."),
      ).toBeVisible();
      await page.getByLabel("Ngày phiên 1").fill(dateInDays(3));
      await page.getByRole("button", { name: "Lưu lịch" }).click();
      await expect(saved).toBeVisible();

      await db.competition.update({
        where: { id: competition.id },
        data: { status: "PUBLISHED" },
      });
      await page.reload();
      await expect(page.getByText(/Mở được từ/)).toBeVisible();
      await page.getByRole("button", { name: "Đổi lịch" }).click();
      await page.getByLabel("Ngày phiên 1").fill(dateInDays(4));
      await page.getByLabel("Lý do đổi lịch").fill("Trùng lịch thi học kỳ");
      await expectNoWcagViolations(page, info);
      await expectNoHorizontalOverflow(page);
      await page.screenshot({ path: info.outputPath("drop-schedule-1280.png"), fullPage: true });
      await page.getByRole("button", { name: "Lưu lịch" }).click();
      await expect(saved).toBeVisible();
      expect(
        await db.dropSession.count({ where: { competitionId: competition.id, isTrial: false } }),
      ).toBe(2);
      await db.competition.update({ where: { id: competition.id }, data: { status: "DRAFT" } });
      await page.reload();
    });

    await test.step("Tải và xóa ảnh bìa không ghi đè thông tin BTC đang soạn", async () => {
      const path = `**/api/v1/organizer/competitions/${competition.id}/banner`;
      await page.route(path, (route) =>
        route.request().method() === "PUT"
          ? route.fulfill({ json: { uploaded: true, bannerUrl: "/banners/bkshark-2026.jpg" } })
          : route.fulfill({ status: 204 }),
      );
      const imagePath = `**/api/v1/competitions/${competition.slug}/banner?*`;
      await page.route(imagePath, (route) =>
        route.fulfill({ path: "public/banners/bkshark-2026.jpg" }),
      );
      const field = page.getByLabel("Yêu cầu & Điều kiện cuộc thi");
      await field.fill("Nội dung chưa lưu");
      await page.getByLabel("Chọn ảnh bìa").setInputFiles("public/banners/bkshark-2026.jpg");
      await page.getByRole("button", { name: "Tải ảnh bìa" }).click();
      const remove = page.getByRole("button", { name: "Xóa ảnh bìa" });
      await expect(remove).toBeVisible();
      await expect(field).toHaveValue("Nội dung chưa lưu");
      await remove.click();
      const dialog = page.getByRole("dialog", { name: "Xóa ảnh bìa?" });
      await expectNoWcagViolations(page, info);
      await dialog.getByRole("button", { name: "Hủy" }).click();
      await expect(remove).toBeVisible();
      await remove.click();
      await dialog.getByRole("button", { name: "Xóa ảnh bìa" }).click();
      await expect(remove).toHaveCount(0);
      await expect(field).toHaveValue("Nội dung chưa lưu");
      await page.unroute(path);
      await page.unroute(imagePath);
    });

    await page.goto(`/organizer/competitions/${competition.id}/teams`);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole("tab", { name: "Giám sát đội" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Cuộc thi bản nháp T-076" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Danh sách đội" })).toBeVisible();
    await expect(page.getByText("Không có đội phù hợp với nhóm và bộ lọc hiện tại.")).toBeVisible();
    await expectNoWcagViolations(page, info);
    await expectNoHorizontalOverflow(page);

    await page.screenshot({
      path: info.outputPath("t-076-sc25-team-monitor-1280.png"),
      fullPage: true,
    });

    await test.step("SC-25 bỏ qua kết quả, lỗi và loading của request cũ", async () => {
      await expectLatestMonitorRequestWins(page, competition.id, round.id);
    });

    const studentSession = await createSession(db, {
      userId: student.id,
      systemRole: student.systemRole,
      now: new Date(),
      userAgent: "Playwright T-076 student privacy",
    });
    if (!studentSession) throw new Error("Không tạo được phiên sinh viên cho E2E");
    await page.context().clearCookies();
    await page
      .context()
      .addCookies([{ name: SESSION_COOKIE, value: studentSession.token, url: baseURL }]);
    const hiddenResponse = await page.goto(`/organizer/competitions/${competition.id}`);
    expect(hiddenResponse?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Cuộc thi bản nháp T-076" })).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});
