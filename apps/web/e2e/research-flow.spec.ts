// Luồng đề tài NCKH SC-42 đến SC-46 trên PostgreSQL thật (T-164): tạo → mời → gửi → GVHD trả về → gửi lại →
// GVHD xác nhận → đơn vị duyệt → nộp báo cáo → nghiệm thu. CI không có kho S3 nên riêng lượt tải tệp được
// ghi thẳng vào CSDL; API-142 thật kiểm ở lib/research/report.integration.test.ts.
import { randomUUID } from "node:crypto";

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

const RETURN_REASON = "Làm rõ sai số cảm biến ở mục phương pháp";
const COMMENT = "Số liệu đầy đủ, nên phát triển tiếp";

const main = (page: Page) => page.getByRole("main");
const button = (page: Page, name: string) => main(page).getByRole("button", { name, exact: true });
const dialogButton = (page: Page, name: string) =>
  page.getByRole("dialog").getByRole("button", { name });

async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "trang không cuộn ngang").toBeLessThanOrEqual(0);
}

/** Về đầu trang trước khi đo để thanh trên không che dở một nút, axe sẽ tính thành vùng bấm nhỏ. */
async function expectAccessible(page: Page, info: TestInfo) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoWcagViolations(page, info);
}

async function setup(db: PrismaClient, browser: Browser, baseURL: string) {
  const runId = randomUUID().slice(0, 8);
  const f = createTestFactories(db, { namespace: `r${runId}` });
  const university = await f.university();
  const student = { universityId: university.id, verificationStatus: "DOMAIN_VERIFIED" } as const;
  const staff = { systemRole: "STAFF" } as const;
  const users = {
    lead: await f.user({ ...student, fullName: `Phạm Minh Anh ${runId}` }),
    member: await f.user({
      ...student,
      fullName: `Trần Bình ${runId}`,
      isReadyForTeam: true,
    }),
    advisor: await f.user({ ...staff, fullName: `Trần Văn Minh ${runId}` }),
    officer: await f.user({ ...staff, fullName: `Lê Thu Hà ${runId}` }),
    outsider: await f.user(student),
  };
  const unit = await f.organizerUnit({ name: `Khoa Môi trường ${runId}`, status: "APPROVED" });
  await db.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: users.officer.id, role: "LEAD" },
  });
  const contexts: BrowserContext[] = [];
  const open = async (role: keyof typeof users) => {
    const user = users[role];
    const { token } = await createSession(db, {
      userId: user.id,
      systemRole: user.systemRole,
      userAgent: "Playwright T-164",
      now: new Date(),
    });
    const context = await browser.newContext({ baseURL });
    contexts.push(context);
    await context.addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL }]);
    return context.newPage();
  };
  const close = () => Promise.all(contexts.map((context) => context.close()));
  return { runId, users, unit, open, close };
}

