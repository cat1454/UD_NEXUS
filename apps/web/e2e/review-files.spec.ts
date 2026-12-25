import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

const FILE_NAME = "bài dự thi.pdf";
const FILE_BODY = "%PDF-1.4 nội dung thử";

test("Giám khảo và Ban tổ chức tải được tệp của bài đã nộp, lỗi thì báo ngay tại tệp", async ({
  browser,
  baseURL,
}, info) => {
  const url = process.env.DATABASE_URL;
  if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");
  const db = createPrismaClient(url);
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
      slug: `review-files-${randomUUID()}`,
      status: "JUDGING",
    });
    const now = new Date();
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    await db.invitation.create({
      data: {
        kind: "JUDGE",
        competitionId: competition.id,
        email: judge.email,
        tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
        createdAt: now,
        status: "ACCEPTED",
        invitedById: organizer.id,
        acceptedById: judge.id,
        acceptedAt: now,
        coiDeclaredAt: now,
        expiresAt: tomorrow,
      },
    });
    const team = await db.team.create({
      data: { competitionId: competition.id, name: "Đội có tệp", source: "DIRECT" },
    });
    const round = await db.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng chấm tệp",
        status: "JUDGING",
        opensAt: new Date(now.getTime() - 60_000),
        submissionDeadline: tomorrow,
        judgingDeadline: tomorrow,
      },
    });
    const submission = await db.submission.create({
      data: {
        teamId: team.id,
        roundId: round.id,
        status: "UNDER_REVIEW",
        submittedVersionNo: 1,
        submittedAt: now,
        officialLinkCheck: { version: 1, links: [] },
      },
    });
    const file = await db.submissionFile.create({
      data: {
        submissionId: submission.id,
        storageKey: `submissions/${submission.id}/${randomUUID()}.pdf`,
        originalName: FILE_NAME,
        mimeType: "application/pdf",
        sizeBytes: 2048n,
        sha256: createHash("sha256").update(FILE_BODY).digest("hex"),
        scanStatus: "CLEAN",
        uploadedById: organizer.id,
      },
    });
    await db.submissionVersion.create({
      data: {
        submissionId: submission.id,
        versionNo: 1,
        source: "OFFICIAL",
        createdById: organizer.id,
        content: {
          fields: { abstract: "Bài nộp chỉ có tệp." },
          linksSnapshot: [],
          filesSnapshot: [
            {
              fileId: file.id,
              originalName: file.originalName,
              objectKey: file.storageKey,
              sha256: file.sha256,
            },
          ],
        },
      },
    });
    await db.rubricCriterion.createMany({
      data: ["Tính khả thi", "Đổi mới sáng tạo", "Tác động xã hội"].map((name, index) => ({
        competitionId: competition.id,
        name,
        tieBreakPriority: index + 1,
        displayOrder: index + 1,
      })),
    });
    const assignment = await db.judgeAssignment.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        submissionId: submission.id,
        judgeId: judge.id,
        assignedById: organizer.id,
      },
    });

    for (const [user, path] of [
      [judge, `/judge/assignments/${assignment.id}`],
      [organizer, `/organizer/competitions/${competition.id}/review/${submission.id}`],
    ] as const) {
      const session = await createSession(db, {
        userId: user.id,
        systemRole: user.systemRole,
        now: new Date(),
        userAgent: "Playwright review-files",
      });
      if (!session) throw new Error("Không tạo được phiên cho E2E");
      const context = await browser.newContext({ baseURL });
      await context.addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);
      const page = await context.newPage();
      // Kho tệp không có trong môi trường E2E; quyền tải của API-38 có test tích hợp riêng.
      let isStorageDown = true;
      await page.route(`**/api/v1/submissions/${submission.id}/files/${file.id}`, (route) =>
        isStorageDown
          ? route.fulfill({
              status: 503,
              json: {
                statusCode: 503,
                errorCode: "SERVICE_NOT_READY",
                message: "Kho tệp đang bận.",
                hint: "Thử lại sau ít phút.",
              },
            })
          : route.fulfill({
              contentType: "application/pdf",
              headers: {
                "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(FILE_NAME)}`,
              },
              body: FILE_BODY,
            }),
      );
      await page.goto(path);
      const button = page.getByRole("button", { name: `Tải xuống ${FILE_NAME}` });
      await expect(page.getByText("2.0 KB")).toBeVisible();
      await button.click();
      await expect(page.getByText(/Kho tệp đang bận/)).toBeVisible();

      isStorageDown = false;
      const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
      expect(download.suggestedFilename()).toBe(FILE_NAME);
      expect(await readFile(await download.path(), "utf8")).toBe(FILE_BODY);
      await expect(page.getByText(/Kho tệp đang bận/)).toHaveCount(0);

      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      if (info.project.name === "chromium-desktop") await expectNoWcagViolations(page, info);
      await context.close();
    }
  } finally {
    await db.$disconnect();
  }
});
