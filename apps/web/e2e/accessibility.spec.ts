// Kiểm tra tiếp cận tự động bằng axe (T-043, T-128). axe chỉ phát hiện một phần tiêu chí WCAG 2.2 AA;
// kết hợp kiểm tra bàn phím/focus và rà soát thủ công ở các luồng chính.
import { randomUUID } from "node:crypto";

import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { analyzeWcag, expectNoWcagViolations, expectNoWcagViolationsFullPage } from "./axe";
import { mockJoin } from "./m3-student";

async function expectMainLandmarkAndNoOverflow(page: Page) {
  await expect(page.locator("main")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

async function auditRoute(
  page: Page,
  testInfo: TestInfo,
  path: string,
  options: {
    heading: string | RegExp;
    expectedPath?: string | RegExp;
    readyText?: string | RegExp;
  },
) {
  await page.goto(path);
  const expectedPath = options.expectedPath ?? path;
  await expect
    .poll(() => new URL(page.url()).pathname)
    .toEqual(typeof expectedPath === "string" ? expectedPath : expect.stringMatching(expectedPath));
  await expect(page.getByRole("heading", { level: 1, name: options.heading })).toBeVisible();
  if (options.readyText) {
    await expect(page.getByText(options.readyText).locator("visible=true").first()).toBeVisible();
  }
  await expectMainLandmarkAndNoOverflow(page);
  await expectNoWcagViolationsFullPage(page, testInfo);
}

async function safeCleanup(tasks: Array<() => Promise<unknown>>) {
  for (const task of tasks) {
    try {
      await task();
    } catch {
      // Tiếp tục dọn các bản ghi còn lại và luôn ngắt kết nối DB.
    }
  }
}

test.describe("tiếp cận (axe, WCAG 2.0/2.1/2.2 A và AA)", () => {
  test("trang chủ không có vi phạm", async ({ page }, testInfo) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "UD_NEXUS" })).toBeVisible();

    await expectNoWcagViolations(page, testInfo);
  });

  // Ca đối chứng: HTML mẫu cố ý sai (không nằm trong ứng dụng) để chứng minh bước axe bắt được lỗi,
  // tránh trường hợp cấu hình sai khiến kiểm tra trên luôn xanh.
  test("đối chứng: axe phát hiện lỗi trên HTML mẫu cố ý sai", async ({ page }) => {
    await page.setContent(`
      <!doctype html>
      <html>
        <head><title>Đối chứng axe</title></head>
        <body>
          <main>
            <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40">
            <input type="text">
            <p style="color:#bbbbbb;background:#ffffff">Chữ tương phản thấp</p>
          </main>
        </body>
      </html>
    `);

    const results = await analyzeWcag(page);
    const ids = results.violations.map((violation) => violation.id);

    expect(ids).toEqual(
      expect.arrayContaining(["html-has-lang", "image-alt", "label", "color-contrast"]),
    );
  });

  test("điều hướng bàn phím đầu trang: Tab tới liên kết bỏ qua nội dung", async ({
    page,
  }, testInfo) => {
    test.skip(infoIsMobile(testInfo), "Kiểm tra điều hướng bàn phím trên desktop");
    await page.goto("/");
    await page.keyboard.press("Tab");
    const skipLink = page.getByRole("link", { name: "Bỏ qua điều hướng" });
    await expect(skipLink).toBeFocused();
    await expect(skipLink).toBeVisible();
    await expect(skipLink).toHaveAttribute("href", "#noi-dung");

    await page.keyboard.press("Enter");
    const main = page.getByRole("main");
    await expect(main).toHaveAttribute("id", "noi-dung");
    await expect(main).toBeFocused();
  });
});

function infoIsMobile(testInfo: TestInfo): boolean {
  return testInfo.project.name !== "chromium-desktop";
}

