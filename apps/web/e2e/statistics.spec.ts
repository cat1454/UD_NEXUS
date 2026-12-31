// T-129 (SC-40) trên máy chủ và CSDL thật: chỉ số, ma trận liên trường, xuất Excel và quyền.
import { randomInt, randomUUID } from "node:crypto";
import { createRequire } from "node:module";

import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import type ExcelJSModule from "exceljs";

import { SESSION_COOKIE, createSession } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

// Bộ nạp của Playwright không nhập được exceljs bằng `import`.
const ExcelJS = createRequire(import.meta.url)("exceljs") as typeof ExcelJSModule;

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL thử nghiệm riêng");

const DAY_MS = 24 * 60 * 60 * 1000;

async function seedTeams() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Thiếu DATABASE_URL cho E2E");
  const db = createPrismaClient(url);
  try {
    const tag = randomUUID().slice(0, 6);
    const factory = createTestFactories(db, { namespace: `s${tag}` });
    // Mỗi lần chạy dùng một ngày riêng trong quá khứ nên không lẫn số liệu của test khác.
    const createdAt = new Date(Date.UTC(1950, 0, 1, 5) + randomInt(25_000) * DAY_MS);
    const [first, second, third] = [
      await factory.university({ code: `A${tag}`.toUpperCase(), name: `Trường A ${tag}` }),
      await factory.university({ code: `B${tag}`.toUpperCase(), name: `Trường B ${tag}` }),
      await factory.university({ code: `C${tag}`.toUpperCase(), name: `Trường C ${tag}` }),
    ];
    const competition = await factory.competition({ status: "PUBLISHED" });
    for (const [index, schools] of [[first, second], [first, second, third], [third]].entries()) {
      const team = await db.team.create({
        data: {
          competitionId: competition.id,
          name: `Đội ${index + 1} ${tag}`,
          source: "DIRECT",
          status: "ELIGIBLE",
          createdAt,
        },
      });
      for (const [position, school] of schools.entries()) {
        const user = await factory.user({});
        await db.teamMember.create({
          data: {
            teamId: team.id,
            competitionId: competition.id,
            userId: user.id,
            universityId: school.id,
            role: position === 0 ? "LEADER" : "MEMBER",
          },
        });
      }
    }
    const organizer = await factory.user({});
    await db.organizerMember.create({
      data: { organizerUnitId: competition.organizerUnitId, userId: organizer.id, role: "LEAD" },
    });
    await db.competitionOrganizer.create({
      data: { competitionId: competition.id, userId: organizer.id, role: "LEAD" },
    });
    const session = async (user: { id: string; systemRole: string }) =>
      (
        await createSession(db, {
          userId: user.id,
          systemRole: user.systemRole,
          now: new Date(),
          userAgent: "Playwright",
        })
      ).token;
    return {
      competitionId: competition.id,
      unitId: competition.organizerUnitId,
      date: createdAt.toISOString().slice(0, 10),
      codes: [first.code, second.code, third.code],
      admin: await session(await factory.user({ systemRole: "ADMIN" })),
      organizer: await session(organizer),
    };
  } finally {
    await db.$disconnect();
  }
}

async function signIn(page: Page, baseURL: string | undefined, token: string) {
  await page.context().addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL! }]);
}

/** Cuộn về đầu trang để thanh trên không che ô lọc khi axe đo vùng chạm. */
async function expectAccessible(page: Page, info: TestInfo) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoWcagViolations(page, info);
}

/** So với cỡ màn hình đặt trước: trên điện thoại `innerWidth` tự giãn theo nội dung tràn. */
async function expectNoHorizontalOverflow(page: Page) {
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
}

test("T-129 Quản trị viên xem ma trận liên trường và tệp Excel khớp màn hình", async ({
  page,
  baseURL,
}, info) => {
  const seed = await seedTeams();
  await signIn(page, baseURL, seed.admin);
  // Bắt đầu từ một khoảng ngày trống để không vẽ ma trận của mọi dữ liệu thử nghiệm.
  await page.goto("/admin/stats?from=1900-01-01&to=1900-01-01");
  await expect(page.getByText("Chưa có đội trong khoảng ngày này")).toBeVisible();
  await expect(page.getByRole("img", { name: /Biểu đồ/ })).toBeVisible();
  await page.getByLabel("Từ ngày").fill(seed.date);
  await page.getByLabel("Đến hết ngày").fill(seed.date);
  await page.getByRole("button", { name: "Xem số liệu" }).click();
  await expect(page).toHaveURL(new RegExp(`from=${seed.date}`));

  const matrix = page.getByRole("region", { name: "Ma trận đội liên trường" });
  await expect(matrix.getByRole("row")).toHaveCount(4);
  const [first, second, third] = seed.codes;
  const row = matrix.getByRole("row").filter({ has: page.getByRole("rowheader", { name: first }) });
  await expect(row.getByRole("cell")).toHaveText([/cùng trường/, "2", "1"]);
  await expect(matrix.getByRole("columnheader", { name: second })).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Từ ngày")).toHaveValue(seed.date);
  await expect(matrix.getByRole("row")).toHaveCount(4);
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page, info);
  await info.attach("sc-40", {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });

  const href = await page
    .getByRole("link", { name: "Xuất Excel liên trường" })
    .getAttribute("href");
  const file = await page.request.get(href!);
  await expect(file).toBeOK();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(new Uint8Array(await file.body()).buffer);
  const sheet = workbook.getWorksheet("Ma trận liên trường")!;
  expect((sheet.getRow(5).values as unknown[]).slice(2)).toEqual([first, second, third]);
  expect((sheet.getRow(6).values as unknown[]).slice(2)).toEqual(["—", 2, 1]);
});

