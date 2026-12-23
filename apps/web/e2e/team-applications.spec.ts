import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import type { Locator, Page, TestInfo } from "@playwright/test";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";
import { expect, randomUUID, test } from "./m3-student";

// T-426: chạy với API và PostgreSQL thử nghiệm thật.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng");

const HOUR_MS = 60 * 60 * 1000;

/** Hai đội cùng cuộc thi đang tuyển; `maxTeamSize` là 2 để đội đầy ngay sau khi nhận một người. */
async function seed() {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    const f = createTestFactories(db);
    const deadline = new Date(Date.now() + 240 * HOUR_MS);
    const competition = await f.competition({
      status: "PUBLISHED",
      registrationDeadline: deadline,
      minTeamSize: 2,
      maxTeamSize: 2,
      minUniversities: 1,
    });
    await db.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng ý tưởng",
        opensAt: new Date(Date.now() - HOUR_MS),
        submissionDeadline: new Date(Date.now() + 480 * HOUR_MS),
        status: "OPEN",
      },
    });
    const suffix = randomUUID().slice(-8);
    const university = await f.university();
    const student = () =>
      f.user({
        systemRole: "STUDENT",
        verificationStatus: "DOMAIN_VERIFIED",
        universityId: university.id,
      });
    const createTeam = async (name: string) => {
      const leader = await student();
      const team = await db.team.create({
        data: { competitionId: competition.id, name: `${name} ${suffix}`, source: "DIRECT" },
      });
      await db.teamMember.create({
        data: {
          teamId: team.id,
          competitionId: competition.id,
          userId: leader.id,
          universityId: university.id,
          role: "LEADER",
        },
      });
      const recruitment = await db.teamRecruitment.create({
        data: {
          teamId: team.id,
          createdById: leader.id,
          description: "Đội làm bản đồ rác thải ven biển, cần bạn khảo sát người dùng.",
          neededAxis: "PEOPLE_EXPERIENCE",
          slots: 1,
          applyDeadline: deadline,
        },
      });
      return { ...team, leaderId: leader.id, recruitmentId: recruitment.id };
    };
    const first = await createTeam("Đội Hải Vân");
    const second = await createTeam("Đội Ngũ Hành");
    // Người thứ hai cũng xin vào đội đầu, để thử lỗi đội đầy.
    const late = await student();
    await db.teamApplication.create({
      data: { recruitmentId: first.recruitmentId, teamId: first.id, applicantId: late.id },
    });
    return { competition, first, second, lateName: late.fullName };
  } finally {
    await db.$disconnect();
  }
}

async function signIn(page: Page, baseURL: string | undefined, userId: string) {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    const session = await createSession(db, {
      userId,
      systemRole: "STUDENT",
      now: new Date(),
      userAgent: "Playwright",
    });
    await page
      .context()
      .addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL! }]);
    return (await db.user.findUniqueOrThrow({ where: { id: userId } })).fullName;
  } finally {
    await db.$disconnect();
  }
}

/** Đưa nút cuối của khối ra giữa màn hình để thanh điều hướng không che khi axe đo vùng chạm. */
async function expectAccessible(page: Page, testInfo: TestInfo, region: Locator) {
  await region
    .getByRole("button")
    .last()
    .evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
  await expectNoWcagViolations(page, testInfo);
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
}

async function attach(page: Page, testInfo: TestInfo, name: string) {
  await testInfo.attach(name, { body: await page.screenshot(), contentType: "image/png" });
}

