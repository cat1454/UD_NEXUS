import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL thử nghiệm riêng");

test("SC-09 → SC-13: trưởng nhóm đăng ký đội, sửa nhận định và hủy", async ({
  page,
  baseURL,
}, info) => {
  test.slow();
  const url = process.env.DATABASE_URL;
  if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");
  const db = createPrismaClient(url);
  try {
    const factory = createTestFactories(db);
    const university = await factory.university();
    const leader = await factory.user({
      systemRole: "STUDENT",
      universityId: university.id,
      verificationStatus: "DOMAIN_VERIFIED",
    });
    const member = await factory.user({
      systemRole: "STUDENT",
      universityId: university.id,
      verificationStatus: "DOMAIN_VERIFIED",
    });
    const unit = await factory.organizerUnit({ status: "APPROVED" });
    const competition = await factory.competition({
      organizerUnitId: unit.id,
      createdById: unit.contactUserId,
      slug: `t115-${randomUUID()}`,
      status: "PUBLISHED",
      registrationDeadline: new Date(Date.now() + 86_400_000),
      maxTeamSize: 5,
    });
    await db.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng T-115",
        status: "OPEN",
        opensAt: new Date(Date.now() - 60_000),
        submissionDeadline: new Date(Date.now() + 86_400_000),
      },
    });
    const team = await db.team.create({
      data: {
        competitionId: competition.id,
        name: "Đội T-115",
        source: "DIRECT",
        status: "RECRUITING",
      },
    });
    await db.teamMember.createMany({
      data: [
        {
          teamId: team.id,
          competitionId: competition.id,
          userId: leader.id,
          universityId: university.id,
          role: "LEADER",
        },
        {
          teamId: team.id,
          competitionId: competition.id,
          userId: member.id,
          universityId: university.id,
          role: "MEMBER",
        },
      ],
    });
    const session = await db.dropSession.create({
      data: {
        competitionId: competition.id,
        startsAt: new Date(Date.now() - 30_000),
        status: "COLLECTING",
        promptSnapshot: "Đề bài giảm rác thải nhựa tại trường đại học.",
      },
    });
    await db.consentRecord.create({
      data: {
        userId: leader.id,
        purpose: "CHAT_HISTORY",
        policyVersion: CONSENT_POLICY_VERSION,
        grantedAt: new Date(),
      },
    });
    const auth = await createSession(db, {
      userId: leader.id,
      systemRole: "STUDENT",
      now: new Date(),
      userAgent: "Playwright T-115",
    });
    await page.context().addCookies([{ name: SESSION_COOKIE, value: auth.token, url: baseURL }]);

    await page.goto(`/teams/${team.id}`);
    const entry = page.getByRole("link", { name: "Tìm đồng đội khác trường ở Phiên ghép đội" });
    await expect(entry).toHaveAttribute(
      "href",
      `/drop?teamId=${team.id}&competitionId=${competition.id}`,
    );
    await entry.click();
    await expect(page).toHaveURL(`/drop?teamId=${team.id}&competitionId=${competition.id}`);
    await expect(page.getByRole("textbox", { name: "Giới thiệu đội" })).toBeVisible();
    await expect(page.getByLabel("Tham gia với tư cách")).toHaveValue(team.id);
    // Ở đầu trang trên mobile, thanh nút nằm một phần dưới thanh điều hướng. Cuộn tới biểu mẫu để axe đo
    // vùng bấm ở vị trí người dùng thao tác.
    await page
      .getByRole("textbox", { name: "Giới thiệu đội" })
      .evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
    await expectNoWcagViolations(page, info);

    const statement =
      "Đội đề xuất mô hình thu gom chai nhựa và đổi điểm rèn luyện trong khuôn viên trường.";
    await page.getByRole("textbox", { name: "Giới thiệu đội" }).fill(statement);
    const secondary = page.getByLabel("Mảng dự phòng");
    await secondary.selectOption({ index: 1 });
    await page
      .getByRole("textbox", { name: "Giới thiệu đội" })
      .fill("Đề bài giảm rác thải nhựa tại trường đại học.");
    await page.getByRole("button", { name: "Xác nhận tham gia" }).click();
    await expect(page.getByText(/quá giống đề bài/i)).toBeVisible();
    await page.getByRole("textbox", { name: "Giới thiệu đội" }).fill(statement);
    const post = page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        request.url().includes(`/drop-sessions/${session.id}/registrations`),
    );
    await page.getByRole("button", { name: "Xác nhận tham gia" }).click();
    expect((await post).postDataJSON()).toMatchObject({
      kind: "TEAM",
      teamId: team.id,
      neededAxis: "TECH_DATA",
      secondaryAxis: expect.any(String),
      statement,
      confirm: true,
    });
    const patch = page.waitForRequest(
      (request) =>
        request.method() === "PATCH" &&
        request.url().includes(`/drop-sessions/${session.id}/registrations/me`),
    );
    await page.getByRole("button", { name: "Xác nhận tham gia" }).click();
    expect((await patch).postDataJSON()).toMatchObject({
      confirm: true,
      neededAxis: "TECH_DATA",
      secondaryAxis: expect.any(String),
      statement,
    });
    await expect(page.getByText(/Đã xác nhận lúc/)).toBeVisible();
    await page.getByRole("button", { name: "Hủy đăng ký" }).click();
    await page.getByRole("button", { name: "Hủy đăng ký phiên", exact: true }).click();
    await expect(page.getByText("Đã hủy đăng ký phiên này.")).toBeVisible();

    const memberSession = await createSession(db, {
      userId: member.id,
      systemRole: "STUDENT",
      now: new Date(),
      userAgent: "Playwright T-115 member",
    });
    await page
      .context()
      .addCookies([{ name: SESSION_COOKIE, value: memberSession.token, url: baseURL }]);
    await page.goto(`/teams/${team.id}`);
    await expect(
      page.getByRole("link", { name: "Tìm đồng đội khác trường ở Phiên ghép đội" }),
    ).toHaveCount(0);
    await page.setViewportSize({ width: 375, height: 812 });
    await expectNoWcagViolations(page, info);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.setViewportSize({ width: 1280, height: 900 });
    await expectNoWcagViolations(page, info);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    for (let index = 0; index < 3; index++) {
      const extra = await factory.user({
        systemRole: "STUDENT",
        universityId: university.id,
        verificationStatus: "DOMAIN_VERIFIED",
      });
      await db.teamMember.create({
        data: {
          teamId: team.id,
          competitionId: competition.id,
          userId: extra.id,
          universityId: university.id,
          role: "MEMBER",
        },
      });
    }
    await page.context().addCookies([{ name: SESSION_COOKIE, value: auth.token, url: baseURL }]);
    await page.goto(`/teams/${team.id}`);
    await expect(
      page.getByRole("link", { name: "Tìm đồng đội khác trường ở Phiên ghép đội" }),
    ).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});