test("T-129 BTC xem chỉ số cuộc thi của mình, không vào được thống kê toàn hệ thống", async ({
  page,
  baseURL,
}, info) => {
  const seed = await seedTeams();
  await signIn(page, baseURL, seed.organizer);
  await page.goto(`/organizer/competitions/${seed.competitionId}`);
  await page.getByRole("link", { name: "Chỉ số" }).click();
  await expect(page.getByRole("heading", { name: "Chỉ số cuộc thi", level: 1 })).toBeVisible();
  await expect(page.getByText("Hồ sơ hợp lệ ngay lần nộp đầu")).toBeVisible();
  await expect(page.getByText("Tỷ lệ đội liên trường theo trường").first()).toBeAttached();
  await expectAccessible(page, info);

  const response = await page.goto("/admin/stats");
  expect(response?.status()).toBe(404);
  const api = await page.request.get("/api/v1/admin/stats/inter-school-matrix/export.xlsx");
  expect(api.status()).toBe(403);
});

/** Các dòng số của bảng, bỏ cột tỷ lệ vì tệp Excel giữ số gốc. */
async function tableRows(page: Page) {
  const rows = page.getByRole("region", { name: "Số liệu cuộc thi" }).locator("tbody tr");
  return rows.evaluateAll((nodes) =>
    nodes.map((node) =>
      [...node.querySelectorAll("td")].slice(0, 6).map((cell) => cell.textContent),
    ),
  );
}

test("T-428 BTC xem số liệu đơn vị mình, tệp Excel khớp bảng cùng bộ lọc", async ({
  page,
  baseURL,
  isMobile,
}, info) => {
  const seed = await seedTeams();
  await signIn(page, baseURL, seed.organizer);
  await page.goto("/organizer");
  await page
    .getByRole("navigation", { name: "Điều hướng chính" })
    .getByRole("link", { name: "Thống kê", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Thống kê đơn vị", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Theo trường" }).click();
  await page.getByLabel("Chỉ số trên biểu đồ").selectOption({ label: "Sinh viên" });
  await expect(page).toHaveURL(/groupBy=UNIVERSITY.*metric=students/);
  await page.reload();
  await expect(page.getByLabel("Chỉ số trên biểu đồ")).toHaveValue("students");
  await expect(page.getByRole("img", { name: /Biểu đồ sinh viên/ })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectAccessible(page, info);
  await info.attach("thong-ke-don-vi", {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });

  const href = await page.getByRole("link", { name: "Xuất Excel cuộc thi" }).getAttribute("href");
  expect(href).toContain("groupBy=UNIVERSITY");
  const file = await page.request.get(href!);
  await expect(file).toBeOK();
  if (isMobile) return; // Màn hẹp hiện thẻ thay cho bảng, số liệu giống nhau.
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(new Uint8Array(await file.body()).buffer);
  const sheet = workbook.worksheets[0]!;
  const rows = await tableRows(page);
  expect(rows).toHaveLength(4);
  expect(rows.at(-1)).toEqual(["Tổng (không trùng)", "1", "3", "6", "0", "0"]);
  rows.forEach((row, index) => {
    const cells = [1, 2, 3, 4, 5, 8].map((column) => sheet.getRow(8 + index).getCell(column).text);
    expect(cells).toEqual(row);
  });
});

test("T-428 Quản trị viên lọc theo đơn vị ở SC-40, giữ khoảng ngày của ma trận", async ({
  page,
  baseURL,
}, info) => {
  const seed = await seedTeams();
  await signIn(page, baseURL, seed.admin);
  await page.goto(`/admin/stats?from=${seed.date}&to=${seed.date}&groupBy=UNIT`);
  await page.getByLabel("Đơn vị tổ chức").selectOption(seed.unitId);
  await expect(page).toHaveURL(new RegExp(`from=${seed.date}.*organizerUnitId=${seed.unitId}`));
  await expect(page.getByRole("img", { name: /Biểu đồ đội/ })).toContainText("3");
  await expect(page.getByRole("region", { name: "Ma trận đội liên trường" })).toBeVisible();
  await expectAccessible(page, info);
  await info.attach("sc-40-cuoc-thi", {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });
});
