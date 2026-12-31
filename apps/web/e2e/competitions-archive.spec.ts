// T-422 (SC-01) trên máy chủ và CSDL thật: hai giai đoạn, nhóm thu gọn được, giữ lựa chọn trên URL,
// khách xem cuộc thi đã tổ chức và kết quả công khai.
import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { expectNoWcagViolations } from "./axe";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL thử nghiệm riêng");

const DAY_MS = 24 * 60 * 60 * 1000;

async function seedPortal() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Thiếu DATABASE_URL cho E2E");
  const db = createPrismaClient(url);
  try {
    const tag = randomUUID().slice(0, 8);
    const factory = createTestFactories(db, { namespace: `a${tag}` });
    const [union, club] = [
      await factory.organizerUnit({ name: `Đoàn trường ${tag}` }),
      await factory.organizerUnit({ name: `CLB Sáng tạo ${tag}` }),
    ];
    const add = async (name: string, status: string, unitId: string, opensAt: Date) => {
      const isPast = status === "RESULTS_PUBLISHED" || status === "ARCHIVED";
      const competition = await factory.competition({
        title: `${name} ${tag}`,
        status,
        field: "Kinh tế tuần hoàn",
        organizerUnitId: unitId,
        registrationDeadline: new Date(opensAt.getTime() - DAY_MS),
      });
      const round = await db.round.create({
        data: {
          competitionId: competition.id,
          seq: 1,
          name: "Vòng chung kết",
          status: isPast ? "DONE" : "OPEN",
          opensAt,
          submissionDeadline: new Date(opensAt.getTime() + 7 * DAY_MS),
          resultsPublishedAt: isPast ? new Date(opensAt.getTime() + 9 * DAY_MS) : null,
        },
      });
      return { competition, round };
    };
    await add("Hackathon đang mở", "PUBLISHED", union.id, new Date(Date.now() - DAY_MS));
    const past = await add("Ý tưởng xanh", "RESULTS_PUBLISHED", union.id, new Date("2026-03-02Z"));
    await add("Khởi nghiệp trẻ", "ARCHIVED", club.id, new Date("2025-04-02Z"));
    const university = await factory.university();
    for (const [name, awardTitle, medal] of [
      ["Đội Lá Xanh", "Giải Nhất", "GOLD"],
      ["Đội Sông Hàn", "Giải Nhì", "SILVER"],
    ] as const) {
      const user = await factory.user({});
      const team = await db.team.create({
        data: { competitionId: past.competition.id, name, source: "DIRECT", status: "ELIGIBLE" },
      });
      await db.teamMember.create({
        data: {
          teamId: team.id,
          competitionId: past.competition.id,
          userId: user.id,
          universityId: university.id,
          role: "LEADER",
        },
      });
      await db.competitionResult.create({
        data: {
          competitionId: past.competition.id,
          roundId: past.round.id,
          teamId: team.id,
          status: "PUBLISHED",
          outcome: "AWARDED",
          awardTitle,
          medal,
          publishedAt: new Date("2026-03-11Z"),
        },
      });
    }
    return { tag };
  } finally {
    await db.$disconnect();
  }
}

/** Dưới 1024 px bộ lọc nằm sau nút "Bộ lọc". */
async function openFilters(page: Page) {
  const toggle = page.getByRole("button", { name: /^Bộ lọc/ });
  if (await toggle.isVisible()) await toggle.click();
}

test("T-422 khách xem cuộc thi đã tổ chức theo năm, đơn vị và mở kết quả công khai", async ({
  page,
}, info) => {
  const { tag } = await seedPortal();
  const list = page.getByRole("region", { name: "Danh sách cuộc thi" });
  const filters = page.getByLabel("Thanh lọc cuộc thi");
  const phases = page.getByRole("group", { name: "Giai đoạn cuộc thi" });

  await page.goto(`/competitions?keyword=${tag}`);
  await expect(list.getByRole("link", { name: `Hackathon đang mở ${tag}` })).toBeVisible();
  await expect(list.getByRole("link", { name: `Ý tưởng xanh ${tag}` })).toHaveCount(0);

  await openFilters(page);
  await phases.getByRole("button", { name: "Đã tổ chức" }).click();
  await expect(page).toHaveURL(/phase=PAST/);
  await expect(list.getByRole("heading", { level: 2 })).toHaveText("2 cuộc thi");
  await expect(list.getByText("2 đội · 2 sinh viên · 1 trường")).toBeVisible();
  await expect(list.getByText("Đội Lá Xanh")).toBeVisible();
  await expect(list.getByRole("timer")).toHaveCount(0);

  await filters.getByLabel("Nhóm theo").selectOption({ label: "Năm" });
  await expect(page).toHaveURL(/groupBy=YEAR/);
  const year = list.getByRole("button", { name: "Năm 2026 1 cuộc thi" });
  await expect(year).toHaveAttribute("aria-expanded", "true");
  await expect(list.getByRole("button", { name: "Năm 2025 1 cuộc thi" })).toBeVisible();
  await expect(list.getByRole("link", { name: `Khởi nghiệp trẻ ${tag}` })).toBeVisible();
  await year.click();
  await expect(year).toHaveAttribute("aria-expanded", "false");
  await expect(list.getByRole("link", { name: `Ý tưởng xanh ${tag}` })).toHaveCount(0);

  await page.reload();
  await openFilters(page);
  await expect(phases.getByRole("button", { name: "Đã tổ chức" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(filters.getByLabel("Nhóm theo")).toHaveValue("YEAR");
  await filters.getByLabel("Nhóm theo").selectOption({ label: "Đơn vị tổ chức" });
  await expect(list.getByRole("button", { name: `Đoàn trường ${tag} 1 cuộc thi` })).toBeVisible();
  await expect(list.getByRole("link", { name: `Ý tưởng xanh ${tag}` })).toBeVisible();
  await expect(list.getByRole("link", { name: `Khởi nghiệp trẻ ${tag}` })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  // Đưa thẻ vào giữa màn hình để thanh điều hướng dưới không che, axe đo đúng vùng chạm.
  await list
    .getByRole("article")
    .filter({ hasText: `Ý tưởng xanh ${tag}` })
    .evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  await expectNoWcagViolations(page, info);
  await page.evaluate(() => window.scrollTo(0, 0));
  await info.attach("nhom-don-vi", {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });

  await list.getByRole("button", { name: "Bảng", exact: true }).click();
  await expect(list.getByText(/Giải Nhất: Đội Lá Xanh/).first()).toBeAttached();
  await list.getByRole("button", { name: "Thẻ", exact: true }).click();
  await list
    .getByRole("article")
    .filter({ hasText: `Ý tưởng xanh ${tag}` })
    .getByRole("link", { name: "Xem kết quả" })
    .click();
  await expect(page).toHaveURL(/\/results$/);
  await expect(page.getByText("Đội Lá Xanh").first()).toBeVisible();
});
