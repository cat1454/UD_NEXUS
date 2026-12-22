import { expect, test, type BrowserContext } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";

// Hai thành viên cùng soạn một hồ sơ (T-449): khóa trường chạy thật qua API, PostgreSQL và Redis.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

const DAY_MS = 24 * 60 * 60 * 1000;
const TITLE_LABEL = "Tên đề tài / giải pháp";

test("thành viên thứ hai thấy trường đang bị khóa và sửa được sau khi khóa được nhả", async ({
  browser,
  baseURL,
}) => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !baseURL) throw new Error("Cần DATABASE_URL và baseURL");
  const db = createPrismaClient(databaseUrl);
  const contexts: BrowserContext[] = [];

  try {
    const factories = createTestFactories(db);
    const university = await factories.university();
    const createStudent = (fullName: string) =>
      factories.user({
        fullName,
        systemRole: "STUDENT",
        verificationStatus: "DOMAIN_VERIFIED",
        universityId: university.id,
      });
    const leader = await createStudent("Nguyễn Văn An");
    const member = await createStudent("Trần Thị Bình");
    const unit = await factories.organizerUnit({ contactUserId: leader.id });
    const competition = await factories.competition({
      organizerUnitId: unit.id,
      createdById: leader.id,
      status: "PUBLISHED",
    });
    const round = await db.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng khóa trường",
        status: "OPEN",
        opensAt: new Date(Date.now() - DAY_MS),
        submissionDeadline: new Date(Date.now() + DAY_MS),
        judgingDeadline: new Date(Date.now() + 2 * DAY_MS),
      },
    });
    const team = await db.team.create({
      data: {
        competitionId: competition.id,
        name: "Đội khóa trường",
        source: "DIRECT",
        status: "ELIGIBLE",
        members: {
          create: [
            { userId: leader.id, universityId: university.id, role: "LEADER" },
            { userId: member.id, universityId: university.id, role: "MEMBER" },
          ],
        },
      },
    });

    const openWorkspace = async (user: typeof leader) => {
      const context = await browser.newContext();
      contexts.push(context);
      const session = await createSession(db, {
        userId: user.id,
        systemRole: user.systemRole,
        now: new Date(),
        userAgent: "Playwright T-449",
      });
      await context.addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);
      const page = await context.newPage();
      await page.goto(`/teams/${team.id}/submissions/${round.id}`);
      await expect(page.getByLabel(TITLE_LABEL)).toBeVisible();
      return page;
    };

    const leaderPage = await openWorkspace(leader);
    await leaderPage.getByLabel(TITLE_LABEL).focus();
    await expect(leaderPage.getByTestId("field-lock-own-badge")).toBeVisible();

    const memberPage = await openWorkspace(member);
    await expect(
      memberPage.getByText("Đang được Nguyễn Văn An chỉnh sửa", { exact: false }).first(),
    ).toBeVisible();

    // Đội trưởng rời ô: khóa được nhả, thành viên tải lại là giữ được khóa và lưu được nội dung.
    const released = leaderPage.waitForResponse(
      (response) =>
        response.request().method() === "DELETE" && response.url().includes("field-locks"),
    );
    await leaderPage.getByLabel(TITLE_LABEL).blur();
    expect((await released).ok()).toBe(true);
    await expect(leaderPage.getByTestId("field-lock-own-badge")).toBeHidden();

    await memberPage.reload();
    await memberPage.getByLabel(TITLE_LABEL).fill("Trạm quan trắc nước");
    await expect(memberPage.getByTestId("field-lock-own-badge")).toBeVisible();
    await expect
      .poll(
        async () => {
          const draft = await db.submission.findFirst({
            where: { teamId: team.id, roundId: round.id },
            include: { versions: { orderBy: { versionNo: "desc" }, take: 1 } },
          });
          return JSON.stringify(draft?.versions[0] ?? null);
        },
        { timeout: 15_000 },
      )
      .toContain("Trạm quan trắc nước");

    // Đóng trang khi đang giữ khóa: khóa phải được nhả ngay, không chờ hết 60 giây.
    await memberPage.goto("/");
    await leaderPage.reload();
    await leaderPage.getByLabel(TITLE_LABEL).focus();
    await expect(leaderPage.getByTestId("field-lock-own-badge")).toBeVisible();
  } finally {
    await Promise.allSettled(contexts.map((context) => context.close()));
    await db.$disconnect();
  }
});
