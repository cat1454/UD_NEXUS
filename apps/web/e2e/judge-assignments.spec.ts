import { randomUUID } from "node:crypto";
import path from "node:path";

import { expect, test } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

const EVIDENCE_DIR = path.resolve(process.cwd(), "../../docs/project/evidence");

test("SC-32 lọc cuộc thi/vòng/trạng thái, cảnh báo QT8, trống và mở bố cục chấm 60/40", async ({
  page,
  baseURL,
}, info) => {
  test.skip(info.project.name === "chromium-tablet-touch", "T-186 kiểm tra desktop và mobile");
  const url = process.env.DATABASE_URL;
  if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");
  const db = createPrismaClient(url);
  const now = new Date();
  const competitionIds: string[] = [];
  let judgeId: string | null = null;
  let emptyJudgeId: string | null = null;
  let organizerId: string | null = null;
  let unitId: string | null = null;

  try {
    const factories = createTestFactories(db);
    const organizer = await factories.user({ systemRole: "STAFF" });
    const judge = await factories.user({ systemRole: "STAFF" });
    const emptyJudge = await factories.user({ systemRole: "STAFF" });
    organizerId = organizer.id;
    judgeId = judge.id;
    emptyJudgeId = emptyJudge.id;

    const unit = await factories.organizerUnit({ contactUserId: organizer.id });
    unitId = unit.id;
    await db.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: organizer.id, role: "LEAD" },
    });

    const competitionA = await factories.competition({
      organizerUnitId: unit.id,
      createdById: organizer.id,
      slug: `sc32-a-${randomUUID()}`,
      title: "Cuộc thi Đổi mới sáng tạo UDN 2026",
      status: "JUDGING",
    });
    const competitionB = await factories.competition({
      organizerUnitId: unit.id,
      createdById: organizer.id,
      slug: `sc32-b-${randomUUID()}`,
      title: "Cuộc thi Khởi nghiệp Xanh 2026",
      status: "JUDGING",
    });
    competitionIds.push(competitionA.id, competitionB.id);

    for (const competition of [competitionA, competitionB]) {
      for (const targetJudge of [judge, emptyJudge]) {
        await db.invitation.create({
          data: {
            kind: "JUDGE",
            competitionId: competition.id,
            email: targetJudge.email,
            tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
            createdAt: now,
            status: "ACCEPTED",
            invitedById: organizer.id,
            acceptedById: targetJudge.id,
            acceptedAt: now,
            coiDeclaredAt: now,
            expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
          },
        });
      }
    }

    const roundSoon = await db.round.create({
      data: {
        competitionId: competitionA.id,
        seq: 1,
        name: "Vòng Sơ khảo",
        status: "JUDGING",
        opensAt: new Date(now.getTime() - 3600_000),
        submissionDeadline: new Date(now.getTime() - 1800_000),
        judgingDeadline: new Date(now.getTime() + 12 * 3600_000),
      },
    });
    const roundLater = await db.round.create({
      data: {
        competitionId: competitionA.id,
        seq: 2,
        name: "Vòng Chung kết",
        status: "JUDGING",
        opensAt: new Date(now.getTime() - 3600_000),
        submissionDeadline: new Date(now.getTime() - 1800_000),
        judgingDeadline: new Date(now.getTime() + 5 * 24 * 3600_000),
      },
    });
    const roundCompB = await db.round.create({
      data: {
        competitionId: competitionB.id,
        seq: 1,
        name: "Vòng Bán kết",
        status: "JUDGING",
        opensAt: new Date(now.getTime() - 3600_000),
        submissionDeadline: new Date(now.getTime() - 1800_000),
        judgingDeadline: new Date(now.getTime() + 3 * 24 * 3600_000),
      },
    });

    const criteriaByComp = new Map<string, { id: string }[]>();
    for (const competition of [competitionA, competitionB]) {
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
      criteriaByComp.set(competition.id, criteria);
    }

    const createAssignedSubmission = async (opts: {
      competitionId: string;
      teamName: string;
      roundId: string;
      assignmentStatus: "ASSIGNED" | "IN_PROGRESS" | "LOCKED";
      linkCheckStatus: "PUBLIC_OK" | "PRIVATE";
      submissionStatus?: "UNDER_REVIEW" | "LINK_FIX_REQUIRED";
      lockedScore?: boolean;
    }) => {
      const team = await db.team.create({
        data: { competitionId: opts.competitionId, name: opts.teamName, source: "DIRECT" },
      });
      const link = {
        linkId: randomUUID(),
        fieldKey: "drive",
        url: "https://drive.google.com/file/d/mock-id/view",
      };
      const submission = await db.submission.create({
        data: {
          teamId: team.id,
          roundId: opts.roundId,
          status: opts.submissionStatus ?? "UNDER_REVIEW",
          submittedVersionNo: 1,
          submittedAt: now,
          officialLinkCheck: {
            version: 1,
            links: [
              {
                ...link,
                checkStatus: opts.linkCheckStatus,
                failureReason:
                  opts.linkCheckStatus === "PRIVATE"
                    ? "Liên kết yêu cầu đăng nhập Google Drive."
                    : null,
                checkedAt: now.toISOString(),
              },
            ],
          },
        },
      });
      await db.submissionVersion.create({
        data: {
          submissionId: submission.id,
          versionNo: 1,
          source: "OFFICIAL",
          createdById: organizer.id,
          content: {
            fields: { abstract: `Tóm tắt bài dự thi của ${opts.teamName}.` },
            linksSnapshot: [link],
            filesSnapshot: [],
          },
        },
      });
      const assignment = await db.judgeAssignment.create({
        data: {
          competitionId: opts.competitionId,
          roundId: opts.roundId,
          submissionId: submission.id,
          judgeId: judge.id,
          assignedById: organizer.id,
          status: opts.assignmentStatus,
          dueAt: new Date(now.getTime() + 24 * 3600_000),
        },
      });
      if (opts.lockedScore) {
        const criteria = criteriaByComp.get(opts.competitionId) ?? [];
        const score = await db.score.create({
          data: {
            assignmentId: assignment.id,
            submissionId: submission.id,
            status: "LOCKED",
            average: "8.50",
            comment: "Bài làm tốt.",
            lockedAt: now,
          },
        });
        await db.scoreItem.createMany({
          data: criteria.map((criterion) => ({
            scoreId: score.id,
            criterionId: criterion.id,
            value: "8.5",
            comment: null,
          })),
        });
      }
      return assignment;
    };

    await createAssignedSubmission({
      competitionId: competitionA.id,
      teamName: "Đội Bách Khoa AI",
      roundId: roundSoon.id,
      assignmentStatus: "ASSIGNED",
      linkCheckStatus: "PRIVATE",
      submissionStatus: "LINK_FIX_REQUIRED",
    });
    const openableAssignment = await createAssignedSubmission({
      competitionId: competitionA.id,
      teamName: "Đội Kinh Tế Xanh",
      roundId: roundSoon.id,
      assignmentStatus: "IN_PROGRESS",
      linkCheckStatus: "PUBLIC_OK",
    });
    await createAssignedSubmission({
      competitionId: competitionA.id,
      teamName: "Đội Sư Phạm Số",
      roundId: roundLater.id,
      assignmentStatus: "LOCKED",
      linkCheckStatus: "PUBLIC_OK",
      lockedScore: true,
    });
    await createAssignedSubmission({
      competitionId: competitionB.id,
      teamName: "Đội Ngoại Ngữ Xanh",
      roundId: roundCompB.id,
      assignmentStatus: "ASSIGNED",
      linkCheckStatus: "PUBLIC_OK",
    });

    const session = await createSession(db, {
      userId: judge.id,
      systemRole: judge.systemRole,
      now,
      userAgent: "Playwright T-186",
    });
    if (!session) throw new Error("Không tạo được phiên Giám khảo cho E2E");
    await page.context().addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);

    await page.goto("/judge/assignments");
    await expect(page.getByRole("heading", { name: "Bài dự thi được phân công" })).toBeVisible();

    const isMobile = (page.viewportSize()?.width ?? 1280) < 768;
    const listRegion = isMobile
      ? page.locator('section[aria-label="Danh sách bài dự thi được phân công cho Giám khảo"] ul')
      : page.getByRole("table");

    await expect(listRegion.getByText("Đội Bách Khoa AI")).toBeVisible();
    await expect(listRegion.getByText("Đội Kinh Tế Xanh")).toBeVisible();
    await expect(listRegion.getByText("Đội Sư Phạm Số")).toBeVisible();
    await expect(listRegion.getByText("Đội Ngoại Ngữ Xanh")).toBeVisible();
    await expect(listRegion.getByText("Cần kiểm tra đường dẫn")).toBeVisible();

    await expectNoWcagViolations(page, info);

    if (isMobile) {
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "t-186-sc32-mobile-375.png"),
        fullPage: true,
      });
      return;
    }

    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "t-186-sc32-desktop-1280.png"),
      fullPage: true,
    });

    // Filter by competition
    await page.getByLabel("Cuộc thi").selectOption(competitionB.id);
    await expect(page).toHaveURL(new RegExp(`competitionId=${competitionB.id}`));
    await expect(listRegion.getByText("Đội Ngoại Ngữ Xanh")).toBeVisible();
    await expect(listRegion.getByText("Đội Bách Khoa AI")).toHaveCount(0);

    // Clear filters and filter by status ASSIGNED
    await page.getByRole("button", { name: "Xóa bộ lọc" }).click();
    await expect(page.getByLabel("Cuộc thi")).toHaveValue("");
    await page
      .getByRole("group", { name: "Trạng thái chấm" })
      .getByRole("button", { name: /^Cần chấm/ })
      .click();
    await expect(page).toHaveURL(/status=ASSIGNED/);
    await expect(listRegion.getByText("Đội Bách Khoa AI")).toBeVisible();
    await expect(listRegion.getByText("Đội Ngoại Ngữ Xanh")).toBeVisible();
    await expect(listRegion.getByText("Đội Sư Phạm Số")).toHaveCount(0);

    // Clear filters and filter by round
    await page.getByRole("button", { name: "Xóa bộ lọc" }).click();
    await expect(
      page.getByRole("group", { name: "Trạng thái chấm" }).getByRole("button", { name: /^Tất cả/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.getByLabel("Vòng thi").selectOption(roundLater.id);
    await expect(page).toHaveURL(new RegExp(`roundId=${roundLater.id}`));
    await expect(listRegion.getByText("Đội Sư Phạm Số")).toBeVisible();
    await expect(listRegion.getByText("Đội Bách Khoa AI")).toHaveCount(0);

    // Clear filters and open UNDER_REVIEW assignment into 60/40 workspace
    await page.getByRole("button", { name: "Xóa bộ lọc" }).click();
    await expect(page.getByLabel("Vòng thi")).toHaveValue("");
    await expect(listRegion.getByText("Đội Kinh Tế Xanh")).toBeVisible();
    await listRegion.locator(`a[href="/judge/assignments/${openableAssignment.id}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/judge/assignments/${openableAssignment.id}`));
    await expect(page.getByRole("heading", { level: 1, name: "Bài dự thi" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Phiếu chấm điểm", exact: true })).toBeVisible();

    // Empty state for judge without assignments
    const emptySession = await createSession(db, {
      userId: emptyJudge.id,
      systemRole: emptyJudge.systemRole,
      now,
      userAgent: "Playwright T-186 Empty",
    });
    if (!emptySession) throw new Error("Không tạo được phiên Giám khảo trống cho E2E");
    await page
      .context()
      .addCookies([{ name: SESSION_COOKIE, value: emptySession.token, url: baseURL }]);
    await page.goto("/judge/assignments");
    await expect(page.getByRole("heading", { name: "Chưa có bài được phân công" })).toBeVisible();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "t-186-sc32-empty-1280.png"),
      fullPage: true,
    });
  } finally {
    for (const competitionId of competitionIds) {
      await db.competition.delete({ where: { id: competitionId } }).catch(() => {});
    }
    if (unitId) {
      await db.organizerUnit.delete({ where: { id: unitId } }).catch(() => {});
    }
    const userIds = [organizerId, judgeId, emptyJudgeId].filter((id): id is string => id !== null);
    if (userIds.length > 0) {
      await db.authSession.deleteMany({ where: { userId: { in: userIds } } }).catch(() => {});
      await db.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});
    }
    await db.$disconnect();
  }
});

