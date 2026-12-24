import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { test as roomTest } from "./m3-student";

import { expectNoWcagViolations } from "./axe";
import { setPlaceholderSessionCookie } from "./session-cookie";

const SESSION = "**/api/v1/auth/session";
const SANCTIONS = "**/api/v1/me/sanctions";
const BLOCKS = "**/api/v1/alias-blocks?*";
const CSRF = "moderation-e2e-csrf";
const sanction = {
  sanctionId: "sanction-1",
  level: "WARNING",
  reason: "Vi phạm quy định cộng đồng",
  startsAt: "2025-01-01T00:00:00.000Z",
  endsAt: null,
  appealStatus: null,
};

function session(role: "STUDENT" | "STAFF" = "STUDENT", suspended = false) {
  return {
    csrfToken: CSRF,
    roles: { system: role, organizerUnits: [] },
    accountStatus: suspended ? "SUSPENDED" : "ACTIVE",
    sessionScope: suspended ? "SUSPENDED_APPEAL_ONLY" : "FULL",
  };
}

async function mockSession(page: Page, body: ReturnType<typeof session> | null) {
  await page.route(SESSION, (route) =>
    body
      ? route.fulfill({ status: 200, json: body })
      : route.fulfill({ status: 401, json: { error: { code: "UNAUTHENTICATED" } } }),
  );
}

async function mockSanctions(page: Page, items = [sanction]) {
  await page.route(SANCTIONS, (route) => route.fulfill({ status: 200, json: items }));
}

function aliasBlock(blockId: string, alias = blockId) {
  return {
    blockId,
    contextType: "FEED_POST",
    contextId: `context-${blockId}`,
    alias,
    createdAt: "2025-01-01T00:00:00.000Z",
  };
}

function pageOf(data: ReturnType<typeof aliasBlock>[], page: number, total: number) {
  return { data, meta: { page, size: 10, total, totalPages: Math.ceil(total / 10) } };
}

async function mockBlocks(page: Page, items = [aliasBlock("block-1", "Bí danh bị chặn")]) {
  await page.route(BLOCKS, (route) =>
    route.fulfill({ status: 200, json: pageOf(items, 1, items.length) }),
  );
}

async function expectFits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

async function scanMain(page: Page, info: TestInfo) {
  await expectNoWcagViolations(page, info);
}