test("sinh viên không có mã mời tìm đội, nộp đơn, được nhận và thấy đội tại /teams", async ({
  page,
  baseURL,
  studentId,
}, testInfo) => {
  const { competition, first, second, lateName } = await seed();
  await page.goto("/teams");
  await page.getByRole("link", { name: "Xem đội đang tuyển" }).click();
  const main = page.getByRole("main");
  await main.getByRole("combobox", { name: "Cuộc thi" }).selectOption(competition.id);

  // Lời giới thiệu có liên hệ bị chặn kèm lý do, sửa lại thì gửi được.
  await main.getByRole("button", { name: `Gửi đơn vào ${first.name}` }).click();
  const dialog = page.getByRole("dialog");
  const message = dialog.getByRole("textbox", { name: /Lời giới thiệu/ });
  await message.fill("Gọi mình 0905123456 nhé.");
  await expectNoWcagViolations(page, testInfo);
  await dialog.getByRole("button", { name: "Gửi đơn" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Nội dung chứa số điện thoại");
  await message.fill("Mình từng khảo sát 60 hộ dân ở Sơn Trà và muốn làm tiếp với đội.");
  await attach(page, testInfo, "gui-don.png");
  await dialog.getByRole("button", { name: "Gửi đơn" }).click();
  const firstCard = main.getByRole("listitem").filter({ hasText: first.name });
  await expect(firstCard.getByText("Đã gửi đơn")).toBeVisible();

  await main.getByRole("button", { name: `Gửi đơn vào ${second.name}` }).click();
  await dialog.getByRole("button", { name: "Gửi đơn" }).click();
  await expect(main.getByText("Đã gửi đơn")).toHaveCount(2);

  // Rút rồi gửi lại được.
  await firstCard.getByRole("link", { name: "Xem đơn của tôi" }).click();
  const mine = page.getByRole("region", { name: "Đơn vào đội của tôi" });
  await expect(mine.getByText("Chờ trả lời")).toHaveCount(2);
  await expectAccessible(page, testInfo, mine);
  await attach(page, testInfo, "don-cua-toi.png");
  await mine.getByRole("button", { name: `Rút đơn vào ${first.name}` }).click();
  await dialog.getByRole("button", { name: "Rút đơn" }).click();
  await expect(mine.getByText(`Đã rút đơn vào ${first.name}.`)).toBeVisible();
  await expect(mine.getByText("Đã rút", { exact: true })).toBeVisible();
  await page.goto(`/competitions/${competition.slug}`);
  const block = page.getByRole("region", { name: "Đội đang tuyển" });
  await block.getByRole("button", { name: `Gửi đơn vào ${first.name}` }).click();
  await dialog.getByRole("textbox").fill("Mình gửi lại đơn, vẫn rất muốn vào đội.");
  await dialog.getByRole("button", { name: "Gửi đơn" }).click();
  await expect(dialog).toBeHidden();

  // Trưởng nhóm nhận đơn.
  const studentName = await signIn(page, baseURL, studentId);
  await signIn(page, baseURL, first.leaderId);
  await page.goto(`/teams/${first.id}`);
  const inbox = page.getByRole("region", { name: /Đơn xin vào đội/ });
  await expect(inbox.getByText("Mình gửi lại đơn, vẫn rất muốn vào đội.")).toBeVisible();
  await expect(inbox.getByRole("listitem")).toHaveCount(2);
  await expectAccessible(page, testInfo, inbox);
  await attach(page, testInfo, "duyet-don.png");
  await inbox.getByRole("button", { name: `Nhận ${studentName}` }).click();
  await dialog.getByRole("button", { name: "Nhận vào đội" }).click();
  await expect(inbox.getByText(`${studentName} đã vào đội.`)).toBeVisible();
  await expect(page.getByRole("main").getByText("2/2").first()).toBeVisible();

  // Đội đã đầy: nhận người thứ hai báo lỗi kèm hướng dẫn, từ chối thì được.
  await inbox.getByRole("button", { name: `Nhận ${lateName}` }).click();
  await dialog.getByRole("button", { name: "Nhận vào đội" }).click();
  await expect(dialog.getByRole("alert")).toContainText("đủ");
  await attach(page, testInfo, "doi-day.png");
  await dialog.getByRole("button", { name: "Hủy" }).click();
  await inbox.getByRole("button", { name: `Từ chối ${lateName}` }).click();
  await dialog.getByRole("button", { name: "Từ chối đơn" }).click();
  await expect(inbox.getByText("Chưa có đơn nào chờ trả lời.")).toBeVisible();

  // Người nộp thấy đội mới, đơn còn lại tự hủy và không gửi thêm được trong cuộc thi này.
  await signIn(page, baseURL, studentId);
  await page.goto("/teams");
  await expect(
    page.getByRole("region", { name: /Danh sách đội đang tham gia/ }).getByText(first.name),
  ).toBeVisible();
  await expect(mine.getByText("Đơn tự hủy vì bạn đã vào một đội khác")).toBeVisible();
  await page.goto("/teams/recruiting");
  await main.getByRole("combobox", { name: "Cuộc thi" }).selectOption(competition.id);
  await expect(main.getByRole("listitem").filter({ hasText: second.name })).toContainText(
    "Bạn đã có đội trong cuộc thi này.",
  );
});
