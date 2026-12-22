import { randomUUID } from "node:crypto";

import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, hashToken, SESSION_COOKIE } from "../lib/auth/session";

// E2E luồng lõi (T-081): đăng nhập giả lập → lập đội → soạn và nộp bài → khai COI, phân công →
// chấm và khóa điểm → công bố → xem kết quả Lớp 1 (công khai) và Lớp 2 (riêng của đội).
// Không dùng `page.route` giả lập API; chạy thẳng với PostgreSQL thử nghiệm (`E2E_TEST_DB=1`)
// và đăng nhập giả lập (`DEV_LOGIN_ENABLED=true`, tài khoản mẫu `SEED_DEMO_ACCOUNTS=true`).
//
// Lưu ý thiết kế đăng nhập: giao diện `/login` chỉ có nút Google OIDC (không có ô mật khẩu hay nút
// dev-login, xem `login.spec.ts` và ADR-13/T-014). Vì vậy test vẫn mở `/login` để kiểm tra trang
// hiển thị đúng rồi gọi `POST /api/v1/auth/dev-login` (đúng hợp đồng đăng nhập giả lập của dự án)
// trên từng browser context độc lập.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

const CRITERIA_NAMES = ["Tính khả thi", "Đổi mới sáng tạo", "Tác động xã hội"] as const;
const FORBIDDEN_LAYER1_KEYS = new Set([
  "score",
  "averageScore",
  "totalScore",
  "rank",
  "internalRank",
  "councilComment",
  "tieBreakNote",
]);

function screenshotPath(info: TestInfo, filename: string): string {
  return info.outputPath(filename);
}

function collectObjectKeys(value: unknown, out: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectObjectKeys(item, out);
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      out.add(key);
      collectObjectKeys(nested, out);
    }
  }
}

function extractSessionTokenHash(setCookieHeader: string | undefined): string | null {
  if (!setCookieHeader) return null;
  const match = new RegExp(`(?:^|,\\s*)${SESSION_COOKIE}=([^;]+)`).exec(setCookieHeader);
  const token = match?.[1];
  return token ? hashToken(decodeURIComponent(token)) : null;
}

async function devLogin(
  request: APIRequestContext,
  baseURL: string,
  account: string,
  createdTokenHashes: string[],
) {
  const response = await request.post(`${baseURL}/api/v1/auth/dev-login`, {
    data: { account },
    headers: { origin: baseURL },
  });
  expect(
    response.ok(),
    `dev-login (${account}) phải thành công: ${response.status()} ${await response.text()}`,
  ).toBe(true);
  const tokenHash = extractSessionTokenHash(response.headers()["set-cookie"]);
  if (tokenHash) createdTokenHashes.push(tokenHash);
  const body = (await response.json()) as { userId: string; systemRole: string };
  expect(body.userId).toBeTruthy();
  return body;
}