test("T-164: chủ nhiệm, GVHD và đơn vị chủ trì đi hết vòng đời đề tài", async ({
  browser,
  baseURL,
}, info) => {
  test.skip(info.project.name !== "chromium-desktop", "Luồng nhiều vai trò chỉ chạy một lượt");
  test.setTimeout(120_000);
  const db = createPrismaClient(process.env.DATABASE_URL!);
  const { runId, users, unit, open, close } = await setup(db, browser, baseURL!);
  const title = `Quan trắc ngập úng đô thị ${runId}`;
  const attach = async (page: Page, name: string) => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await info.attach(name, {
      body: await page.screenshot({ fullPage: true }),
      contentType: "image/png",
    });
  };

  try {
    const lead = await open("lead");
    await lead.goto("/research");
    await expect(main(lead).getByText("Bạn chưa tham gia đề tài NCKH nào")).toBeVisible();
    await main(lead).getByRole("link", { name: "Tạo đề tài mới" }).first().click();
    await button(lead, "Tạo bản nháp").click();
    await expect(main(lead).getByText("Nhập tên đề tài.")).toBeVisible();
    await main(lead).getByRole("textbox", { name: "Tên đề tài" }).fill(title);
    await main(lead).getByRole("textbox", { name: "Tóm tắt" }).fill("Mạng cảm biến giá rẻ.");
    await expectAccessible(lead, info);
    await button(lead, "Tạo bản nháp").click();

    await expect(main(lead).getByRole("heading", { level: 1, name: title })).toBeVisible();
    const projectId = new URL(lead.url()).pathname.split("/").at(-1)!;
    await expect(button(lead, "Gửi cho GVHD")).toBeDisabled();
    await main(lead).getByRole("searchbox", { name: "Tìm sinh viên để mời" }).fill(runId);
    await button(lead, `Mời ${users.member.fullName}`).click();
    await expect(main(lead).getByText(`Đã mời ${users.member.fullName}.`)).toBeVisible();
    await expect(main(lead).getByText("Đang chờ trả lời")).toBeVisible();

    const member = await open("member");
    expect((await member.request.get(`/api/v1/research-projects/${projectId}`)).status()).toBe(404);
    await member.goto("/research");
    await button(member, `Nhận lời mời ${title}`).click();
    await expect(main(member).getByText("Bạn đã tham gia đề tài.")).toBeVisible();
    await main(member)
      .getByRole("link", { name: `Mở ${title}` })
      .click();
    await expect(main(member).getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(button(member, "Lưu bản nháp")).toHaveCount(0);

    for (const [label, value] of [
      ["Câu hỏi nghiên cứu", "Dự báo sớm được bao lâu?"],
      ["Mục tiêu", "Cảnh báo trước 45 phút"],
      ["Phương pháp", "So sánh với trạm chuẩn"],
    ] as const) {
      await main(lead).getByRole("textbox", { name: label }).fill(value);
    }
    await main(lead).getByRole("searchbox", { name: "Giảng viên hướng dẫn" }).fill(runId);
    await button(lead, `Chọn ${users.advisor.fullName}`).click();
    await main(lead).getByRole("searchbox", { name: "Đơn vị chủ trì" }).fill(runId);
    await button(lead, `Chọn ${unit.name}`).click();
    await expectAccessible(lead, info);
    await attach(lead, "soan-thuyet-minh.png");
    await button(lead, "Gửi cho GVHD").click();
    await dialogButton(lead, "Gửi thuyết minh").click();
    await expect(main(lead).getByText("Chờ GVHD xác nhận")).toBeVisible();

    const officer = await open("officer");
    expect((await officer.goto(`/research/${projectId}`))?.status()).toBe(404);

    const advisor = await open("advisor");
    await advisor.goto("/research/advisor");
    await main(advisor).getByRole("link", { name: title }).click();
    await expect(button(advisor, "Trả về bản nháp")).toBeDisabled();
    await main(advisor).getByRole("textbox", { name: "Lý do trả về" }).fill(RETURN_REASON);
    await expectAccessible(advisor, info);
    await button(advisor, "Trả về bản nháp").click();
    await expect(main(advisor).getByText("Đã trả đề tài về bản nháp kèm lý do.")).toBeVisible();

    await lead.reload();
    await expect(main(lead).getByRole("region", { name: "GVHD đã trả về bản nháp" })).toContainText(
      RETURN_REASON,
    );
    await main(lead)
      .getByRole("textbox", { name: "Phương pháp" })
      .fill("Hiệu chuẩn hồi quy, sai số dưới 5%");
    await button(lead, "Gửi cho GVHD").click();
    await dialogButton(lead, "Gửi thuyết minh").click();
    await expect(main(lead).getByText("Đang chờ xét duyệt")).toBeVisible();

    await advisor.reload();
    await expect(main(advisor).getByText("Hiệu chuẩn hồi quy, sai số dưới 5%")).toBeVisible();
    await button(advisor, "Xác nhận hướng dẫn").click();
    await expect(main(advisor).getByText("Chờ đơn vị duyệt")).toBeVisible();
    await expect(button(advisor, "Xác nhận hướng dẫn")).toHaveCount(0);

    await officer.goto("/research/unit");
    await expectAccessible(officer, info);
    await main(officer).getByRole("link", { name: title }).click();
    await button(officer, "Phê duyệt thực hiện").click();
    await expect(main(officer).getByText("Đang thực hiện", { exact: true })).toBeVisible();

    await lead.reload();
    await main(lead).getByRole("link", { name: "Nộp báo cáo tổng kết" }).click();
    await expect(button(lead, "Nộp báo cáo tổng kết")).toBeDisabled();
    await lead.route(`**/api/v1/research-projects/${projectId}/report`, async (route) => {
      expect(route.request().headers()["content-type"]).toContain("multipart/form-data");
      await db.researchProject.update({
        where: { id: projectId },
        data: { status: "AWAITING_ACCEPTANCE" },
      });
      await db.researchReport.create({
        data: {
          projectId,
          objectKey: `research/${projectId}/e2e.pdf`,
          submittedBy: users.lead.id,
          note: "Bản cuối",
        },
      });
      await route.fulfill({ status: 201, json: {} });
    });
    await main(lead)
      .getByLabel("Tệp báo cáo tổng kết")
      .setInputFiles({
        name: "bao-cao.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF"),
      });
    await expectAccessible(lead, info);
    await button(lead, "Nộp báo cáo tổng kết").click();
    await dialogButton(lead, "Nộp báo cáo").click();
    await expect(main(lead).getByRole("link", { name: "Tải báo cáo tổng kết" })).toBeVisible();

    await officer.goto("/research/unit");
    await button(officer, "Nghiệm thu").click();
    await main(officer).getByRole("link", { name: title }).click();
    await expect(button(officer, "Ghi kết quả nghiệm thu")).toBeDisabled();
    await main(officer).getByRole("radio", { name: "Đạt", exact: true }).check();
    await main(officer).getByRole("textbox", { name: "Nhận xét nghiệm thu" }).fill(COMMENT);
    await expectAccessible(officer, info);
    await attach(officer, "nghiem-thu.png");
    await button(officer, "Ghi kết quả nghiệm thu").click();
    await dialogButton(officer, "Ghi kết luận Đạt").click();
    await expect(main(officer).getByText("Đã nghiệm thu: Đạt")).toBeVisible();

    for (const page of [lead, member, advisor]) {
      await page.goto(`/research/${projectId}/report`);
      await expect(main(page).getByText("Đã nghiệm thu: Đạt").first()).toBeVisible();
      await expect(main(page).getByText(COMMENT)).toBeVisible();
    }
    const outsider = await open("outsider");
    expect((await outsider.goto(`/research/${projectId}`))?.status()).toBe(404);
    expect((await outsider.goto("/research/advisor"))?.status()).toBe(404);
    expect((await outsider.goto("/research/unit"))?.status()).toBe(404);
  } finally {
    await close();
    await db.$disconnect();
  }
});