/** Báo cáo tin đầu kèm ghi chú, rồi mở tin sau: hộp thoại phải trống và gửi đúng ID tin sau. */
async function expectFreshReportDialog(
  page: Page,
  [first, second]: readonly [string, string],
  secondId: string,
) {
  const submitted: Record<string, unknown>[] = [];
  await page.route("**/api/v1/reports", async (route) => {
    submitted.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({ status: 201, json: { id: "report", status: "OPEN" } });
  });
  const main = page.getByRole("main");
  const dialog = page.getByRole("dialog", { name: "Báo cáo tin nhắn vi phạm" });
  const openReport = async (text: string) => {
    await main
      .getByRole("article")
      .filter({ hasText: text })
      .getByRole("button", { name: /^Thao tác với tin nhắn của Gió/ })
      .click();
    await page.getByRole("button", { name: "Báo cáo tin này", exact: true }).click();
  };

  await openReport(first);
  await dialog.getByRole("textbox").fill("Ghi chú của tin A");
  await dialog.getByRole("combobox").selectOption("SPAM");
  await dialog.getByRole("button", { name: "Gửi báo cáo" }).click();
  await expect(dialog).toHaveCount(0);

  await openReport(second);
  await expect(dialog.getByRole("textbox")).toHaveValue("");
  await expect(dialog.getByRole("combobox")).toHaveValue("HARASSMENT");
  await expect(dialog.getByRole("status")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Gửi báo cáo" }).click();
  await expect.poll(() => submitted.length).toBe(2);
  expect(submitted[1]).toEqual({
    targetType: submitted[0]?.targetType,
    targetId: secondId,
    reason: "HARASSMENT",
  });
}

test.describe.serial("T-108 moderation and appeals", () => {
  roomTest.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng để SSR xác thực phòng");
  roomTest(
    "phòng thảo luận thật gửi đúng báo cáo tin nhắn và chặn bí danh",
    async ({ page, studentId }) => {
      const roomId = studentId;
      const messageId = "peer-message-42";
      const room = {
        roomId,
        status: "DISCUSSING",
        kind: "ONE_ON_ONE",
        me: { side: "A", alias: "Mây", isDecider: true },
        participants: [{ alias: "Gió", online: true }],
        messages: [
          {
            messageId,
            kind: "USER",
            alias: "Gió",
            text: "Tin nhắn cần kiểm duyệt",
            createdAt: new Date().toISOString(),
          },
        ],
        pinnedMessageIds: [],
        serverTime: new Date().toISOString(),
        phaseEndsAt: new Date(Date.now() + 180000).toISOString(),
      };
      await mockSession(page, session());
      await page.route(`**/api/v1/drop-rooms/${roomId}`, (route) =>
        route.fulfill({ status: 200, json: room }),
      );
      let reportPayload: Record<string, unknown> | undefined;
      await page.route("**/api/v1/reports", async (route) => {
        reportPayload = route.request().postDataJSON() as Record<string, unknown>;
        await route.fulfill({ status: 201, json: { id: "report-1", status: "OPEN" } });
      });
      let blockPayload: Record<string, unknown> | undefined;
      await page.route("**/api/v1/alias-blocks", async (route) => {
        blockPayload = route.request().postDataJSON() as Record<string, unknown>;
        await route.fulfill({ status: 201, json: { blockId: "block-1" } });
      });

      for (const viewport of [
        { width: 1280, height: 800 },
        { width: 768, height: 1024 },
        { width: 375, height: 812 },
      ]) {
        await page.setViewportSize(viewport);
        await page.goto(`/drop/rooms/${roomId}`);
        const main = page.getByRole("main");
        const message = main.getByRole("article").filter({ hasText: "Tin nhắn cần kiểm duyệt" });
        await message.getByRole("button", { name: /^Thao tác với tin nhắn của Gió/ }).click();
        await page.getByRole("button", { name: "Báo cáo tin này", exact: true }).click();
        const dialog = page.getByRole("dialog", { name: "Báo cáo tin nhắn vi phạm" });
        await dialog.getByRole("combobox").selectOption("HARASSMENT");
        await dialog.getByRole("button", { name: "Gửi báo cáo" }).click();
        await expect(
          main
            .getByRole("status")
            .filter({ hasText: "Đã gửi báo cáo vi phạm cho bộ phận kiểm duyệt." }),
        ).toBeVisible();
        expect(reportPayload).toMatchObject({
          targetType: "DROP_MESSAGE",
          targetId: messageId,
          reason: "HARASSMENT",
        });

        if (viewport.width >= 1024) {
          await message.getByRole("button", { name: /^Thao tác với tin nhắn của Gió/ }).click();
        } else {
          await main.getByRole("tab", { name: "Trong phòng" }).click();
          await main.getByRole("button", { name: "Thao tác với Gió" }).click();
        }
        await page.getByRole("button", { name: "Chặn Gió", exact: true }).click();
        const confirm = page.getByRole("dialog", { name: "Chặn bí danh Gió?" });
        await confirm.getByRole("button", { name: "Chặn bí danh này" }).click();
        await expect(main.getByRole("status").filter({ hasText: "Đã chặn Gió." })).toBeVisible();
        expect(blockPayload).toMatchObject({
          contextType: "DROP_ROOM",
          contextId: roomId,
          alias: "Gió",
        });
      }
    },
  );

  roomTest(
    "báo cáo tin thứ hai trong phòng không giữ dữ liệu của lần báo cáo trước",
    async ({ page, studentId }) => {
      const roomId = studentId;
      const message = (messageId: string, text: string) => ({
        messageId,
        kind: "USER",
        alias: "Gió",
        text,
        createdAt: new Date().toISOString(),
      });
      await mockSession(page, session());
      await page.route(`**/api/v1/drop-rooms/${roomId}`, (route) =>
        route.fulfill({
          status: 200,
          json: {
            roomId,
            status: "DISCUSSING",
            kind: "ONE_ON_ONE",
            me: { side: "A", alias: "Mây", isDecider: true },
            participants: [{ alias: "Gió", online: true }],
            messages: [message("message-a", "Tin nhắn A"), message("message-b", "Tin nhắn B")],
            pinnedMessageIds: [],
            serverTime: new Date().toISOString(),
            phaseEndsAt: new Date(Date.now() + 180000).toISOString(),
          },
        }),
      );
      await page.goto(`/drop/rooms/${roomId}`);
      await expectFreshReportDialog(page, ["Tin nhắn A", "Tin nhắn B"], "message-b");
    },
  );

  roomTest(
    "báo cáo tin thứ hai trong kênh đã lưu không giữ dữ liệu của lần báo cáo trước",
    async ({ page, studentId }) => {
      const message = (messageId: string, text: string) => ({
        messageId,
        alias: "Gió",
        text,
        createdAt: new Date().toISOString(),
        isMine: false,
      });
      await mockSession(page, session());
      await page.route("**/api/v1/saved-connections**", (route) =>
        route.fulfill({
          status: 200,
          json: new URL(route.request().url()).pathname.endsWith("/messages")
            ? {
                data: [message("message-b", "Tin nhắn B"), message("message-a", "Tin nhắn A")],
                nextCursor: null,
              }
            : [
                {
                  savedConnectionId: studentId,
                  peerAlias: "Gió",
                  status: "OPEN",
                  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
                },
              ],
        }),
      );
      await page.goto(`/saved-connections/${studentId}`);
      await expectFreshReportDialog(page, ["Tin nhắn A", "Tin nhắn B"], "message-b");
    },
  );

  test("khách vào trang khiếu nại được chuyển tới đăng nhập", async ({ page }) => {
    await mockSession(page, null);
    await page.goto("/me/appeals");
    await expect(page).toHaveURL(/\/login\?returnTo=%2Fme%2Fappeals$/);
  });

  test("STUDENT xem chế tài, gửi khiếu nại và quản lý danh sách bí danh trên desktop/mobile", async ({
    page,
  }, info) => {
    await mockSession(page, session());
    let appealStatus: "PENDING" | null = null;
    await page.route(SANCTIONS, (route) =>
      route.fulfill({ status: 200, json: [{ ...sanction, appealStatus }] }),
    );
    await mockBlocks(page);
    await page.route("**/api/v1/sanctions/sanction-1/appeals", async (route) => {
      const body = route.request().postDataJSON() as { explanation?: string };
      expect(body.explanation).toBe("Đề nghị xem xét lại quyết định.");
      appealStatus = "PENDING";
      await route.fulfill({ status: 201, json: { appealId: "appeal-1", status: "PENDING" } });
    });
    await page.goto("/me/appeals");
    const main = page.getByRole("main");
    await expect(main).toContainText("01/01/2025 07:00 (GMT+7)");
    await expect(main.getByText("Bí danh bị chặn")).toBeVisible();
    await main.getByRole("button", { name: "Gửi khiếu nại" }).click();
    const appealDialog = page.getByRole("dialog", { name: "Gửi khiếu nại" });
    await appealDialog
      .getByRole("textbox", { name: "Nội dung khiếu nại" })
      .fill("Đề nghị xem xét lại quyết định.");
    await appealDialog.getByRole("button", { name: "Gửi khiếu nại" }).click();
    await expect(main).toContainText("Trạng thái khiếu nại: Đang chờ xem xét");
    await expect(main.getByRole("button", { name: "Gửi khiếu nại" })).toHaveCount(0);

    await page.setViewportSize({ width: 1280, height: 800 });
    await expectFits(page);
    await scanMain(page, info);
    await page.setViewportSize({ width: 375, height: 812 });
    await expectFits(page);
    await scanMain(page, info);
  });

  test("STUDENT cập nhật khiếu nại đã gửi từ lỗi 409", async ({ page }) => {
    await mockSession(page, session());
    await mockBlocks(page, []);
    await page.route("**/api/v1/sanctions/sanction-1/appeals", (route) =>
      route.fulfill({
        status: 409,
        json: { error: { code: "APPEAL_ALREADY_SUBMITTED" } },
      }),
    );
    let reads = 0;
    await page.route(SANCTIONS, (route) => {
      reads += 1;
      return route.fulfill({
        status: 200,
        json: reads > 1 ? [{ ...sanction, appealStatus: "PENDING" }] : [sanction],
      });
    });
    await page.goto("/me/appeals");
    const main = page.getByRole("main");
    await main.getByRole("button", { name: "Gửi khiếu nại" }).click();
    const dialog = page.getByRole("dialog", { name: "Gửi khiếu nại" });
    await dialog.getByRole("textbox", { name: "Nội dung khiếu nại" }).fill("Đã gửi trước đó.");
    await dialog.getByRole("button", { name: "Gửi khiếu nại" }).click();
    await expect(main).toContainText("Trạng thái khiếu nại: Đang chờ xem xét");
    await expect(main.getByRole("button", { name: "Gửi khiếu nại" })).toHaveCount(0);
  });

  test("lỗi gửi khiếu nại nằm trong hộp thoại, giữ nội dung và không sang chế tài khác", async ({
    page,
  }) => {
    await mockSession(page, session());
    await mockBlocks(page, []);
    await mockSanctions(page, [
      sanction,
      { ...sanction, sanctionId: "sanction-2", reason: "Chế tài thứ hai" },
    ]);
    await page.route("**/api/v1/sanctions/sanction-1/appeals", (route) =>
      route.fulfill({
        status: 500,
        json: {
          error: {
            code: "INTERNAL_ERROR",
            message: "Hệ thống đang bận.",
            hint: "Thử lại sau ít phút.",
            correlationId: "appeal-correlation-1",
          },
        },
      }),
    );
    await page.goto("/me/appeals");
    const main = page.getByRole("main");
    const dialog = page.getByRole("dialog", { name: "Gửi khiếu nại" });
    const textbox = dialog.getByRole("textbox", { name: "Nội dung khiếu nại" });

    await main.getByRole("button", { name: "Gửi khiếu nại" }).first().click();
    await textbox.fill("Nội dung cần giữ lại.");
    await dialog.getByRole("button", { name: "Gửi khiếu nại" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Hệ thống đang bận.");
    await expect(dialog.getByRole("alert")).toContainText("Thử lại sau ít phút.");
    await expect(dialog.getByRole("alert")).toContainText("appeal-correlation-1");
    await expect(textbox).toHaveValue("Nội dung cần giữ lại.");

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(main.getByRole("alert")).toHaveCount(0);

    await main.getByRole("button", { name: "Gửi khiếu nại" }).nth(1).click();
    await expect(textbox).toHaveValue("");
    await expect(dialog.getByRole("alert")).toHaveCount(0);
  });

  test("STUDENT xử lý hai lần bỏ chặn đồng thời, GET trang cũ không hồi sinh mục", async ({
    page,
  }) => {
    await mockSession(page, session());
    await mockSanctions(page, []);
    let releaseStalePage: (() => void) | undefined;
    let stalePageRequested = false;
    let pageOneReads = 0;
    const initialItems = Array.from({ length: 10 }, (_, index) => aliasBlock(`item-${index + 1}`));
    await page.route(BLOCKS, async (route) => {
      const url = new URL(route.request().url());
      const requestedPage = Number(url.searchParams.get("page"));
      if (requestedPage === 2 && !stalePageRequested) {
        stalePageRequested = true;
        await new Promise<void>((resolve) => (releaseStalePage = resolve));
        await route
          .fulfill({
            status: 200,
            json: pageOf([aliasBlock("item-11")], 2, 11),
          })
          .catch(() => undefined);
        return;
      }
      if (requestedPage === 1) {
        pageOneReads += 1;
        // Trang 2 cũ chứa item-11; dữ liệu mới đã thay mục đó bằng item-12.
        const activeItems = [...initialItems, aliasBlock("item-12")]
          .filter((item) => !removedIds.has(item.blockId))
          .slice(0, 10);
        await route.fulfill({ status: 200, json: pageOf(activeItems, 1, 11 - removedIds.size) });
        return;
      }
      await route.fulfill({ status: 200, json: pageOf([], 2, 9) });
    });
    const removedIds = new Set<string>();
    const deleteResolvers = new Map<string, () => void>();
    await page.route("**/api/v1/alias-blocks/item-*", async (route) => {
      const id = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
      await new Promise<void>((resolve) => deleteResolvers.set(id, resolve));
      removedIds.add(id);
      await route.fulfill({ status: 204 });
    });
    await page.goto("/me/appeals");
    const main = page.getByRole("main");
    await expect(main.getByText("item-1 · 01/01/2025 07:00 (GMT+7)")).toBeVisible();
    await main.getByRole("button", { name: "Trang sau" }).click();
    await expect.poll(() => stalePageRequested).toBe(true);
    const removals = main.getByRole("button", { name: "Bỏ chặn" });
    await removals.nth(0).click();
    await removals.nth(1).click();
    await expect.poll(() => deleteResolvers.size).toBe(2);
    deleteResolvers.get("item-2")?.();
    await expect.poll(() => removedIds.size).toBe(1);
    deleteResolvers.get("item-1")?.();
    await expect.poll(() => removedIds.size).toBe(2);
    await expect.poll(() => pageOneReads).toBeGreaterThan(1);
    await expect(main.getByRole("button", { name: "Trang trước" })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Trang sau" })).toHaveCount(0);
    await expect(main.getByText("item-3 · 01/01/2025 07:00 (GMT+7)")).toBeVisible();
    await expect(main.getByText("item-12 · 01/01/2025 07:00 (GMT+7)")).toBeVisible();
    releaseStalePage?.();
    await expect(main.getByText("item-11 · 01/01/2025 07:00 (GMT+7)")).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Trang trước" })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Trang sau" })).toHaveCount(0);
    await expect(main.getByText("item-1 · 01/01/2025 07:00 (GMT+7)")).toHaveCount(0);
    await expect(main.getByText("item-2 · 01/01/2025 07:00 (GMT+7)")).toHaveCount(0);
  });

  test("STUDENT lấp đủ trang 1 sau khi 11 mục giảm còn 10 và ẩn phân trang", async ({ page }) => {
    await mockSession(page, session());
    await mockSanctions(page, []);
    let total = 11;
    let itemRemoved = false;
    let listReads = 0;
    await page.route(BLOCKS, (route) => {
      listReads += 1;
      const url = new URL(route.request().url());
      const requestedPage = Number(url.searchParams.get("page"));
      const firstIndex = itemRemoved ? 2 : 1;
      const items = Array.from({ length: total }, (_, index) =>
        aliasBlock(`item-${firstIndex + index}`),
      ).slice((requestedPage - 1) * 10, requestedPage * 10);
      return route.fulfill({
        status: 200,
        json: pageOf(items, requestedPage, total),
      });
    });
    await page.route("**/api/v1/alias-blocks/item-1", async (route) => {
      total = 10;
      itemRemoved = true;
      await route.fulfill({ status: 204 });
    });
    await page.goto("/me/appeals");
    const main = page.getByRole("main");
    await expect(main.getByText("item-10 · 01/01/2025 07:00 (GMT+7)")).toBeVisible();
    await expect(main).toContainText("Trang 1 / 2");
    await main.getByRole("button", { name: "Bỏ chặn" }).first().click();
    await expect(main).toContainText("item-10 · 01/01/2025 07:00 (GMT+7)");
    await expect(main.getByText("item-11 · 01/01/2025 07:00 (GMT+7)")).toBeVisible();
    expect(listReads).toBeGreaterThan(1);
    await expect(main.getByText(/Trang 1 \/ 2/)).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Trang trước" })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Trang sau" })).toHaveCount(0);
  });

  test("STUDENT xóa mục cuối trang 2 rồi lùi về trang 1", async ({ page }) => {
    await mockSession(page, session());
    await mockSanctions(page, []);
    let removed = false;
    await page.route(BLOCKS, (route) => {
      const url = new URL(route.request().url());
      const p = Number(url.searchParams.get("page"));
      if (p === 2 && !removed)
        return route.fulfill({
          status: 200,
          json: pageOf([aliasBlock("last", "Mục cuối")], 2, 11),
        });
      return route.fulfill({
        status: 200,
        json: pageOf(
          p === 1 ? Array.from({ length: 10 }, (_, i) => aliasBlock(`one-${i}`)) : [],
          p,
          removed ? 10 : 11,
        ),
      });
    });
    await page.route("**/api/v1/alias-blocks/last", (route) => {
      removed = true;
      return route.fulfill({ status: 204 });
    });
    await page.goto("/me/appeals");
    const main = page.getByRole("main");
    await main.getByRole("button", { name: "Trang sau" }).click();
    await expect(main.getByText("Mục cuối · 01/01/2025 07:00 (GMT+7)")).toBeVisible();
    await main.getByRole("button", { name: "Bỏ chặn" }).click();
    await expect(main.getByText("one-0 · 01/01/2025 07:00 (GMT+7)")).toBeVisible();
    await expect(main.getByRole("button", { name: "Trang trước" })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Trang sau" })).toHaveCount(0);
    await expect(main.getByText("Mục cuối · 01/01/2025 07:00 (GMT+7)")).toHaveCount(0);
  });

  test("STAFF không tải và không thấy danh sách bí danh", async ({ page }) => {
    await mockSession(page, session("STAFF"));
    await mockSanctions(page, []);
    let blockRequests = 0;
    await page.route("**/api/v1/alias-blocks**", (route) => {
      blockRequests += 1;
      return route.fulfill({ status: 200, json: pageOf([], 1, 0) });
    });
    const sanctionsLoaded = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/v1/me/sanctions",
    );
    await page.goto("/me/appeals");
    await sanctionsLoaded;
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Bí danh đã chặn" })).toHaveCount(0);
    expect(blockRequests).toBe(0);
  });

  test("tài khoản bị đình chỉ xem và gửi khiếu nại, không tải danh sách bí danh", async ({
    page,
  }, info) => {
    await setPlaceholderSessionCookie(page);
    await mockSession(page, session("STUDENT", true));
    let appealStatus: "PENDING" | null = null;
    await page.route(SANCTIONS, (route) =>
      route.fulfill({ status: 200, json: [{ ...sanction, appealStatus }] }),
    );
    let blockRequests = 0;
    await page.route("**/api/v1/alias-blocks**", (route) => {
      blockRequests += 1;
      return route.fulfill({ status: 200, json: pageOf([], 1, 0) });
    });
    await page.route("**/api/v1/sanctions/sanction-1/appeals", async (route) => {
      appealStatus = "PENDING";
      await route.fulfill({ status: 201, json: { appealId: "appeal-1", status: "PENDING" } });
    });
    await page.goto("/login");
    await page.getByRole("main").getByRole("link", { name: "Xử lý vi phạm và khiếu nại" }).click();
    await expect(page).toHaveURL(/\/me\/appeals$/);
    const main = page.getByRole("main");
    await expect(main).toContainText("Tài khoản đang bị đình chỉ");
    await expect(main).toContainText("01/01/2025 07:00 (GMT+7)");
    expect(blockRequests).toBe(0);
    await main.getByRole("button", { name: "Gửi khiếu nại" }).click();
    const dialog = page.getByRole("dialog", { name: "Gửi khiếu nại" });
    await dialog.getByRole("textbox", { name: "Nội dung khiếu nại" }).fill("Xin xem xét.");
    await dialog.getByRole("button", { name: "Gửi khiếu nại" }).click();
    await expect(main).toContainText("Trạng thái khiếu nại: Đang chờ xem xét");
    expect(blockRequests).toBe(0);
    await scanMain(page, info);
  });

  test("bản xem trước kiểm duyệt: báo cáo, lỗi API, Esc trả focus và chặn bí danh", async ({
    page,
  }, info) => {
    await mockSession(page, session());
    const outcomes = [
      { status: 201, json: { id: "r1", status: "OPEN" } },
      { status: 201, json: { id: "r2", status: "AUTO_HIDDEN" } },
      { status: 409, json: { error: { code: "REPORT_DUPLICATE" } } },
      { status: 429, json: { error: { code: "RATE_LIMITED" } } },
      { status: 201, json: { id: "r5", status: "OPEN" } },
      { status: 201, json: { id: "r6", status: "OPEN" } },
    ];
    const submitted: string[] = [];
    await page.route("**/api/v1/reports", async (route) => {
      const body = route.request().postDataJSON() as { reason: string };
      submitted.push(body.reason);
      const response = outcomes.shift();
      if (!response) throw new Error("Unexpected report request");
      await route.fulfill(response);
    });
    let blockPayload: Record<string, unknown> | undefined;
    await page.route("**/api/v1/alias-blocks", async (route) => {
      blockPayload = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({ status: 201, json: { blockId: "block-new" } });
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/design-system/moderation");
    const main = page.getByRole("main");
    const opener = main.getByRole("button", { name: "Thao tác kiểm duyệt" }).first();
    await opener.click();
    await main.getByRole("menuitem", { name: "Báo cáo vi phạm" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Báo cáo vi phạm" });
    await expect(dialog.getByRole("combobox").locator("option")).toHaveCount(6);
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();

    const cases = [
      { reason: "SPAM", success: "Đã ghi nhận báo cáo." },
      { reason: "HARASSMENT", success: "Nội dung đã được tự động ẩn." },
      { reason: "PERSONAL_INFO", error: "Bạn đã báo cáo nội dung này." },
      { reason: "IDEA_THEFT", error: "Bạn đã gửi quá nhiều báo cáo." },
      { reason: "INAPPROPRIATE", success: "Đã ghi nhận báo cáo." },
      { reason: "OTHER", success: "Đã ghi nhận báo cáo." },
    ];
    for (const item of cases) {
      await opener.click();
      await main.getByRole("menuitem", { name: "Báo cáo vi phạm" }).first().click();
      const activeDialog = page.getByRole("dialog", { name: "Báo cáo vi phạm" });
      await activeDialog.getByRole("combobox").selectOption(item.reason);
      await activeDialog.getByRole("button", { name: "Gửi báo cáo" }).click();
      if (item.success !== undefined) await expect(activeDialog).toContainText(item.success);
      else if (item.error !== undefined)
        await expect(activeDialog.getByRole("alert")).toContainText(item.error);
      await activeDialog.getByRole("button", { name: "Đóng", exact: true }).click();
    }
    expect(submitted).toEqual([
      "SPAM",
      "HARASSMENT",
      "PERSONAL_INFO",
      "IDEA_THEFT",
      "INAPPROPRIATE",
      "OTHER",
    ]);
    await expectFits(page);
    await scanMain(page, info);

    await main.getByRole("button", { name: "Mở hộp thoại chặn" }).click();
    const confirm = page.getByRole("dialog", { name: "Chặn bí danh Bí danh mẫu" });
    await confirm.getByRole("button", { name: "Chặn bí danh" }).click();
    await expect(confirm).toHaveCount(0);
    expect(blockPayload).toBeDefined();
    expect(blockPayload).not.toHaveProperty("blocked_user_id");
    expect(JSON.stringify(blockPayload)).not.toContain("blocked_user_id");

    await page.setViewportSize({ width: 375, height: 812 });
    await expectFits(page);
    await scanMain(page, info);
  });

  test("menu tài khoản có liên kết khiếu nại nhất quán trên desktop và mobile", async ({
    page,
  }) => {
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/design-system/shell?path=%2Fcompetitions");
      await page.getByRole("button", { name: "Tài khoản" }).click();
      const menu = page
        .getByRole("button", { name: "Tài khoản" })
        .locator("..")
        .getByRole("link", { name: "Xử lý vi phạm và khiếu nại" });
      await expect(menu).toBeVisible();
      await expect(menu).toHaveAttribute("href", "/design-system/shell?path=%2Fme%2Fappeals");
      await expect(menu).toHaveAccessibleName("Xử lý vi phạm và khiếu nại");
    }
  });
});
