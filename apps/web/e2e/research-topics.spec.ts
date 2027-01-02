// Đề tài gợi ý SC-52, SC-53 (ADR-58): giảng viên đăng, sinh viên ứng tuyển, giảng viên nhận.
// Quy tắc quyền, giới hạn và nhận đồng thời kiểm ở lib/research/topics.integration.test.ts.
import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { RESEARCH_ADVISOR_MAX_PROJECTS } from "@ud-nexus/core/research";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolationsFullPage } from "./axe";

const main = (page: Page) => page.getByRole("main");

async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "trang không cuộn ngang").toBeLessThanOrEqual(0);
}

test("đăng đề tài, ứng tuyển, nhận sinh viên rồi mở bản nháp", async ({
  page: lecturerPage,
  browser,
  baseURL,
}, info) => {
  test.skip(
    process.env.E2E_TEST_DB !== "1",
    "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng",
  );
  const db = createPrismaClient(process.env.DATABASE_URL!);
  const { viewport, isMobile, hasTouch, userAgent } = info.project.use;
  const studentContext = await browser.newContext({ viewport, isMobile, hasTouch, userAgent });
  try {
    const namespace = `t${randomUUID().slice(0, 8)}`;
    const f = createTestFactories(db, { namespace });
    const university = await f.university();
    const lecturer = await f.user({ systemRole: "STAFF", fullName: "Trần Văn Minh" });
    const student = await f.user({
      fullName: "Phạm Minh Anh",
      universityId: university.id,
      verificationStatus: "DOMAIN_VERIFIED",
    });
    const cookieFor = async (user: { id: string; systemRole: string }) => {
      const { token } = await createSession(db, {
        userId: user.id,
        systemRole: user.systemRole,
        userAgent: "Playwright ADR-58",
        now: new Date(),
      });
      return [{ name: SESSION_COOKIE, value: token, url: baseURL! }];
    };
    await lecturerPage.context().addCookies(await cookieFor(lecturer));
    await studentContext.addCookies(await cookieFor(student));
    const studentPage = await studentContext.newPage();
    const title = `Cảm biến ngập ${namespace}`;

    await lecturerPage.goto("/lecturer/topics");
    await expect(main(lecturerPage).getByText("Bạn chưa đăng đề tài nào")).toBeVisible();
    await main(lecturerPage).getByRole("button", { name: "Đăng đề tài" }).click();
    const post = lecturerPage.getByRole("dialog");
    await expect(post.getByRole("button", { name: "Đăng", exact: true })).toBeDisabled();
    await post.getByLabel("Tên đề tài").fill(title);
    await post.getByLabel("Mô tả").fill("Đo mực nước bằng cảm biến giá rẻ.\nCần biết lập trình C.");
    await expectNoWcagViolationsFullPage(lecturerPage, info);
    await post.getByRole("button", { name: "Đăng", exact: true }).click();
    await expect(main(lecturerPage).getByRole("heading", { name: title })).toBeVisible();

    await studentPage.goto(`/research/topics?q=${namespace}`);
    await expect(main(studentPage).getByText("Trần Văn Minh")).toBeVisible();
    await expectNoOverflow(studentPage);
    await expectNoWcagViolationsFullPage(studentPage, info);
    await main(studentPage)
      .getByRole("button", { name: `Ứng tuyển ${title}` })
      .click();
    const apply = studentPage.getByRole("dialog");
    await apply.getByLabel("Lời nhắn cho giảng viên").fill("Em đã làm đồ án vi điều khiển.");
    await expectNoWcagViolationsFullPage(studentPage, info);
    await apply.getByRole("button", { name: "Gửi đơn" }).click();
    await expect(main(studentPage).getByText("Chờ giảng viên trả lời")).toBeVisible();

    await lecturerPage.reload();
    await expect(main(lecturerPage).getByText("Em đã làm đồ án vi điều khiển.")).toBeVisible();
    await expectNoOverflow(lecturerPage);
    await expectNoWcagViolationsFullPage(lecturerPage, info);
    await main(lecturerPage).getByRole("button", { name: "Nhận Phạm Minh Anh" }).click();
    await lecturerPage.getByRole("dialog").getByRole("button", { name: "Nhận sinh viên" }).click();
    await expect(main(lecturerPage).getByText(/^Đã nhận Phạm Minh Anh/)).toBeVisible();
    await expect(main(lecturerPage).getByText("Đã đóng", { exact: true })).toBeVisible();

    await studentPage.goto("/research/topics?scope=applied");
    await expect(main(studentPage).getByText("Đã được nhận")).toBeVisible();
    await main(studentPage).getByRole("link", { name: "Viết thuyết minh" }).click();
    await expect(studentPage).toHaveURL(/\/research\/[0-9a-f-]{36}$/);
    await expect(studentPage.getByRole("heading", { level: 1, name: title })).toBeVisible();

    await lecturerPage.goto("/research/topics");
    await expect(lecturerPage).toHaveURL(/\/lecturer\/topics$/);
    await studentPage.goto("/lecturer/topics");
    await expect(studentPage.getByRole("heading", { level: 1, name: "Đề tài gợi ý" })).toHaveCount(
      0,
    );
  } finally {
    await studentContext.close();
    await db.$disconnect();
  }
});

test("nút xác nhận hướng dẫn tự mở khi giảng viên có suất trở lại", async ({ page, baseURL }) => {
  test.skip(
    process.env.E2E_TEST_DB !== "1",
    "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng",
  );
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    const f = createTestFactories(db, { namespace: `t${randomUUID().slice(0, 8)}` });
    const lecturer = await f.user({ systemRole: "STAFF", fullName: "Trần Văn Minh" });
    const lead = await f.user({ fullName: "Phạm Minh Anh" });
    const unit = await f.organizerUnit();
    const addProject = (status: string) =>
      db.researchProject.create({
        data: {
          leadId: lead.id,
          advisorId: lecturer.id,
          unitId: unit.id,
          title: "Cảnh báo ngập quanh ký túc xá",
          summary: "Đo mực nước và cảnh báo sớm.",
          question: "Ngập ở đâu?",
          objective: "Cảnh báo trước 15 phút.",
          method: "Đặt cảm biến tại ba điểm.",
          status,
        },
      });
    for (let index = 0; index < RESEARCH_ADVISOR_MAX_PROJECTS; index += 1)
      await addProject("ACTIVE");
    const waiting = await addProject("AWAITING_ADVISOR");
    const { token } = await createSession(db, {
      userId: lecturer.id,
      systemRole: "STAFF",
      userAgent: "Playwright T-563",
      now: new Date(),
    });
    await page.context().addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL! }]);

    await page.goto(`/research/${waiting.id}`);
    const confirm = main(page).getByRole("button", { name: "Xác nhận hướng dẫn" });
    await expect(main(page).getByText(/^Bạn đã hướng dẫn đủ/)).toBeVisible();
    await expect(confirm).toBeDisabled();

    await db.researchProject.updateMany({
      where: { advisorId: lecturer.id, status: "ACTIVE" },
      data: { status: "CLOSED" },
    });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(confirm).toBeEnabled();
  } finally {
    await db.$disconnect();
  }
});