async function scoreAndLockThroughUi(
  page: Page,
  assignmentId: string,
  scoreLabel: string,
  commentText: string,
) {
  await page.goto(`/judge/assignments/${assignmentId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Bài dự thi" })).toBeVisible();

  for (const criterionName of CRITERIA_NAMES) {
    await page
      .getByRole("group", { name: `Điểm cho ${criterionName}` })
      .getByRole("button", { name: scoreLabel })
      .click();
  }

  const sheet = page.getByRole("region", { name: "Phiếu chấm điểm", exact: true });
  await sheet.getByLabel("Nhận xét chung").fill(commentText);
  await sheet.getByRole("button", { name: "Lưu điểm nháp" }).click();
  await expect(sheet.getByRole("status")).toContainText("Bản nháp điểm đã được lưu");

  await sheet.getByRole("button", { name: "Nộp và khóa điểm" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Khóa bảng điểm" }).click();
  await expect(page.getByText("Đã khóa", { exact: true })).toBeVisible();

  await expect(sheet.getByRole("button", { name: "Lưu điểm nháp" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await expect(sheet.getByLabel("Nhận xét chung")).toBeDisabled();
}

test("T-081 luồng lõi: đăng nhập → lập đội → nộp bài → khai COI & phân công → chấm & khóa → công bố → Lớp 1 & Lớp 2", async ({
  browser,
  baseURL,
}, info) => {
  test.skip(
    info.project.name !== "chromium-desktop",
    "T-081 chạy một lượt đầy đủ trên desktop và kiểm tra Lớp 2 thêm ở viewport mobile 375×812",
  );
  test.setTimeout(120_000);

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl || !baseURL) {
    throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E T-081");
  }

  const db = createPrismaClient(dbUrl);
  const factories = createTestFactories(db);
  const runId = randomUUID().slice(0, 8);
  const now = new Date();
  const teamName = `Đội Lõi ${runId}`;
  const competitionTitle = `Cuộc thi Luồng lõi E2E ${runId}`;
  const competitionSlug = `core-flow-${runId}`;
  const solutionTitle = `Giải pháp Lõi ${runId}`;
  const impactText = "Thử nghiệm tại các trường thành viên ĐHĐN trong học kỳ tới.";
  const awardTitle = "Giải Nhất";
  const publicSummary = "Nền tảng kết nối sinh viên liên trường ĐHĐN.";
  const councilComment = "Sản phẩm hoàn thiện, có tính khả thi và trình bày thuyết phục.";

  let unitId: string | null = null;
  let competitionId: string | null = null;
  let judge2Id: string | null = null;
  const createdTokenHashes: string[] = [];
  const contexts: BrowserContext[] = [];

  try {
    // 1. Lấy các tài khoản mẫu đã seed (SEED_DEMO_ACCOUNTS=true)
    const demoUsers = await db.user.findMany({
      where: {
        authProvider: "GOOGLE",
        providerSubject: { in: ["seed:btc", "seed:giam-khao", "seed:sv-dut", "seed:sv-vku"] },
      },
      select: { id: true, email: true, fullName: true, providerSubject: true },
    });
    const byKey = new Map(demoUsers.map((u) => [u.providerSubject.slice("seed:".length), u]));
    const btcUser = byKey.get("btc");
    const primaryJudge = byKey.get("giam-khao");
    const leaderUser = byKey.get("sv-dut");
    const memberUser = byKey.get("sv-vku");
    if (!btcUser || !primaryJudge || !leaderUser || !memberUser) {
      throw new Error(
        "Thiếu tài khoản mẫu (btc, giam-khao, sv-dut, sv-vku). Hãy chạy db:seed với SEED_DEMO_ACCOUNTS=true.",
      );
    }

    // Giám khảo thứ hai đáp ứng quy tắc tối thiểu 2 giám khảo/bài (MIN_JUDGES_PER_SUBMISSION = 2)
    const judge2 = await factories.user({
      systemRole: "STAFF",
      verificationStatus: "MANUALLY_VERIFIED",
      fullName: `Giám khảo Phụ ${runId}`,
    });
    judge2Id = judge2.id;

    // Tạo đơn vị tổ chức, cuộc thi, vòng thi, tiêu chí rubric và lời mời giám khảo riêng cho ca test
    const unit = await factories.organizerUnit({
      contactUserId: btcUser.id,
      name: `Đơn vị E2E ${runId}`,
    });
    unitId = unit.id;
    await db.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: btcUser.id, role: "LEAD" },
    });

    const competition = await factories.competition({
      organizerUnitId: unit.id,
      createdById: btcUser.id,
      slug: competitionSlug,
      title: competitionTitle,
      status: "PUBLISHED",
      minTeamSize: 2,
      maxTeamSize: 5,
      minUniversities: 2,
      registrationDeadline: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    });
    competitionId = competition.id;

    const round = await db.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng Chung kết",
        status: "OPEN",
        opensAt: new Date(now.getTime() - 60 * 60 * 1000),
        submissionDeadline: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000),
        judgingDeadline: new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000),
      },
    });

    await Promise.all(
      CRITERIA_NAMES.map((name, index) =>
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

    // Giám khảo chính chưa khai COI (coiDeclaredAt: null) để test bước khai COI qua UI
    await db.invitation.create({
      data: {
        kind: "JUDGE",
        competitionId: competition.id,
        email: primaryJudge.email,
        tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
        status: "ACCEPTED",
        invitedById: btcUser.id,
        acceptedById: primaryJudge.id,
        acceptedAt: now,
        coiDeclaredAt: null,
        expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      },
    });
    // Giám khảo phụ đã sẵn sàng nhận phân công
    await db.invitation.create({
      data: {
        kind: "JUDGE",
        competitionId: competition.id,
        email: judge2.email,
        tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
        status: "ACCEPTED",
        invitedById: btcUser.id,
        acceptedById: judge2.id,
        acceptedAt: now,
        coiDeclaredAt: now,
        expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    // 2. Đăng nhập giả lập (DEV_LOGIN_ENABLED=true) trên từng context độc lập theo vai trò
    const btcCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const leaderCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const memberCtx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const judgeCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const judge2Ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const guestCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const leaderMobileCtx = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    contexts.push(btcCtx, leaderCtx, memberCtx, judgeCtx, judge2Ctx, guestCtx, leaderMobileCtx);

    // Kiểm tra trang /login hiển thị đúng hợp đồng Google OIDC (không có form mật khẩu)
    const leaderPage = await leaderCtx.newPage();
    await leaderPage.goto("/login");
    await expect(
      leaderPage.getByRole("heading", { level: 1, name: "Đăng nhập vào UD_NEXUS" }),
    ).toBeVisible();
    await expect(leaderPage.getByRole("button", { name: "Đăng nhập với Google" })).toBeVisible();

    await devLogin(btcCtx.request, baseURL, "btc", createdTokenHashes);
    await devLogin(leaderCtx.request, baseURL, "sv-dut", createdTokenHashes);
    await devLogin(memberCtx.request, baseURL, "sv-vku", createdTokenHashes);
    await devLogin(judgeCtx.request, baseURL, "giam-khao", createdTokenHashes);
    await devLogin(leaderMobileCtx.request, baseURL, "sv-dut", createdTokenHashes);

    const judge2Session = await createSession(db, {
      userId: judge2.id,
      systemRole: judge2.systemRole,
      now,
      userAgent: "Playwright T-081 Judge 2",
    });
    createdTokenHashes.push(hashToken(judge2Session.token));
    await judge2Ctx.addCookies([
      { name: SESSION_COOKIE, value: judge2Session.token, url: baseURL },
    ]);

    // 3. Lập đội: Đội trưởng (sv-dut) tạo đội qua UI; thành viên (sv-vku) gia nhập bằng mã mời qua UI
    await leaderPage.goto(`/teams/new?competitionId=${competition.id}`);
    await expect(leaderPage.getByRole("heading", { level: 1 })).toBeVisible();
    await leaderPage.getByLabel(/Tên đội/i).fill(teamName);
    await leaderPage.getByRole("button", { name: /Tạo đội/i }).click();

    await expect(leaderPage).toHaveURL(/\/teams\/[0-9a-f-]+\?created=1/);
    const createdTeamId = /\/teams\/([0-9a-f-]+)/.exec(leaderPage.url())?.[1];
    if (!createdTeamId) throw new Error(`Không lấy được teamId từ URL: ${leaderPage.url()}`);

    // Lấy mã mời 6 ký tự hiển thị trên trang đội mới tạo
    const inviteCodeEl = leaderPage.getByTestId("team-invite-code");
    await expect(inviteCodeEl).toBeVisible();
    const inviteCode = (await inviteCodeEl.innerText()).trim();
    expect(inviteCode.length).toBeGreaterThanOrEqual(6);

    const memberPage = await memberCtx.newPage();
    await memberPage.goto("/teams/join");
    await memberPage.getByLabel(/Mã mời 6 ký tự/i).fill(inviteCode);
    await memberPage.getByRole("button", { name: "Gia nhập đội", exact: true }).click();
    await expect(memberPage).toHaveURL(new RegExp(`/teams/${createdTeamId}`));

    // Kiểm tra trạng thái đội đã đủ điều kiện liên trường (DUT + VKU)
    await expect
      .poll(async () => (await db.team.findUnique({ where: { id: createdTeamId } }))?.status)
      .toBe("ELIGIBLE");

    // 4. Soạn và nộp bài qua UI
    await leaderPage.goto(`/teams/${createdTeamId}/submissions/${round.id}`);
    await expect(leaderPage.getByLabel("Tên đề tài / giải pháp")).toBeVisible();
    await leaderPage.getByLabel("Tên đề tài / giải pháp").fill(solutionTitle);
    await leaderPage.getByLabel("Tóm tắt hồ sơ").fill(publicSummary);
    await leaderPage
      .getByLabel("Vấn đề & bối cảnh thực tế")
      .fill("Sinh viên khó tìm đồng đội liên trường khi tham gia cuộc thi học thuật.");
    await leaderPage
      .getByLabel("Giải pháp đề xuất & phương pháp thực hiện")
      .fill("Xây dựng nền tảng ghép đội thông minh, quản lý bài nộp và chấm điểm minh bạch.");
    await leaderPage.getByLabel("Tác động, tính khả thi & kế hoạch triển khai").fill(impactText);

    // Chờ nội dung cuối cùng của bản nháp được tự lưu đầy đủ vào DB, rồi gắn 1 tệp PDF đã quét sạch
    // (scanStatus: "CLEAN") để preflight đạt mà không phụ thuộc mạng Internet ra Google Drive/GitHub trong CI.
    let draftSubId: string | null = null;
    await expect
      .poll(async () => {
        const sub = await db.submission.findUnique({
          where: { teamId_roundId: { teamId: createdTeamId, roundId: round.id } },
          select: { id: true, currentVersionNo: true },
        });
        if (!sub || sub.currentVersionNo < 1) return false;
        const version = await db.submissionVersion.findUnique({
          where: {
            submissionId_versionNo: { submissionId: sub.id, versionNo: sub.currentVersionNo },
          },
          select: { content: true },
        });
        const fields = (version?.content as { fields?: Record<string, unknown> } | null)?.fields;
        if (
          fields?.solutionTitle === solutionTitle &&
          fields?.impactAndFeasibility === impactText
        ) {
          draftSubId = sub.id;
          return true;
        }
        return false;
      })
      .toBe(true);
    if (!draftSubId) throw new Error("Bản nháp bài dự thi chưa lưu đầy đủ trong DB");

    await db.submissionFile.create({
      data: {
        submissionId: draftSubId,
        storageKey: `e2e/core-flow/${runId}/proposal.pdf`,
        originalName: "de-xuat-du-thi.pdf",
        mimeType: "application/pdf",
        sizeBytes: BigInt(1024),
        sha256: "a".repeat(64),
        scanStatus: "CLEAN",
        uploadedById: leaderUser.id,
      },
    });

    await leaderPage.getByRole("tab", { name: /Kiểm tra & Nộp bài/ }).click();
    await leaderPage.getByRole("button", { name: "Chạy kiểm tra tiền nộp" }).click();
    const submitBtn = leaderPage.getByRole("button", { name: "Nộp bài chính thức" });
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();

    const confirmSubmitDialog = leaderPage.getByRole("dialog");
    await expect(confirmSubmitDialog).toBeVisible();
    await confirmSubmitDialog.getByRole("button", { name: "Nộp hồ sơ chính thức" }).click();

    let resolvedSubmissionId: string | null = null;
    await expect
      .poll(async () => {
        const sub = await db.submission.findUnique({
          where: { teamId_roundId: { teamId: createdTeamId, roundId: round.id } },
          select: { id: true, status: true },
        });
        if (sub) resolvedSubmissionId = sub.id;
        return sub?.status;
      })
      .toBe("SUBMITTED");
    if (!resolvedSubmissionId) throw new Error("Không tìm thấy submission sau khi nộp bài");
    const submittedId: string = resolvedSubmissionId;

    // Kiểm tra bản nộp chính thức giữ đúng nội dung đã soạn
    const submitted = await db.submission.findUniqueOrThrow({
      where: { id: submittedId },
      select: { submittedVersionNo: true },
    });
    if (submitted.submittedVersionNo === null) {
      throw new Error("Submission chưa có submittedVersionNo sau khi nộp bài");
    }
    const officialVersion = await db.submissionVersion.findUniqueOrThrow({
      where: {
        submissionId_versionNo: {
          submissionId: submittedId,
          versionNo: submitted.submittedVersionNo,
        },
      },
      select: { content: true },
    });
    const officialFields = (officialVersion.content as { fields?: Record<string, unknown> } | null)
      ?.fields;
    expect(officialFields?.solutionTitle).toBe(solutionTitle);
    expect(officialFields?.impactAndFeasibility).toBe(impactText);

    // Đóng vòng nộp bài để chuyển sang giai đoạn chấm (kèm officialLinkCheck khớp phiên bản đã nộp
    // tương đương bước kiểm tra đường dẫn công khai khi chốt bài trước khi phân công giám khảo).
    await db.round.update({
      where: { id: round.id },
      data: { status: "CLOSED", submissionDeadline: new Date(Date.now() - 60 * 1000) },
    });
    await db.submission.update({
      where: { id: submittedId },
      data: {
        status: "UNDER_REVIEW",
        officialLinkCheck: { version: submitted.submittedVersionNo, links: [] },
      },
    });

    // 5. Giám khảo chính (giam-khao) khai báo không có xung đột lợi ích (COI) qua UI
    const judgePage = await judgeCtx.newPage();
    await judgePage.goto("/judge/conflicts");
    const competitionPicker = judgePage.getByRole("region", { name: "Chọn cuộc thi" });
    await expect(competitionPicker).toBeVisible();
    await competitionPicker.getByRole("button", { name: new RegExp(competitionTitle) }).click();
    await judgePage.getByRole("button", { name: "Xác nhận không có xung đột" }).click();
    await expect(judgePage.getByRole("dialog")).toBeVisible();
    await judgePage.getByRole("dialog").getByRole("button", { name: "Đồng ý xác nhận" }).click();
    await expect(
      judgePage.getByRole("status").filter({ hasText: "Đã xác nhận không có xung đột" }),
    ).toBeVisible();

    // 6. BTC phân công cả 2 giám khảo qua UI (/organizer/competitions/[id]/judges)
    const btcPage = await btcCtx.newPage();
    await btcPage.goto(`/organizer/competitions/${competition.id}/judges`);
    await expect(btcPage.getByRole("heading", { level: 1, name: "Hội đồng chấm" })).toBeVisible();
    await expect(btcPage.getByText(teamName)).toBeVisible();

    for (const judgeName of [primaryJudge.fullName, judge2.fullName]) {
      const checkbox = btcPage.getByRole("checkbox", {
        name: new RegExp(`${judgeName}.*${teamName}`),
      });
      await expect(checkbox).toBeVisible();
      await checkbox.check();
      await expect(checkbox).toBeChecked();
    }
    await btcPage.getByRole("button", { name: "Thêm phân công (2)" }).click();

    await expect
      .poll(async () =>
        db.judgeAssignment.count({
          where: { submissionId: submittedId, status: "ASSIGNED" },
        }),
      )
      .toBe(2);

    // Mở vòng chấm điểm (JUDGING) sau khi đã đủ tối thiểu 2 giám khảo hợp lệ
    await db.round.update({ where: { id: round.id }, data: { status: "JUDGING" } });
    await db.competition.update({ where: { id: competition.id }, data: { status: "JUDGING" } });

    const assignments = await db.judgeAssignment.findMany({
      where: { submissionId: submittedId, status: "ASSIGNED" },
      select: { id: true, judgeId: true },
    });
    const assignment1 = assignments.find((a) => a.judgeId === primaryJudge.id);
    const assignment2 = assignments.find((a) => a.judgeId === judge2.id);
    if (!assignment1 || !assignment2) {
      throw new Error("Không tìm thấy đủ 2 phân công giám khảo sau khi gán qua UI");
    }

    // 7. Hai giám khảo chấm và khóa điểm qua UI
    await scoreAndLockThroughUi(judgePage, assignment1.id, "Điểm 9", "Giải pháp tốt, khả thi cao.");
    const judge2Page = await judge2Ctx.newPage();
    await scoreAndLockThroughUi(judge2Page, assignment2.id, "Điểm 8", "Ý tưởng rõ ràng, đội mạnh.");

    await expect
      .poll(async () =>
        db.score.count({
          where: {
            assignmentId: { in: [assignment1.id, assignment2.id] },
            status: "LOCKED",
          },
        }),
      )
      .toBe(2);

    // 8. BTC lưu Dự thảo và Công bố kết quả qua UI
    await btcPage.goto(`/organizer/competitions/${competition.id}/results?roundId=${round.id}`);
    const main = btcPage.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toContainText("Kết quả vòng thi");
    await expect(main.getByText(teamName, { exact: true })).toBeVisible();

    await main.getByLabel(`Kết quả của ${teamName}`).selectOption("AWARDED");
    await main.getByLabel(`Giải của ${teamName}`, { exact: true }).selectOption(awardTitle);
    const publicSummaryInput = main.getByLabel(new RegExp(`Tóm tắt công khai.*${teamName}`));
    await expect(publicSummaryInput).toBeVisible();
    await publicSummaryInput.fill(publicSummary);
    await main
      .getByLabel(`Nhận xét Hội đồng cho ${teamName} (chỉ đội này thấy)`)
      .fill(councilComment);

    await main.getByRole("button", { name: "Lưu Dự thảo" }).click();
    await expect(main.getByText("Đã lưu Kết quả Dự thảo")).toBeVisible();

    await btcPage.screenshot({
      path: screenshotPath(info, "t-081-publish-desktop.png"),
      fullPage: true,
    });

    await main.getByRole("button", { name: "Công bố ngay" }).last().click();
    const publishDialog = btcPage.getByRole("dialog", { name: "Công bố kết quả?" });
    await expect(publishDialog).toContainText("không thể hoàn tác");
    await publishDialog.getByRole("button", { name: "Công bố cho 1 đội" }).click();

    await expect(main.getByText("Đã công bố", { exact: false }).first()).toBeVisible();
    await expect
      .poll(async () => {
        const currentRound = await db.round.findUnique({ where: { id: round.id } });
        return currentRound?.resultsPublishedAt instanceof Date;
      })
      .toBe(true);

    // 9. Xem kết quả Lớp 1 (công khai, không lộ điểm/thứ hạng/nhận xét riêng ở cả UI lẫn API)
    const guestPage = await guestCtx.newPage();
    const publicApiResponsePromise = guestPage.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === `/api/v1/competitions/${competitionSlug}/results` &&
        res.request().method() === "GET",
    );
    await guestPage.goto(`/competitions/${competitionSlug}/results`);
    const publicApiResponse = await publicApiResponsePromise;
    expect(publicApiResponse.ok()).toBe(true);
    const publicApiJson: unknown = await publicApiResponse.json();
    const publicKeys = new Set<string>();
    collectObjectKeys(publicApiJson, publicKeys);
    for (const forbiddenKey of FORBIDDEN_LAYER1_KEYS) {
      expect(publicKeys.has(forbiddenKey), `Lớp 1 API không được chứa ${forbiddenKey}`).toBe(false);
    }

    const guestMain = guestPage.getByRole("main");
    await expect(guestMain.getByRole("heading", { level: 1 })).toContainText(competitionTitle);
    await expect(
      guestMain.getByRole("heading", { name: new RegExp(`${awardTitle}.*${teamName}`) }),
    ).toBeVisible();
    await expect(guestMain.getByText(publicSummary)).toBeVisible();
    const layer1Text = (await guestMain.innerText()).toLowerCase();
    for (const forbidden of [councilComment.toLowerCase(), "8,5", "8.5", "thứ hạng 1"]) {
      expect(layer1Text).not.toContain(forbidden);
    }
    await guestPage.screenshot({
      path: screenshotPath(info, "t-081-layer1-public-desktop.png"),
      fullPage: true,
    });

    // Kiểm tra người ngoài bị chặn khi truy cập kết quả Lớp 2 của đội: khách chưa đăng nhập và người
    // đã đăng nhập nhưng không thuộc đội (Giám khảo phụ). 404 để không lộ đội có tồn tại hay không.
    const teamResultsUrl = `${baseURL}/api/v1/teams/${createdTeamId}/results`;
    const guestLayer2Res = await guestCtx.request.get(teamResultsUrl);
    expect(guestLayer2Res.status()).toBe(401);
    const nonMemberLayer2Res = await judge2Ctx.request.get(teamResultsUrl);
    expect(nonMemberLayer2Res.status()).toBe(404);
    expect(await nonMemberLayer2Res.text()).not.toContain(councilComment);

    // 10. Xem kết quả Lớp 2 (riêng của đội trên viewport mobile 375×812)
    const leaderMobilePage = await leaderMobileCtx.newPage();
    await leaderMobilePage.goto(`/teams/${createdTeamId}/results`);
    const mobileMain = leaderMobilePage.getByRole("main");
    await expect(
      mobileMain.getByRole("heading", { name: "Chúc mừng, đội đạt giải" }),
    ).toBeVisible();
    await expect(mobileMain.getByText(awardTitle, { exact: true })).toBeVisible();
    await expect(mobileMain.getByText(councilComment)).toBeVisible();
    expect(
      await leaderMobilePage.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await leaderMobilePage.screenshot({
      path: screenshotPath(info, "t-081-layer2-team-mobile.png"),
      fullPage: true,
    });
  } finally {
    await Promise.allSettled(contexts.map((ctx) => ctx.close()));
    const safeCleanup = async (label: string, fn: () => Promise<unknown>) => {
      try {
        await fn();
      } catch (err) {
        console.warn(`[T-081 cleanup] ${label}:`, err);
      }
    };

    try {
      if (competitionId) {
        const cId = competitionId;
        await safeCleanup("notifications/outbox", async () => {
          const [teams, rounds, invitations] = await Promise.all([
            db.team.findMany({ where: { competitionId: cId }, select: { id: true } }),
            db.round.findMany({ where: { competitionId: cId }, select: { id: true } }),
            db.invitation.findMany({ where: { competitionId: cId }, select: { id: true } }),
          ]);
          const aggregateIds = [
            cId,
            ...teams.map((t) => t.id),
            ...rounds.map((r) => r.id),
            ...invitations.map((inv) => inv.id),
          ];
          const events = await db.outboxEvent.findMany({
            where: { aggregateId: { in: aggregateIds } },
            select: { id: true },
          });
          const eventIds = events.map((e) => e.id);
          if (eventIds.length > 0) {
            await db.notification.deleteMany({ where: { outboxEventId: { in: eventIds } } });
            await db.outboxEvent.deleteMany({ where: { id: { in: eventIds } } });
          }
        });
        await safeCleanup("competition graph", async () => {
          await db.competitionResult.deleteMany({ where: { round: { competitionId: cId } } });
          await db.scoreItem.deleteMany({
            where: { score: { assignment: { competitionId: cId } } },
          });
          await db.score.deleteMany({ where: { assignment: { competitionId: cId } } });
          await db.judgeAssignment.deleteMany({ where: { competitionId: cId } });
          await db.judgeConflict.deleteMany({ where: { competitionId: cId } });
          await db.submissionFile.deleteMany({
            where: { submission: { round: { competitionId: cId } } },
          });
          await db.submissionVersion.deleteMany({
            where: { submission: { round: { competitionId: cId } } },
          });
          await db.submissionLink.deleteMany({
            where: { submission: { round: { competitionId: cId } } },
          });
          await db.submission.deleteMany({ where: { round: { competitionId: cId } } });
          await db.teamMember.deleteMany({ where: { team: { competitionId: cId } } });
          await db.team.deleteMany({ where: { competitionId: cId } });
          await db.round.deleteMany({ where: { competitionId: cId } });
          await db.invitation.deleteMany({ where: { competitionId: cId } });
          await db.rubricCriterion.deleteMany({ where: { competitionId: cId } });
          await db.competition.deleteMany({ where: { id: cId } });
        });
      }
      if (unitId) {
        const uId = unitId;
        await safeCleanup("organizer unit", async () => {
          await db.organizerMember.deleteMany({ where: { organizerUnitId: uId } });
          await db.organizerUnit.deleteMany({ where: { id: uId } });
        });
      }
      if (createdTokenHashes.length > 0) {
        await safeCleanup("created auth sessions", async () => {
          await db.authSession.deleteMany({ where: { tokenHash: { in: createdTokenHashes } } });
        });
      }
      if (judge2Id) {
        const j2Id = judge2Id;
        await safeCleanup("judge2 user", async () => {
          await db.authSession.deleteMany({ where: { userId: j2Id } });
          await db.user.deleteMany({ where: { id: j2Id } });
        });
      }
    } finally {
      await db.$disconnect();
    }
  }
});
