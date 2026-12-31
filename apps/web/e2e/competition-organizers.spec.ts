import { createHash, randomBytes } from "node:crypto";

import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

// T-439 (B10, N14): Ban tổ chức của từng cuộc thi, chạy với API và PostgreSQL thật.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng");

// Khung đủ cao để thanh điều hướng cố định không che nút khi axe đo vùng chạm.
const VIEWPORTS = [
  { width: 375, height: 2200 },
  { width: 1280, height: 1600 },
] as const;

async function signedInPage(
  browser: Browser,
  db: PrismaClient,
  baseURL: string,
  user: { id: string; systemRole: string },
): Promise<Page> {
  const now = new Date();
  await db.consentRecord.create({
    data: {
      userId: user.id,
      purpose: "CORE_PROCESSING",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    },
  });
  const session = await createSession(db, {
    userId: user.id,
    systemRole: user.systemRole,
    now,
    userAgent: "Playwright T-439",
  });
  const context = await browser.newContext({ baseURL });
  await context.addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);
  return context.newPage();
}

async function expectAccessible(page: Page, info: TestInfo) {
  const original = page.viewportSize()!;
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await expectNoWcagViolations(page, info);
  }
  await page.setViewportSize(original);
}

test("Chủ trì mời Cộng tác viên; người nhận chỉ vào được cuộc thi được giao", async ({
  browser,
  baseURL,
}, info) => {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  const pages: Page[] = [];
  try {
    const f = createTestFactories(db);
    const [lead, invitee] = [await f.user(), await f.user()];
    const unit = await f.organizerUnit({ contactUserId: lead.id, status: "APPROVED" });
    const shared = { organizerUnitId: unit.id, createdById: lead.id, status: "DRAFT" };
    const competition = await f.competition({ ...shared, title: "Hackathon được giao" });
    const other = await f.competition({ ...shared, title: "Cuộc thi khác của đơn vị" });
    await db.competitionOrganizer.createMany({
      data: [competition, other].map(({ id }) => ({
        competitionId: id,
        userId: lead.id,
        role: "LEAD",
      })),
    });

    // Chủ trì: thấy lời nhắc, mở trang Ban tổ chức và mời qua email.
    const owner = await signedInPage(browser, db, baseURL!, lead);
    pages.push(owner);
    await owner.goto(`/organizer/competitions/${competition.id}`);
    await expect(owner.getByText("Cuộc thi chỉ có một Chủ trì.")).toBeVisible();
    // Phát hành bản nháp thiếu cấu hình: hộp xác nhận đóng và lỗi nằm trong tầm nhìn (T-490).
    await owner.getByRole("button", { name: "Phát hành", exact: true }).click();
    await owner.getByRole("dialog").getByRole("button", { name: "Phát hành cuộc thi" }).click();
    await expect(owner.getByRole("dialog")).toHaveCount(0);
    await expect(owner.getByText(/^Còn thiếu:/)).toBeInViewport();
    await owner.getByRole("link", { name: "Ban tổ chức", exact: true }).last().click();
    await expect(
      owner.getByRole("heading", { level: 1, name: "Ban tổ chức cuộc thi" }),
    ).toBeVisible();
    await owner.getByLabel("Email").fill(invitee.email);
    await owner.getByRole("button", { name: "Gửi lời mời" }).click();
    await expect(owner.getByText(`Đã gửi lời mời tới ${invitee.email}`)).toBeVisible();
    await expect(owner.getByRole("heading", { name: "Lời mời đang chờ (1)" })).toBeVisible();
    await expectAccessible(owner, info);
    await info.attach("moi.png", {
      body: await owner.screenshot({ fullPage: true }),
      contentType: "image/png",
    });

    // Worker mới tạo mã thật lúc gửi thư, nên ca này đặt một mã đã biết cho lời mời vừa tạo.
    const token = randomBytes(32).toString("base64url");
    await db.invitation.updateMany({
      where: { competitionId: competition.id, kind: "COMPETITION_STAFF", status: "PENDING" },
      data: { tokenHash: createHash("sha256").update(token).digest("hex") },
    });

    // Người được mời không thuộc đơn vị: nhận lời, chỉ thấy đúng một cuộc thi.
    const member = await signedInPage(browser, db, baseURL!, invitee);
    pages.push(member);
    await member.goto(`/invitations/${token}`);
    await member.getByRole("button", { name: /Chấp nhận|Nhận lời/ }).click();
    await member.getByRole("link", { name: "Vào không gian Ban tổ chức" }).click();
    await expect(member.getByRole("link", { name: "Quản trị Hackathon được giao" })).toBeVisible();
    await expect(member.getByText("Cuộc thi khác của đơn vị")).toHaveCount(0);
    await member.getByRole("link", { name: "Quản trị Hackathon được giao" }).click();
    await expect(
      member.getByRole("heading", { level: 1, name: "Hackathon được giao" }),
    ).toBeVisible();
    await expect(member.getByRole("button", { name: "Lưu thông tin" })).toBeVisible();
    await expect(member.getByRole("button", { name: "Phát hành", exact: true })).toHaveCount(0);
    await expect(member.getByRole("button", { name: "Xóa bản nháp" })).toHaveCount(0);
    await expect(member.getByText("Cuộc thi chỉ có một Chủ trì.")).toHaveCount(0);
    await member.goto(`/organizer/competitions/${competition.id}/organizers`);
    await expect(member.getByText("mời được người vào Ban tổ chức của cuộc thi")).toBeVisible();
    await expect(member.getByRole("button", { name: /^Thu hồi/ })).toHaveCount(0);
    await expectAccessible(member, info);

    // Cuộc thi khác cùng đơn vị: trang báo không tìm thấy, API trả 404.
    await member.goto(`/organizer/competitions/${other.id}/organizers`);
    await expect(
      member.getByRole("heading", { level: 1, name: "Ban tổ chức cuộc thi" }),
    ).toHaveCount(0);
    for (const path of ["", "/organizers"]) {
      const response = await member.request.get(
        `/api/v1/organizer/competitions/${other.id}${path}`,
      );
      expect(response.status()).toBe(404);
    }

    // Đổi vai trò và thu hồi đều phải xác nhận.
    await owner.reload();
    const dialog = owner.getByRole("dialog");
    await owner
      .getByRole("combobox", { name: `Vai trò của ${invitee.fullName}` })
      .filter({ visible: true })
      .selectOption("LEAD");
    await expectNoWcagViolations(owner, info);
    await dialog.getByRole("button", { name: "Đổi thành Chủ trì" }).click();
    await expect(owner.getByText(`${invitee.fullName} giờ là Chủ trì.`)).toBeVisible();
    await expect(owner.getByText("Cuộc thi chỉ có một Chủ trì.")).toHaveCount(0);
    await member.goto(`/organizer/competitions/${competition.id}`);
    await expect(member.getByRole("button", { name: "Phát hành", exact: true })).toBeVisible();

    await owner
      .getByRole("button", { name: `Thu hồi quyền của ${invitee.fullName}` })
      .filter({ visible: true })
      .click();
    await expect(dialog).toContainText("mất quyền với cuộc thi ngay lập tức");
    await dialog.getByRole("button", { name: "Thu hồi quyền" }).click();
    await expect(owner.getByText(`Đã thu hồi quyền của ${invitee.fullName}.`)).toBeVisible();
    const revoked = await member.request.get(`/api/v1/organizer/competitions/${competition.id}`);
    expect(revoked.status()).toBe(404);
  } finally {
    await Promise.all(pages.map((page) => page.context().close()));
    await db.$disconnect();
  }
});