test("T-164: danh sách và hồ sơ đề tài đạt WCAG, không tràn ngang trên mọi cỡ màn hình", async ({
  page,
  browser,
  baseURL,
}, info) => {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  const { runId, users, close } = await setup(db, browser, baseURL!);
  try {
    const { token } = await createSession(db, {
      userId: users.lead.id,
      systemRole: "STUDENT",
      userAgent: "Playwright T-164",
      now: new Date(),
    });
    await page.context().addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL! }]);
    const project = await db.researchProject.create({
      data: {
        leadId: users.lead.id,
        title: `Dự báo ngập úng cục bộ từ cảm biến chi phí thấp ${runId}`,
        summary: "Mạng cảm biến mực nước giá rẻ.",
        decisions: {
          create: {
            actorId: users.advisor.id,
            stage: "ADVISOR",
            approved: false,
            reason: RETURN_REASON,
          },
        },
      },
    });
    const invited = await db.researchProject.create({
      data: {
        leadId: users.outsider.id,
        title: `Phân loại rác tái chế tại ký túc xá ${runId}`,
        summary: "Thị giác máy tính.",
        members: { create: { userId: users.lead.id } },
      },
    });

    await page.goto("/research");
    await expect(main(page).getByText(invited.title)).toBeVisible();
    await expect(main(page).getByRole("link", { name: project.title })).toBeVisible();
    await expectNoWcagViolations(page, info);
    await expectNoOverflow(page);
    await main(page).getByRole("combobox", { name: "Trạng thái" }).selectOption("CLOSED");
    await expect(main(page).getByText("Không có đề tài khớp bộ lọc")).toBeVisible();

    await page.goto(`/research/${project.id}`);
    await expect(main(page).getByText(RETURN_REASON).first()).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Lưu bản nháp" })).toBeVisible();
    await expectNoOverflow(page);
    // Đưa ô nhập ra khỏi mép thanh điều hướng dưới trước khi axe đo kích thước vùng bấm.
    await main(page)
      .getByRole("textbox", { name: "Tên đề tài" })
      .evaluate((element) => element.scrollIntoView({ block: "center" }));
    await expectNoWcagViolations(page, info);
    await page.evaluate(() => window.scrollTo(0, 0));
    await info.attach("ho-so-de-tai.png", {
      body: await page.screenshot({ fullPage: true }),
      contentType: "image/png",
    });
  } finally {
    await close();
    await db.$disconnect();
  }
});