test.describe("T-128 WCAG 2.2 AA — các luồng công khai", () => {
  test("đăng nhập, chính sách bảo mật, gia nhập đội (khách)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "chromium-tablet-touch", "T-128 kiểm desktop và mobile");

    await auditRoute(page, testInfo, "/login", { heading: /Đăng nhập/i });
    await auditRoute(page, testInfo, "/privacy", { heading: "Chính sách dữ liệu cá nhân" });
    await auditRoute(page, testInfo, "/teams/join", { heading: "Đăng nhập để vào đội thi" });
  });

  test("danh sách cuộc thi (khách)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "chromium-tablet-touch", "T-128 kiểm desktop và mobile");
    await auditRoute(page, testInfo, "/competitions", { heading: /Cuộc thi/i });
  });
});

test.describe("T-128 WCAG 2.2 AA — luồng Sinh viên (M3: Drop, Kết nối, Đội, Bài nộp, Hồ sơ)", () => {
  test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL thử nghiệm riêng");

  test("Drop, phòng thảo luận, kết nối Bảng tin và kênh lưu 7 ngày", async ({
    page,
    baseURL,
  }, testInfo) => {
    test.skip(testInfo.project.name === "chromium-tablet-touch", "T-128 kiểm desktop và mobile");
    const url = process.env.DATABASE_URL;
    if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");

    const db = createPrismaClient(url);
    let userId: string | null = null;
    let universityId: string | null = null;
    try {
      const factory = createTestFactories(db);
      const university = await factory.university();
      universityId = university.id;
      const user = await factory.user({
        systemRole: "STUDENT",
        verificationStatus: "DOMAIN_VERIFIED",
        universityId: university.id,
      });
      userId = user.id;
      const session = await createSession(db, {
        userId: user.id,
        systemRole: "STUDENT",
        now: new Date(),
        userAgent: "Playwright-T128",
      });
      await page
        .context()
        .addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);

      // 1. /drop trả về mảng trần theo API và trạng thái COLLECTING được hiển thị
      const mockSessionId = randomUUID();
      const mockCompId = randomUUID();
      const promptText = "Hãy nêu một bài toán thực tiễn bạn muốn giải quyết.";
      await page.route("**/api/v1/drop-sessions**", (r) =>
        r.fulfill({
          json: [
            {
              sessionId: mockSessionId,
              competitionId: mockCompId,
              competitionTitle: "Cuộc thi Sáng tạo UDN 2026",
              startsAt: new Date(Date.now() + 3_600_000).toISOString(),
              status: "COLLECTING",
              isTrial: false,
              prompt: promptText,
              myRegistration: null,
            },
          ],
        }),
      );
      await auditRoute(page, testInfo, "/drop", {
        heading: "Phiên ghép đội",
        readyText: promptText,
      });

      // 2. /drop/rooms/[roomId] trạng thái DISCUSSING
      const roomId = randomUUID();
      const msg = (i: number) => ({
        messageId: randomUUID(),
        kind: "USER",
        alias: "Gió",
        text: `Ý tưởng thảo luận số ${i}`,
        createdAt: new Date(Date.now() + i * 1000).toISOString(),
      });
      const roomPayload = {
        roomId,
        status: "DISCUSSING",
        kind: "ONE_ON_ONE",
        me: { side: "A", alias: "Mây", isDecider: true },
        participants: [],
        messages: [msg(1), msg(2)],
        pinnedMessageIds: [],
        serverTime: new Date().toISOString(),
        phaseEndsAt: new Date(Date.now() + 180_000).toISOString(),
      };
      await page.routeWebSocket("**/socket.io/**", (ws) => {
        mockJoin(ws, "drop");
      });
      await page.route(`**/api/v1/drop-rooms/${roomId}`, (r) => r.fulfill({ json: roomPayload }));
      await auditRoute(page, testInfo, `/drop/rooms/${roomId}`, {
        heading: /Phòng thảo luận/i,
        readyText: "Ý tưởng thảo luận số 1",
      });

      // 3. /drop/rooms/[roomId] trạng thái CHOOSING
      const choosingRoomId = randomUUID();
      await page.route(`**/api/v1/drop-rooms/${choosingRoomId}`, (r) =>
        r.fulfill({
          json: {
            ...roomPayload,
            roomId: choosingRoomId,
            status: "CHOOSING",
            phaseEndsAt: new Date(Date.now() + 90_000).toISOString(),
          },
        }),
      );
      await auditRoute(page, testInfo, `/drop/rooms/${choosingRoomId}`, {
        heading: "Lựa chọn cuối phiên",
      });

      // 4. /drop/rooms/[roomId] trạng thái CLOSED với thẻ tổng kết
      const closedRoomId = randomUUID();
      const takeawayCardId = randomUUID();
      await page.route(`**/api/v1/drop-rooms/${closedRoomId}`, (r) =>
        r.fulfill({
          json: {
            status: "CLOSED",
            serverTime: new Date().toISOString(),
            phaseEndsAt: new Date().toISOString(),
            me: { side: "A" },
          },
        }),
      );
      await page.route(`**/api/v1/drop-rooms/${closedRoomId}/outcome`, (r) =>
        r.fulfill({ json: { outcome: "ENDED", takeawayCardId } }),
      );
      await page.route("**/api/v1/me/takeaway-cards**", (r) =>
        r.fulfill({
          json: {
            data: [
              {
                takeawayCardId,
                prompt: "Bài toán giao thông thông minh",
                ownStatement: "Cảm biến lưu lượng theo thời gian thực",
                pinnedPoints: ["Dữ liệu mở từ thành phố"],
              },
            ],
            meta: { totalPages: 1 },
          },
        }),
      );
      await auditRoute(page, testInfo, `/drop/rooms/${closedRoomId}`, {
        heading: /.+/,
        readyText: "Bài toán giao thông thông minh",
      });

      // 5. /connections
      const connId = randomUUID();
      await page.route("**/api/v1/connections?**", (r) =>
        r.fulfill({
          json: {
            data: [{ connectionId: connId, status: "OPEN", peerAlias: "Gió" }],
            meta: { page: 1, totalPages: 1, total: 1, size: 20 },
          },
        }),
      );
      await auditRoute(page, testInfo, "/connections", {
        heading: "Kết nối",
        readyText: "Gió",
      });

      // 6. /connections/[id]
      await page.routeWebSocket("**/socket.io/**", (ws) => {
        mockJoin(ws, "connections");
      });
      await page.route(`**/api/v1/connections/${connId}`, (r) =>
        r.fulfill({
          json: {
            connectionId: connId,
            peerAlias: "Gió",
            status: "OPEN",
            serverTime: new Date().toISOString(),
            expiresAt: new Date(Date.now() + 300_000).toISOString(),
            revealed: false,
            peerIdentity: null,
          },
        }),
      );
      await page.route(`**/api/v1/connections/${connId}/messages**`, (r) =>
        r.fulfill({
          json: {
            data: [
              {
                messageId: randomUUID(),
                alias: "Gió",
                text: "Chào bạn, mình cùng trao đổi ý tưởng nhé!",
                createdAt: new Date().toISOString(),
                isMine: false,
              },
            ],
            nextCursor: null,
          },
        }),
      );
      await auditRoute(page, testInfo, `/connections/${connId}`, {
        heading: /Gió/i,
        readyText: "Chào bạn, mình cùng trao đổi ý tưởng nhé!",
      });

      // 7. /saved-connections và /saved-connections/[id]
      const savedId = randomUUID();
      await page.route("**/api/v1/saved-connections**", (route) => {
        const reqUrl = new URL(route.request().url());
        if (reqUrl.pathname.endsWith("/messages")) {
          return route.fulfill({
            json: {
              data: [
                {
                  messageId: randomUUID(),
                  alias: "Gió",
                  text: "Tin nhắn trong kênh 7 ngày",
                  createdAt: new Date().toISOString(),
                  isMine: false,
                },
              ],
              nextCursor: null,
            },
          });
        }
        return route.fulfill({
          json: [
            {
              savedConnectionId: savedId,
              peerAlias: "Gió",
              status: "OPEN",
              expiresAt: new Date(Date.now() + 360_000).toISOString(),
            },
          ],
        });
      });
      await auditRoute(page, testInfo, "/saved-connections", {
        heading: "Kết nối 7 ngày",
        readyText: "Gió",
      });
      await auditRoute(page, testInfo, `/saved-connections/${savedId}`, {
        heading: /Gió/i,
        readyText: "Tin nhắn trong kênh 7 ngày",
      });

      // 8. /me, /notifications, /teams, /teams/new
      await auditRoute(page, testInfo, "/me", { heading: /.+/ });
      await auditRoute(page, testInfo, "/notifications", { heading: "Thông báo" });
      await auditRoute(page, testInfo, "/teams", { heading: "Đội của tôi" });
      await auditRoute(page, testInfo, "/teams/new", { heading: "Tạo đội thi mới" });
    } finally {
      try {
        await safeCleanup([
          ...(userId ? [() => db.authSession.deleteMany({ where: { userId: userId! } })] : []),
          ...(userId ? [() => db.user.deleteMany({ where: { id: userId! } })] : []),
          ...(universityId
            ? [() => db.university.deleteMany({ where: { id: universityId! } })]
            : []),
        ]);
      } finally {
        await db.$disconnect();
      }
    }
  });
});