test("SC-32 lấy đủ facet qua nhiều trang: 100 bài đầu A, bài 101 thuộc B chọn được từ trang đầu", async ({
  page,
  baseURL,
}, info) => {
  test.skip(info.project.name !== "chromium-desktop", "Chỉ kiểm tra kịch bản 101 bài ở desktop");
  const url = process.env.DATABASE_URL;
  if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");
  const db = createPrismaClient(url);
  const now = new Date();
  let competitionId: string | null = null;
  let judgeId: string | null = null;
  let organizerId: string | null = null;
  let unitId: string | null = null;

  try {
    const factories = createTestFactories(db);
    const organizer = await factories.user({ systemRole: "STAFF" });
    const judge = await factories.user({ systemRole: "STAFF" });
    organizerId = organizer.id;
    judgeId = judge.id;
    const unit = await factories.organizerUnit({ contactUserId: organizer.id });
    unitId = unit.id;
    await db.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: organizer.id, role: "LEAD" },
    });
    const competition = await factories.competition({
      organizerUnitId: unit.id,
      createdById: organizer.id,
      slug: `sc32-101-${randomUUID()}`,
      status: "JUDGING",
    });
    competitionId = competition.id;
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
        expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    const compAId = "11111111-1111-4111-8111-111111111111";
    const roundAId = "22222222-2222-4222-8222-222222222222";
    const compBId = "33333333-3333-4333-8333-333333333333";
    const roundBId = "44444444-4444-4444-8444-444444444444";

    const allItems = [
      ...Array.from({ length: 100 }, (_, index) => ({
        assignmentId: randomUUID(),
        competitionId: compAId,
        competitionName: "Cuộc thi A",
        roundId: roundAId,
        roundName: "Vòng Sơ khảo A",
        submissionId: randomUUID(),
        teamName: `Đội A-${String(index + 1).padStart(3, "0")}`,
        assignmentStatus: "ASSIGNED",
        scoreStatus: null,
        judgingDeadlineAt: new Date(now.getTime() + 3 * 24 * 3600_000).toISOString(),
        linkWarning: false,
      })),
      {
        assignmentId: randomUUID(),
        competitionId: compBId,
        competitionName: "Cuộc thi B (bài 101)",
        roundId: roundBId,
        roundName: "Vòng Chung kết B",
        submissionId: randomUUID(),
        teamName: "Đội B-101",
        assignmentStatus: "IN_PROGRESS",
        scoreStatus: "DRAFT",
        judgingDeadlineAt: new Date(now.getTime() + 5 * 24 * 3600_000).toISOString(),
        linkWarning: false,
      },
    ];

    await page.route("**/api/v1/judge/assignments*", async (route) => {
      const reqUrl = new URL(route.request().url());
      if (reqUrl.pathname !== "/api/v1/judge/assignments") {
        await route.continue();
        return;
      }
      const reqComp = reqUrl.searchParams.get("competitionId");
      const reqRound = reqUrl.searchParams.get("roundId");
      const reqStatus = reqUrl.searchParams.get("status");
      const reqPage = Number(reqUrl.searchParams.get("page") ?? "1");
      const reqSize = Number(reqUrl.searchParams.get("size") ?? "20");
      const matched = allItems.filter(
        (item) =>
          (!reqComp || item.competitionId === reqComp) &&
          (!reqRound || item.roundId === reqRound) &&
          (!reqStatus || item.assignmentStatus === reqStatus),
      );
      const start = (reqPage - 1) * reqSize;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: matched.slice(start, start + reqSize),
          meta: {
            page: reqPage,
            size: reqSize,
            total: matched.length,
            totalPages: matched.length === 0 ? 0 : Math.ceil(matched.length / reqSize),
          },
        }),
      });
    });

    const session = await createSession(db, {
      userId: judge.id,
      systemRole: judge.systemRole,
      now,
      userAgent: "Playwright T-186 101 facets",
    });
    if (!session) throw new Error("Không tạo được phiên Giám khảo cho E2E 101 bài");
    await page.context().addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);

    await page.goto("/judge/assignments");
    const table = page.getByRole("table");
    await expect(table.getByText("Đội A-001")).toBeVisible();
    // Cuộn giữa bảng dài vẫn thấy tên cột, ngay dưới thanh trên.
    await page.evaluate(() => window.scrollTo(0, 700));
    const bannerBox = (await page.getByRole("banner").boundingBox())!;
    await expect
      .poll(async () => (await table.locator("thead").boundingBox())!.y)
      .toBeGreaterThanOrEqual(bannerBox.y + bannerBox.height - 2);
    await expect(table.getByRole("columnheader", { name: "Đội dự thi" })).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, 0));

    const compSelect = page.getByLabel("Cuộc thi");
    const roundSelect = page.getByLabel("Vòng thi");
    await expect(compSelect.locator(`option[value="${compBId}"]`)).toHaveText(
      "Cuộc thi B (bài 101)",
    );
    await expect(roundSelect.locator(`option[value="${roundBId}"]`)).toContainText(
      "Vòng Chung kết B",
    );

    await compSelect.selectOption(compBId);
    await expect(page).toHaveURL(new RegExp(`competitionId=${compBId}`));

    await expect(roundSelect.locator(`option[value="${roundBId}"]`)).toHaveText("Vòng Chung kết B");
    await roundSelect.selectOption(roundBId);
    await expect(page).toHaveURL(new RegExp(`roundId=${roundBId}`));
    await expect(table.getByText("Đội B-101")).toBeVisible();
    await expect(table.getByText("Đội A-001")).toHaveCount(0);

    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "t-186-sc32-101-facets-1280.png"),
      fullPage: true,
    });
  } finally {
    if (competitionId) {
      await db.competition.delete({ where: { id: competitionId } }).catch(() => {});
    }
    if (unitId) {
      await db.organizerUnit.delete({ where: { id: unitId } }).catch(() => {});
    }
    const userIds = [organizerId, judgeId].filter((id): id is string => id !== null);
    if (userIds.length > 0) {
      await db.authSession.deleteMany({ where: { userId: { in: userIds } } }).catch(() => {});
      await db.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});
    }
    await db.$disconnect();
  }
});
