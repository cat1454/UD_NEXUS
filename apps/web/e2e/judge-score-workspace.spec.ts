import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

test("SC-33 lưu nháp, khóa điểm, mở URL không nhúng và đạt axe ở desktop", async ({
  page,
  baseURL,
}, info) => {
  test.skip(
    info.project.name === "chromium-tablet-touch",
    "T-077 kiểm tra khung desktop và mobile",
  );
  const url = process.env.DATABASE_URL;
  if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");
  const db = createPrismaClient(url);
  let sessionToken: string | null = null;
  try {
    const factories = createTestFactories(db);
    const organizer = await factories.user({ systemRole: "STAFF" });
    const judge = await factories.user({ systemRole: "STAFF" });
    const unit = await factories.organizerUnit({ contactUserId: organizer.id });
    await db.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: organizer.id, role: "LEAD" },
    });
    const competition = await factories.competition({
      organizerUnitId: unit.id,
      createdById: organizer.id,
      slug: `judge-score-${randomUUID()}`,
      status: "JUDGING",
    });
    await db.invitation.create({
      data: {
        kind: "JUDGE",
        competitionId: competition.id,
        email: judge.email,
        tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
        createdAt: new Date(),
        status: "ACCEPTED",
        invitedById: organizer.id,
        acceptedById: judge.id,
        acceptedAt: new Date(),
        coiDeclaredAt: new Date(),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });
    const team = await db.team.create({
      data: { competitionId: competition.id, name: "Đội E2E", source: "DIRECT" },
    });
    const round = await db.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng chấm thử",
        status: "JUDGING",
        opensAt: new Date(Date.now() - 60_000),
        submissionDeadline: new Date(Date.now() + 24 * 60 * 60 * 1000),
        judgingDeadline: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    const submission = await db.submission.create({
      data: {
        teamId: team.id,
        roundId: round.id,
        status: "UNDER_REVIEW",
        submittedVersionNo: 1,
        submittedAt: new Date(),
        officialLinkCheck: { version: 1, links: [] },
      },
    });
    const externalLink = {
      linkId: randomUUID(),
      fieldKey: "figma",
      url: "https://www.figma.com/design/example/mock",
    };
    await db.submissionVersion.create({
      data: {
        submissionId: submission.id,
        versionNo: 1,
        source: "OFFICIAL",
        createdById: organizer.id,
        content: {
          fields: { abstract: "Bản mô tả sản phẩm cho ca kiểm thử." },
          linksSnapshot: [externalLink],
          filesSnapshot: [],
        },
      },
    });
    await db.submission.update({
      where: { id: submission.id },
      data: {
        officialLinkCheck: {
          version: 1,
          links: [
            {
              ...externalLink,
              checkStatus: "PUBLIC_OK",
              failureReason: null,
              checkedAt: new Date().toISOString(),
            },
          ],
        },
      },
    });
    const criteria = await Promise.all(
      ["Tính khả thi", "Đổi mới sáng tạo", "Tác động xã hội"].map((name, index) =>
        db.rubricCriterion.create({
          data: {
            competitionId: competition.id,
            name,
            description: null,
            tieBreakPriority: index + 1,
            displayOrder: index + 1,
          },
        }),
      ),
    );
    const assignment = await db.judgeAssignment.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        submissionId: submission.id,
        judgeId: judge.id,
        assignedById: organizer.id,
      },
    });
    const session = await createSession(db, {
      userId: judge.id,
      systemRole: judge.systemRole,
      now: new Date(),
      userAgent: "Playwright T-077",
    });
    sessionToken = session?.token ?? null;
    if (!sessionToken) throw new Error("Không tạo được phiên Giám khảo cho E2E");
    await page.context().addCookies([{ name: SESSION_COOKIE, value: sessionToken, url: baseURL }]);

    await page.goto(`/judge/assignments/${assignment.id}`);
    await expect(page.getByRole("heading", { level: 1, name: "Bài dự thi" })).toBeVisible();
    await expect(page.getByText("Bản mô tả sản phẩm cho ca kiểm thử.")).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    const openLink = page.getByRole("link", { name: /Mở trong cửa sổ mới/ });
    await expect(openLink).toHaveAttribute("target", "_blank");
    if (info.project.name === "chromium-desktop") await expectNoWcagViolations(page, info);

    for (const criterion of criteria) {
      await page
        .getByRole("group", { name: `Điểm cho ${criterion.name}` })
        .getByRole("button", { name: "Điểm 8" })
        .click();
    }
    if (info.project.name === "chromium-desktop") {
      // Chấm tới cuối phiếu vẫn thấy bài dự thi bên cạnh.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect(page.getByRole("heading", { level: 2, name: "Bài dự thi" })).toBeInViewport();
    }
    const sheet = page.getByRole("region", { name: "Phiếu chấm điểm", exact: true });
    const save = sheet.getByRole("button", { name: "Lưu điểm nháp" });
    const comment = sheet.getByLabel("Nhận xét chung");
    const feedback = "Giải pháp có tính khả thi.";
    const criterionFeedback = "Lập luận tốt.";
    const criterionComment = sheet
      .getByRole("group")
      .filter({ hasText: criteria[0]!.name })
      .getByLabel("Nhận xét tiêu chí");
    await comment.fill(feedback);
    await criterionComment.fill(criterionFeedback);
    let putCount = 0;
    let lockCount = 0;
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (path === `/api/v1/judge/assignments/${assignment.id}/score` && request.method() === "PUT")
        putCount++;
      if (
        path === `/api/v1/judge/assignments/${assignment.id}/score/lock` &&
        request.method() === "POST"
      )
        lockCount++;
    });
    let releasePut!: () => void;
    let releaseGet!: () => void;
    let markPut!: () => void;
    let markGet!: () => void;
    const putStarted = new Promise<void>((resolve) => {
      markPut = resolve;
    });
    const getStarted = new Promise<void>((resolve) => {
      markGet = resolve;
    });
    const putGate = new Promise<void>((resolve) => {
      releasePut = resolve;
    });
    const getGate = new Promise<void>((resolve) => {
      releaseGet = resolve;
    });
    const scoreRoute = "**/api/v1/judge/assignments/*/score";
    const detailRoute = "**/api/v1/judge/assignments/*";
    await page.route(detailRoute, async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      markGet();
      await getGate;
      await route.continue();
    });
    await page.route(scoreRoute, async (route) => {
      if (route.request().method() !== "PUT") return route.continue();
      markPut();
      await putGate;
      await route.continue();
    });
    await save.click();
    await putStarted;
    const scoreButton = sheet
      .getByRole("group", { name: `Điểm cho ${criteria[0]!.name}` })
      .getByRole("button", { name: "Điểm 8" });
    const lockButton = sheet.getByRole("button", { name: "Nộp và khóa điểm" });
    await expect(scoreButton).toBeDisabled();
    await expect(comment).toBeDisabled();
    await expect(criterionComment).toBeDisabled();
    await expect(lockButton).toHaveAttribute("aria-disabled", "true");
    await save.evaluate((button: HTMLButtonElement) => button.click());
    await lockButton.evaluate((button: HTMLButtonElement) => button.click());
    expect(putCount).toBe(1);
    expect(lockCount).toBe(0);
    releasePut();
    await getStarted;
    await expect(scoreButton).toBeDisabled();
    await expect(comment).toBeDisabled();
    await expect(criterionComment).toBeDisabled();
    await expect(lockButton).toHaveAttribute("aria-disabled", "true");
    await save.evaluate((button: HTMLButtonElement) => button.click());
    await lockButton.evaluate((button: HTMLButtonElement) => button.click());
    expect(putCount).toBe(1);
    expect(lockCount).toBe(0);
    releaseGet();
    await page.unroute(scoreRoute);
    await page.unroute(detailRoute);
    await expect(sheet.getByRole("status")).toContainText("Bản nháp điểm đã được lưu");

    // Lưu thật trước khi giả lập xung đột vì SCORE_LOCKED tải lại bản nháp từ máy chủ.
    const scoreAlert = sheet.getByRole("alert");
    await page.route("**/api/v1/judge/assignments/*/score", async (route) => {
      if (route.request().method() !== "PUT") return route.continue();
      await route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({
          statusCode: 409,
          errorCode: "SCORE_LOCKED",
          message: "Bảng điểm đã được khóa.",
          hint: "Liên hệ BTC nếu cần mở khóa.",
        }),
      });
    });
    await save.click();
    await expect(scoreAlert).toContainText("Bảng điểm đã được khóa");
    await expect(scoreAlert).toContainText("Liên hệ Ban tổ chức nếu cần mở khóa");
    await page.unroute("**/api/v1/judge/assignments/*/score");

    await expect(save).toBeEnabled();
    await expect(comment).toHaveValue(feedback);
    for (const criterion of criteria) {
      await expect(
        sheet
          .getByRole("group", { name: `Điểm cho ${criterion.name}` })
          .getByRole("button", { name: "Điểm 8" }),
      ).toHaveAttribute("aria-pressed", "true");
    }
    const updatedFeedback = "Nhận xét đã cập nhật.";
    const updatedCriterionFeedback = "Điểm mạnh đã cập nhật.";
    for (const criterion of criteria) {
      await sheet
        .getByRole("group", { name: `Điểm cho ${criterion.name}` })
        .getByRole("button", { name: "Điểm 9" })
        .click();
    }
    const decimal = page.getByRole("textbox", {
      name: `Điểm từ 1 đến 10 (bước 0,1) cho ${criteria[0]!.name}`,
    });
    await decimal.fill("8,55");
    await expect(save).toHaveAttribute("aria-disabled", "true");
    await decimal.fill("8,5");
    await comment.fill(updatedFeedback);
    await criterionComment.fill(updatedCriterionFeedback);
    // Hai tab dùng API thật: giữ POST khóa sau khi tab A lưu, rồi tab B sửa nhận xét.
    const otherTab = await page.context().newPage();
    let releaseLock!: () => void;
    let markLock!: () => void;
    const lockHeld = new Promise<void>((resolve) => {
      markLock = resolve;
    });
    const lockGate = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    const lockRoute = "**/api/v1/judge/assignments/*/score/lock";
    await page.route(lockRoute, async (route) => {
      markLock();
      await lockGate;
      await route.continue();
    });
    await page.getByRole("button", { name: "Nộp và khóa điểm" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Khóa bảng điểm" }).click();
    try {
      await lockHeld;
      await otherTab.goto(`/judge/assignments/${assignment.id}`);
      const otherSheet = otherTab.getByRole("region", { name: "Phiếu chấm điểm", exact: true });
      const otherComment = otherSheet.getByLabel("Nhận xét chung");
      await expect(otherComment).toHaveValue(updatedFeedback);
      await otherComment.fill("Nhận xét từ cửa sổ thứ hai.");
      await otherSheet.getByRole("button", { name: "Lưu điểm nháp" }).click();
      await expect(otherSheet.getByRole("status")).toContainText("Bản nháp điểm đã được lưu");
      const conflict = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/judge/assignments/${assignment.id}/score/lock`) &&
          response.request().method() === "POST",
      );
      releaseLock();
      expect((await conflict).status()).toBe(409);
      await expect(sheet.getByRole("alert")).toContainText("Bản nháp đã đổi ở cửa sổ khác");
      const stale = await db.score.findUniqueOrThrow({ where: { assignmentId: assignment.id } });
      expect(stale.status).not.toBe("LOCKED");
      expect(stale.comment).toBe("Nhận xét từ cửa sổ thứ hai.");
    } finally {
      releaseLock();
      await page.unroute(lockRoute);
      await otherTab.close();
    }
    await sheet.getByRole("button", { name: "Tải lại trạng thái" }).click();
    await expect(comment).toHaveValue("Nhận xét từ cửa sổ thứ hai.");
    await comment.fill(updatedFeedback);
    await page.getByRole("button", { name: "Nộp và khóa điểm" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Khóa bảng điểm" }).click();
    await expect(page.getByText("Đã khóa", { exact: true })).toBeVisible();
    const persisted = await db.score.findUniqueOrThrow({
      where: { assignmentId: assignment.id },
      include: { scoreItems: true },
    });
    expect(persisted.status).toBe("LOCKED");
    expect(persisted.comment).toBe(updatedFeedback);
    expect(persisted.scoreItems).toHaveLength(criteria.length);
    expect(persisted.scoreItems.map((item) => Number(item.value)).sort()).toEqual([8.5, 9, 9]);
    expect(persisted.scoreItems.find((item) => item.criterionId === criteria[0]!.id)?.comment).toBe(
      updatedCriterionFeedback,
    );
    expect(lockCount).toBe(2);
    await expect(decimal).toHaveValue("8,5");
    await expect(decimal).toBeDisabled();
    await expect(comment).toBeDisabled();
    await expect(save).toHaveAttribute("aria-disabled", "true");
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    if (info.project.name === "chromium-desktop") await expectNoWcagViolations(page, info);
    const lead = await createSession(db, {
      userId: organizer.id,
      systemRole: organizer.systemRole,
      now: new Date(),
      userAgent: "Playwright SC-26",
    });
    if (!lead) throw new Error("Không tạo được phiên BTC");
    await page.context().addCookies([{ name: SESSION_COOKIE, value: lead.token, url: baseURL }]);
    await page.goto(`/organizer/competitions/${competition.id}/review/${submission.id}`);
    await page.getByLabel("Cần lưu ý").check();
    await page.getByLabel("Nhận xét rà soát").fill("Kiểm tra đường dẫn");
    await page.getByRole("button", { name: "Lưu kết luận" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Đã lưu kết luận" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Mở trong cửa sổ mới/ }).first()).toHaveAttribute(
      "target",
      "_blank",
    );
    await page.reload();
    await expect(page.getByLabel("Cần lưu ý")).toBeChecked();
    await expect(page.getByLabel("Nhận xét rà soát")).toHaveValue("Kiểm tra đường dẫn");
    if (info.project.name === "chromium-desktop") await expectNoWcagViolations(page, info);
  } finally {
    await db.$disconnect();
  }
});
