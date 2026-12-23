import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import type { Page } from "@playwright/test";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";
import { expect, randomUUID, test } from "./m3-student";

// T-117: quản lý thành viên trên Không gian đội, chạy với API và PostgreSQL thử nghiệm thật.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng");

const DAY_MS = 86_400_000;

async function withDb<T>(run: (db: ReturnType<typeof createPrismaClient>) => Promise<T>) {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    return await run(db);
  } finally {
    await db.$disconnect();
  }
}

/** Sinh viên đăng nhập là Trưởng nhóm của đội ba người, vòng 1 đang nhận bài. */
function seed(leaderId: string) {
  return withDb(async (db) => {
    const f = createTestFactories(db);
    const competition = await f.competition({
      status: "PUBLISHED",
      registrationDeadline: new Date(Date.now() + 10 * DAY_MS),
      minTeamSize: 2,
      maxTeamSize: 4,
      minUniversities: 1,
    });
    await db.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng ý tưởng",
        opensAt: new Date(Date.now() - DAY_MS),
        submissionDeadline: new Date(Date.now() + 20 * DAY_MS),
        status: "OPEN",
      },
    });
    const university = await f.university();
    const student = () =>
      f.user({
        systemRole: "STUDENT",
        verificationStatus: "DOMAIN_VERIFIED",
        universityId: university.id,
      });
    const [successor, removed] = [await student(), await student()];
    const team = await db.team.create({
      data: {
        competitionId: competition.id,
        name: `Đội Hải Vân ${randomUUID().slice(-8)}`,
        source: "DIRECT",
        status: "ELIGIBLE",
      },
    });
    await db.teamMember.createMany({
      data: [leaderId, successor.id, removed.id].map((userId, index) => ({
        teamId: team.id,
        competitionId: competition.id,
        userId,
        universityId: university.id,
        role: index === 0 ? "LEADER" : "MEMBER",
      })),
    });
    return { team, successor, removed };
  });
}

async function signIn(page: Page, baseURL: string | undefined, userId: string) {
  const { token } = await withDb((db) =>
    createSession(db, {
      userId,
      systemRole: "STUDENT",
      now: new Date(),
      userAgent: "Playwright",
    }),
  );
  await page.context().addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL! }]);
}

test("Trưởng nhóm loại thành viên, chuyển quyền, rời đội; người cuối cùng rời thì đội rút", async ({
  page,
  baseURL,
  studentId,
}, testInfo) => {
  const { team, successor, removed } = await seed(studentId);
  await page.goto(`/teams/${team.id}`);
  const members = page.getByRole("region", { name: /^Danh sách thành viên \(/ });
  const dialog = page.getByRole("dialog");
  await expect(members.getByText("Muốn rời đội, hãy chuyển Trưởng nhóm")).toBeVisible();
  await expect(members.getByRole("button", { name: "Rời đội…" })).toHaveCount(0);
  // Đưa nút ra giữa màn hình để thanh điều hướng dưới không che nút khác khi axe đo vùng chạm.
  await members
    .getByRole("button", { name: `Loại ${removed.fullName} khỏi đội` })
    .evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
  await expectNoWcagViolations(page, testInfo);
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
  await testInfo.attach("thanh-vien.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  await members.getByRole("button", { name: `Loại ${removed.fullName} khỏi đội` }).click();
  await expectNoWcagViolations(page, testInfo);
  await dialog.getByRole("button", { name: "Loại khỏi đội" }).click();
  await expect(members.getByRole("status")).toContainText(`${removed.fullName} đã ra khỏi đội.`);
  await expect(members.getByRole("heading")).toContainText("(2/4)");

  await members
    .getByRole("button", { name: `Chuyển quyền Trưởng nhóm cho ${successor.fullName}` })
    .click();
  await dialog.getByRole("button", { name: "Chuyển Trưởng nhóm" }).click();
  await expect(members.getByRole("status")).toContainText(
    `${successor.fullName} đã là Trưởng nhóm.`,
  );
  await expect(members.getByRole("button", { name: /^Loại / })).toHaveCount(0);

  await members.getByRole("button", { name: "Rời đội…" }).click();
  await dialog.getByRole("button", { name: "Rời đội" }).click();
  await expect(page).toHaveURL(/\/teams$/);
  await expect(page.getByRole("main").getByText(team.name)).toHaveCount(0);

  await signIn(page, baseURL, successor.id);
  await page.goto(`/teams/${team.id}`);
  await members.getByRole("button", { name: "Rời đội…" }).click();
  await expect(dialog).toContainText("Bạn có thể vào hoặc lập đội khác trước hạn đăng ký");
  await dialog.getByRole("button", { name: "Hủy", exact: true }).click();

  // Hết hạn đăng ký thì hộp xác nhận phải nói rõ không quay lại được nữa.
  await withDb((db) =>
    db.competition.update({
      where: { id: team.competitionId },
      data: { registrationDeadline: new Date(Date.now() - DAY_MS) },
    }),
  );
  await page.reload();
  await members.getByRole("button", { name: "Rời đội…" }).click();
  await expect(dialog).toContainText("bạn sẽ không thể tham gia lại cuộc thi này");
  await expectNoWcagViolations(page, testInfo);
  await testInfo.attach("rut-doi.png", { body: await page.screenshot(), contentType: "image/png" });
  await dialog.getByRole("button", { name: "Rời và rút đội" }).click();
  await expect(page).toHaveURL(/\/teams$/);
  const status = await withDb((db) => db.team.findUniqueOrThrow({ where: { id: team.id } }));
  expect(status.status).toBe("WITHDRAWN");
});
