import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { expectNoWcagViolations, expectNoWcagViolationsFullPage } from "./axe";
import { expect, randomUUID, test } from "./m3-student";

// T-425: chạy với API và PostgreSQL thử nghiệm thật.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng");

const HOUR_MS = 60 * 60 * 1000;

/** Cuộc thi đang nhận đăng ký, đội của sinh viên đang đăng nhập và một đội khác đã đăng tin. */
async function seed(studentId: string) {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    const f = createTestFactories(db);
    const student = await db.user.findUniqueOrThrow({ where: { id: studentId } });
    const registrationDeadline = new Date(Date.now() + 240 * HOUR_MS);
    const competition = await f.competition({
      status: "PUBLISHED",
      registrationDeadline,
      minTeamSize: 2,
      maxTeamSize: 4,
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
    const createTeam = async (name: string, userId: string, universityId: string) => {
      const team = await db.team.create({
        data: { competitionId: competition.id, name, source: "DIRECT" },
      });
      await db.teamMember.create({
        data: {
          teamId: team.id,
          competitionId: competition.id,
          userId,
          universityId,
          role: "LEADER",
        },
      });
      return team;
    };
    const mine = await createTeam(`Đội Sao Biển ${suffix}`, studentId, student.universityId!);
    const university = await f.university();
    const rival = await f.user({ systemRole: "STUDENT", universityId: university.id });
    const other = await createTeam(`Đội Sơn Trà ${suffix}`, rival.id, university.id);
    await db.teamRecruitment.create({
      data: {
        teamId: other.id,
        createdById: rival.id,
        description: "Đội làm bản đồ rác thải ven biển, cần bạn lo mô hình doanh thu.",
        neededAxis: "BUSINESS_MODEL",
        slots: 2,
        applyDeadline: registrationDeadline,
      },
    });
    return { competition, mine, other, rivalName: rival.fullName };
  } finally {
    await db.$disconnect();
  }
}

test("Trưởng nhóm đăng, sửa và đóng tin tuyển trong Không gian đội", async ({
  page,
  studentId,
}, testInfo) => {
  const { mine } = await seed(studentId);
  await page.goto(`/teams/${mine.id}`);
  const panel = page.getByRole("region", { name: "Tuyển thành viên công khai" });
  await expect(panel.getByText("Đội chưa đăng tin tuyển nào.")).toBeVisible();
  await expect(panel.getByRole("link", { name: "Phiên ghép đội" })).toBeVisible();

  await panel.getByRole("button", { name: "Đăng tin tuyển" }).click();
  const description = panel.getByRole("textbox", { name: /Giới thiệu đội/ });
  await description.fill("Gọi mình 0905123456 nhé.");
  await panel.getByRole("button", { name: "Đăng tin", exact: true }).click();
  await expect(panel.getByText(/Nội dung chứa số điện thoại/)).toBeVisible();

  await description.fill("Đội cần bạn làm khảo sát người dùng.");
  await panel.getByRole("combobox", { name: /Mảng đội cần/ }).selectOption("PEOPLE_EXPERIENCE");
  const slots = panel.getByRole("spinbutton", { name: /Số người cần/ });
  await slots.fill("2");
  // Kéo khung cao bằng cả trang: không cuộn thì thanh trên và thanh dưới không che dở nút nào khi axe
  // đo kích thước vùng bấm.
  const viewport = page.viewportSize()!;
  const pageHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({
    width: viewport.width,
    height: Math.max(pageHeight, viewport.height),
  });
  await expectNoWcagViolations(page, testInfo);
  await page.setViewportSize(viewport);
  await panel.getByRole("button", { name: "Đăng tin", exact: true }).click();
  await expect(panel.getByText("Đã đăng tin tuyển.")).toBeVisible();
  await expect(panel.getByText("Đang nhận đơn")).toBeVisible();

  await panel.getByRole("button", { name: "Sửa tin" }).click();
  await slots.fill("3");
  await panel.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(panel.getByText("Đã lưu thay đổi.")).toBeVisible();
  await panel.scrollIntoViewIfNeeded();
  await testInfo.attach("tin-tuyen-trong-doi.png", {
    body: await panel.screenshot(),
    contentType: "image/png",
  });

  await panel.getByRole("button", { name: "Đóng tin…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Đóng tin" }).click();
  await expect(panel.getByText("Trưởng nhóm đã đóng tin.")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Đăng tin tuyển" })).toBeVisible();
});

test("sinh viên lọc danh sách đội đang tuyển ở trang riêng và ở chi tiết cuộc thi", async ({
  page,
  studentId,
}, testInfo) => {
  const { competition, other, rivalName } = await seed(studentId);
  await page.goto("/teams");
  await page.getByRole("link", { name: "Xem đội đang tuyển" }).click();
  await expect(page.getByRole("heading", { name: "Đội đang tuyển thành viên" })).toBeVisible();

  const main = page.getByRole("main");
  const card = main.getByRole("listitem").filter({ hasText: other.name });
  await main.getByRole("combobox", { name: "Cuộc thi" }).selectOption(competition.id);
  await expect(main.getByRole("listitem")).toHaveCount(1);
  await expect(card).toContainText("Mô hình kinh doanh");
  await expect(card).toContainText("Cần 2 người");
  await expect(card).toContainText("1/4 thành viên");
  await expect(page.getByText(rivalName)).toHaveCount(0);
  await expectNoWcagViolations(page, testInfo);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "trang không cuộn ngang").toBeLessThanOrEqual(0);
  await testInfo.attach("doi-dang-tuyen.png", {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });

  await main.getByRole("combobox", { name: "Mảng đội cần" }).selectOption("TECH_DATA");
  await expect(main.getByText("Không có đội khớp bộ lọc")).toBeVisible();
  await main.getByRole("button", { name: "Xóa bộ lọc" }).click();
  await expect(main.getByRole("combobox", { name: "Mảng đội cần" })).toHaveValue("");

  await page.goto(`/competitions/${competition.slug}`);
  const block = page.getByRole("region", { name: "Đội đang tuyển" });
  await expect(block.getByRole("listitem").filter({ hasText: other.name })).toBeVisible();
  await expect(block.getByRole("combobox", { name: "Cuộc thi" })).toHaveCount(0);
  await expectNoWcagViolationsFullPage(page, testInfo);
});