test.describe("T-128 WCAG 2.2 AA — luồng BTC, Giám khảo và Admin", () => {
  test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL thử nghiệm riêng");

  test("BTC: cổng quản lý và tạo cuộc thi mới", async ({ page, baseURL }, testInfo) => {
    test.skip(testInfo.project.name === "chromium-tablet-touch", "T-128 kiểm desktop và mobile");
    const url = process.env.DATABASE_URL;
    if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");

    const db = createPrismaClient(url);
    let userId: string | null = null;
    let unitId: string | null = null;
    try {
      const factory = createTestFactories(db);
      const user = await factory.user({ systemRole: "STAFF" });
      userId = user.id;
      const unit = await factory.organizerUnit({ contactUserId: user.id });
      unitId = unit.id;
      await db.organizerMember.create({
        data: { organizerUnitId: unit.id, userId: user.id, role: "LEAD" },
      });
      const session = await createSession(db, {
        userId: user.id,
        systemRole: "STAFF",
        now: new Date(),
        userAgent: "Playwright-T128-BTC",
      });
      await page
        .context()
        .addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);

      await auditRoute(page, testInfo, "/organizer", { heading: "Ban tổ chức" });
      await auditRoute(page, testInfo, "/organizer/competitions/new", {
        heading: "Tạo cuộc thi mới",
      });
    } finally {
      try {
        await safeCleanup([
          ...(userId ? [() => db.organizerMember.deleteMany({ where: { userId: userId! } })] : []),
          ...(userId ? [() => db.authSession.deleteMany({ where: { userId: userId! } })] : []),
          ...(unitId ? [() => db.organizerUnit.deleteMany({ where: { id: unitId! } })] : []),
          ...(userId ? [() => db.user.deleteMany({ where: { id: userId! } })] : []),
        ]);
      } finally {
        await db.$disconnect();
      }
    }
  });

  test("Giám khảo: danh sách phân công và khai báo xung đột lợi ích", async ({
    page,
    baseURL,
  }, testInfo) => {
    test.skip(testInfo.project.name === "chromium-tablet-touch", "T-128 kiểm desktop và mobile");
    const url = process.env.DATABASE_URL;
    if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");

    const db = createPrismaClient(url);
    let organizerId: string | null = null;
    let judgeId: string | null = null;
    let unitId: string | null = null;
    let competitionId: string | null = null;
    let invitationId: string | null = null;
    try {
      const now = new Date();
      const factory = createTestFactories(db);
      const organizer = await factory.user({ systemRole: "STAFF" });
      organizerId = organizer.id;
      const judge = await factory.user({ systemRole: "STAFF" });
      judgeId = judge.id;
      const unit = await factory.organizerUnit({ contactUserId: organizer.id });
      unitId = unit.id;
      await db.organizerMember.create({
        data: { organizerUnitId: unit.id, userId: organizer.id, role: "LEAD" },
      });
      const competition = await factory.competition({
        organizerUnitId: unit.id,
        createdById: organizer.id,
        slug: `t128-judge-${randomUUID()}`,
        title: "Cuộc thi Kiểm thử Tiếp cận WCAG 2.2",
        status: "JUDGING",
      });
      competitionId = competition.id;
      const invitation = await db.invitation.create({
        data: {
          kind: "JUDGE",
          competitionId: competition.id,
          email: judge.email,
          tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
          createdAt: now,
          status: "ACCEPTED",
          invitedById: organizer.id,
          acceptedById: judge.id,
          acceptedAt: now,
          coiDeclaredAt: now,
          expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        },
      });
      invitationId = invitation.id;

      const session = await createSession(db, {
        userId: judge.id,
        systemRole: "STAFF",
        now,
        userAgent: "Playwright-T128-Judge",
      });
      await page
        .context()
        .addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);

      await auditRoute(page, testInfo, "/judge/assignments", {
        heading: "Bài dự thi được phân công",
        readyText: /Chưa có bài được phân công|Danh sách bài dự thi được phân công/,
      });
      await auditRoute(page, testInfo, "/judge/conflicts", {
        heading: "Khai báo xung đột lợi ích",
        readyText: "Cuộc thi Kiểm thử Tiếp cận WCAG 2.2",
      });
    } finally {
      try {
        await safeCleanup([
          ...(invitationId
            ? [() => db.invitation.deleteMany({ where: { id: invitationId! } })]
            : []),
          ...(competitionId
            ? [() => db.competition.deleteMany({ where: { id: competitionId! } })]
            : []),
          ...(organizerId
            ? [() => db.organizerMember.deleteMany({ where: { userId: organizerId! } })]
            : []),
          ...(judgeId ? [() => db.authSession.deleteMany({ where: { userId: judgeId! } })] : []),
          ...(unitId ? [() => db.organizerUnit.deleteMany({ where: { id: unitId! } })] : []),
          ...(judgeId ? [() => db.user.deleteMany({ where: { id: judgeId! } })] : []),
          ...(organizerId ? [() => db.user.deleteMany({ where: { id: organizerId! } })] : []),
        ]);
      } finally {
        await db.$disconnect();
      }
    }
  });

  test("Admin: tổng quan, đơn vị tổ chức, tên miền email và nhật ký kiểm toán", async ({
    page,
    baseURL,
  }, testInfo) => {
    test.skip(testInfo.project.name === "chromium-tablet-touch", "T-128 kiểm desktop và mobile");
    const url = process.env.DATABASE_URL;
    if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");

    const db = createPrismaClient(url);
    let userId: string | null = null;
    try {
      const factory = createTestFactories(db);
      const user = await factory.user({ systemRole: "ADMIN" });
      userId = user.id;
      const session = await createSession(db, {
        userId: user.id,
        systemRole: "ADMIN",
        now: new Date(),
        userAgent: "Playwright-T128-Admin",
      });
      await page
        .context()
        .addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);

      await auditRoute(page, testInfo, "/admin", {
        heading: "Quản trị",
      });
      await auditRoute(page, testInfo, "/admin/units", {
        heading: "Thẩm định",
      });
      await auditRoute(page, testInfo, "/admin/email-domains", {
        heading: "Tên miền email",
        readyText: /dut\.udn\.vn|Chưa có tên miền|Đang kích hoạt|Đã tắt/,
      });
      await auditRoute(page, testInfo, "/admin/moderation", {
        heading: "Kiểm duyệt",
        readyText: /Không còn báo cáo cần xử lý|Nội dung bị báo cáo/,
      });
      await auditRoute(page, testInfo, "/admin/audit-logs", {
        heading: "Nhật ký hệ thống",
        readyText: /Chưa có nhật ký phù hợp|Nhật ký hệ thống Đại học Đà Nẵng/,
      });
    } finally {
      try {
        await safeCleanup([
          ...(userId ? [() => db.authSession.deleteMany({ where: { userId: userId! } })] : []),
          ...(userId ? [() => db.user.deleteMany({ where: { id: userId! } })] : []),
        ]);
      } finally {
        await db.$disconnect();
      }
    }
  });
});
