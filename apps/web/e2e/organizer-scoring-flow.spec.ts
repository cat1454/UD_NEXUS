import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import type ExcelJSModule from "exceljs";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";
import { andReload, councilPanel, CRITERIA_NAMES, scoreAndLockThroughUi } from "./judging-ui";
import { buildMinimalValidPdf } from "./pdf";

// Bộ nạp của Playwright không nhập được exceljs bằng `import`.
const ExcelJS = createRequire(import.meta.url)("exceljs") as typeof ExcelJSModule;

// T-119: BTC tạo cuộc thi → mời và phân công giám khảo → chấm → công bố → xuất Excel, mọi bước bấm trên
// giao diện với API và PostgreSQL thật. Phần lập đội và nộp bài đã có ở core-flow.spec.ts nên ở đây ghi
// thẳng vào CSDL, cùng hai việc không do BTC làm: thời gian trôi qua và Worker gửi thư mời.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

const HOUR_MS = 60 * 60 * 1000;
type Db = ReturnType<typeof createPrismaClient>;
type SignedInUser = { readonly id: string; readonly systemRole: string };

async function signIn(
  browser: Browser,
  db: Db,
  baseURL: string,
  user: SignedInUser,
  contexts: BrowserContext[],
): Promise<Page> {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  });
  contexts.push(context);
  const { token } = await createSession(db, {
    userId: user.id,
    systemRole: user.systemRole,
    now: new Date(),
    userAgent: "Playwright T-119",
  });
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL }]);
  return context.newPage();
}

/** Đội hai trường kèm một bài đã nộp, không có đường dẫn hay tệp cần kiểm tra. */
async function seedSubmittedTeam(
  db: Db,
  input: { competitionId: string; roundId: string; name: string },
) {
  const factories = createTestFactories(db);
  const team = await db.team.create({
    data: {
      competitionId: input.competitionId,
      name: input.name,
      source: "DIRECT",
      status: "ELIGIBLE",
    },
  });
  const members = await Promise.all(
    [0, 1].map(async () => {
      const university = await factories.university();
      return factories.user({
        systemRole: "STUDENT",
        verificationStatus: "DOMAIN_VERIFIED",
        universityId: university.id,
      });
    }),
  );
  for (const [index, member] of members.entries()) {
    await db.teamMember.create({
      data: {
        teamId: team.id,
        competitionId: input.competitionId,
        userId: member.id,
        universityId: member.universityId!,
        role: index === 0 ? "LEADER" : "MEMBER",
      },
    });
  }
  const submission = await db.submission.create({
    data: {
      teamId: team.id,
      roundId: input.roundId,
      status: "SUBMITTED",
      currentVersionNo: 1,
      submittedVersionNo: 1,
      submittedAt: new Date(),
      submittedById: members[0]!.id,
      officialLinkCheck: { version: 1, links: [] },
    },
  });
  await db.submissionVersion.create({
    data: {
      submissionId: submission.id,
      versionNo: 1,
      source: "OFFICIAL",
      createdById: members[0]!.id,
      content: { fields: { summary: input.name }, linksSnapshot: [], filesSnapshot: [] },
    },
  });
  return { teamId: team.id, submissionId: submission.id };
}

/** Bấm thao tác chuyển vòng trên trang quản trị rồi xác nhận trong hộp thoại cùng tên. */
async function advanceRound(page: Page, action: string, nextBadge: string) {
  await page.getByRole("button", { name: action, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: action });
  await dialog.getByRole("button", { name: action, exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("main").getByText(nextBadge, { exact: true }).first()).toBeVisible();
}

test("T-119 BTC tạo cuộc thi, phân công, chấm, công bố rồi xuất Excel", async ({
  browser,
  baseURL,
}, info) => {
  test.skip(info.project.name !== "chromium-desktop", "Luồng dài, chạy một lượt trên desktop");
  test.setTimeout(120_000);
  const db = createPrismaClient(process.env.DATABASE_URL!);
  const factories = createTestFactories(db);
  const contexts: BrowserContext[] = [];
  const runId = randomUUID().slice(-8);
  const title = `Cuộc thi trọn luồng ${runId}`;
  const [winner, runnerUp] = [`Đội Hải Vân ${runId}`, `Đội Ngũ Hành ${runId}`];

  try {
    const organizer = await factories.user({ systemRole: "STAFF" });
    const judges = await Promise.all(
      ["Giám khảo Một", "Giám khảo Hai"].map((name) =>
        factories.user({
          systemRole: "STAFF",
          verificationStatus: "MANUALLY_VERIFIED",
          fullName: `${name} ${runId}`,
        }),
      ),
    );
    for (const { id: userId } of [organizer, ...judges]) {
      await factories.consentRecord({ userId, policyVersion: CONSENT_POLICY_VERSION });
    }
    const unit = await factories.organizerUnit({
      contactUserId: organizer.id,
      name: `Đơn vị trọn luồng ${runId}`,
    });
    await db.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: organizer.id, role: "LEAD" },
    });
    const btc = await signIn(browser, db, baseURL!, organizer, contexts);

    const competitionId = await test.step("Tạo bản nháp từ biểu mẫu rồi phát hành", async () => {
      await btc.goto("/organizer/competitions/new");
      await expect(btc.getByLabel(/^Đơn vị tổ chức/)).toHaveValue(unit.id);
      await btc.getByLabel(/^Tên cuộc thi/).fill(title);
      await btc.getByLabel(/^Lĩnh vực/).fill("Đô thị thông minh");
      for (const step of ["Thông tin", "Vòng thi", "Tiêu chí chấm", "Phiên ghép đội", "Xem lại"]) {
        await btc.getByRole("button", { name: new RegExp(`Tiếp: ${step}`) }).click();
      }
      await btc.getByRole("button", { name: "Lưu cuộc thi nháp" }).click();
      await expect(btc.getByRole("link", { name: "Mở trang quản trị cuộc thi" })).toBeVisible();

      const created = await db.competition.findFirstOrThrow({ where: { title } });
      expect(created).toMatchObject({ status: "DRAFT", organizerUnitId: unit.id });
      await btc.goto("/organizer");
      await btc.getByRole("link", { name: `Quản trị ${title}` }).click();
      await expect(btc.getByRole("heading", { level: 1, name: title })).toBeVisible();
      const publish = async () => {
        await btc.getByRole("button", { name: "Phát hành", exact: true }).click();
        await btc.getByRole("dialog").getByRole("button", { name: "Phát hành cuộc thi" }).click();
      };
      // Thiếu thể lệ thì không phát hành được; tải PDF lên rồi phát hành lại.
      await expect(btc.getByText(/Bắt buộc có trước khi phát hành/)).toBeVisible();
      await publish();
      await expect(btc.getByText("Còn thiếu: tệp PDF thể lệ.")).toBeVisible();
      await btc.getByLabel("Chọn tệp PDF").setInputFiles({
        name: "the-le.pdf",
        mimeType: "application/pdf",
        buffer: buildMinimalValidPdf("T-119"),
      });
      await btc.getByRole("button", { name: "Tải thể lệ" }).click();
      await expect(btc.getByText("Đã tải thể lệ lên.")).toBeVisible();
      await publish();
      await expect(btc.getByText("Đã phát hành cuộc thi.")).toBeVisible();
      return created.id;
    });
    const round = await db.round.findFirstOrThrow({ where: { competitionId } });

    await test.step("Mời hai giám khảo, mỗi người nhận lời và khai không có xung đột", async () => {
      await btc.getByRole("link", { name: "Hội đồng chấm" }).click();
      await expect(btc.getByRole("heading", { level: 1, name: "Hội đồng chấm" })).toBeVisible();
      await btc.getByRole("button", { name: "Mời giám khảo" }).click();
      await btc
        .getByLabel(/Danh sách email giám khảo/)
        .fill(judges.map(({ email }) => email).join("\n"));
      await btc.getByRole("button", { name: "Gửi lời mời giám khảo" }).click();
      await expect(btc.getByText("Đã gửi 2 lời mời giám khảo", { exact: false })).toBeVisible();
    });

    const judgePages: Page[] = [];
    for (const judge of judges) {
      // Worker đặt mã thật khi gửi thư; CSDL chỉ lưu băm nên ca này tự đặt một mã biết trước.
      const token = randomBytes(32).toString("base64url");
      await db.invitation.updateMany({
        where: { competitionId, email: judge.email },
        data: { tokenHash: createHash("sha256").update(token).digest("hex") },
      });
      const page = await signIn(browser, db, baseURL!, judge, contexts);
      judgePages.push(page);
      await page.goto(`/invitations/${token}`);
      await page.getByRole("button", { name: "Chấp nhận lời mời" }).click();
      await expect(page.getByRole("heading", { name: "Đã chấp nhận lời mời" })).toBeVisible();
      await page.goto("/judge/conflicts");
      await page
        .getByRole("region", { name: "Chọn cuộc thi" })
        .getByRole("button", { name: new RegExp(title) })
        .click();
      await page.getByRole("button", { name: "Xác nhận không có xung đột" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Đồng ý xác nhận" }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "Đã xác nhận không có xung đột" }),
      ).toBeVisible();
    }

    const adminUrl = `/organizer/competitions/${competitionId}`;
    const teams = await test.step("Mở rồi đóng nhận bài theo đúng mốc thời gian", async () => {
      await db.round.update({
        where: { id: round.id },
        data: { opensAt: new Date(Date.now() - 2 * HOUR_MS) },
      });
      await btc.goto(adminUrl);
      await advanceRound(btc, "Mở nhận bài", "Đang mở");
      const seeded = [
        await seedSubmittedTeam(db, { competitionId, roundId: round.id, name: winner }),
        await seedSubmittedTeam(db, { competitionId, roundId: round.id, name: runnerUp }),
      ];
      await db.round.update({
        where: { id: round.id },
        data: { submissionDeadline: new Date(Date.now() - HOUR_MS) },
      });
      // Hạn vừa đổi trong CSDL; nút khóa theo hạn đang hiện trên trang nên phải tải lại.
      await btc.goto(adminUrl);
      await advanceRound(btc, "Đóng nhận bài", "Đã đóng");
      return seeded;
    });

    await test.step("Phân công hai giám khảo cho cả hai bài rồi bắt đầu chấm", async () => {
      await btc.getByRole("link", { name: "Hội đồng chấm" }).click();
      await btc.getByRole("tab", { name: "Phân công chấm" }).click();
      for (const [index, team] of [winner, runnerUp].entries()) {
        for (const judge of judges) {
          await btc
            .getByRole("checkbox", { name: new RegExp(`${judge.fullName}.*${team}`) })
            .check();
        }
        await btc
          .getByRole("row", { name: new RegExp(team) })
          .getByRole("button", { name: "Thêm phân công (2)" })
          .click();
        await expect
          .poll(() => db.judgeAssignment.count({ where: { competitionId, status: "ASSIGNED" } }))
          .toBe((index + 1) * judges.length);
      }
      await btc.goto(adminUrl);
      await advanceRound(btc, "Bắt đầu chấm", "Đang chấm");
    });

    await test.step("Hai giám khảo chấm và khóa cả bốn phiếu", async () => {
      const labels = [
        ["Điểm 9", "Điểm 7"],
        ["Điểm 8", "Điểm 6"],
      ] as const;
      for (const [judgeIndex, judge] of judges.entries()) {
        for (const [teamIndex, { submissionId }] of teams.entries()) {
          const assignment = await db.judgeAssignment.findFirstOrThrow({
            where: { submissionId, judgeId: judge.id },
          });
          await scoreAndLockThroughUi(
            judgePages[judgeIndex]!,
            assignment.id,
            labels[judgeIndex]![teamIndex]!,
            "Lập luận rõ, có thể triển khai.",
          );
        }
      }
    });

    const report = await test.step("Tải báo cáo Excel từ trang kết quả của vòng", async () => {
      await btc.goto(adminUrl);
      await btc.getByRole("link", { name: "Kết quả vòng" }).click();
      await expect(btc.getByRole("heading", { level: 1 })).toContainText("Kết quả vòng thi");
      // Về đầu trang để đầu trang dính không che menu bên khi axe đo vùng chạm.
      await btc.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await expectNoWcagViolations(btc, info);
      const download = btc.waitForEvent("download");
      await btc.getByRole("link", { name: "Xuất Excel" }).click();
      const file = await download;
      expect(file.suggestedFilename()).toBe("report.xlsx");
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.readFile(await file.path());
      return workbook;
    });
    const overview = report.getWorksheet("Tổng quan")!;
    expect(overview.getCell("B2").value).toBe(title);
    expect(overview.getCell("B4").value).toBe(2);
    expect(overview.getCell("B6").value).toBe(1);
    const details = report.getWorksheet("Chi tiết đội")!;
    const cells = (row: number) => (details.getRow(row).values as unknown[]).slice(1);
    expect(cells(1)).toEqual([
      "Tên đội",
      "Trường thành viên",
      "Liên trường",
      ...CRITERIA_NAMES,
      "Điểm trung bình",
      "Hạng tạm",
      "Cần Ban tổ chức xếp thứ tự",
    ]);
    expect(cells(2)).toEqual([winner, expect.any(String), "Có", 8.5, 8.5, 8.5, 8.5, 1, "Không"]);
    expect(cells(3)).toEqual([runnerUp, expect.any(String), "Có", 6.5, 6.5, 6.5, 6.5, 2, "Không"]);

    await test.step("Lập dự thảo, Trưởng BGK duyệt, công bố rồi khách xem được giải", async () => {
      const main = btc.getByRole("main");
      await main.getByLabel(`Kết quả của ${winner}`).selectOption("AWARDED");
      await main.getByLabel(`Giải của ${winner}`, { exact: true }).selectOption("Giải Nhất");
      await main
        .getByLabel(new RegExp(`Tóm tắt công khai.*${winner}`))
        .fill("Bản đồ rác thải ven biển do sinh viên cập nhật.");
      await main.getByLabel(`Kết quả của ${runnerUp}`).selectOption("ELIMINATED");
      for (const team of [winner, runnerUp]) {
        await main
          .getByLabel(`Nhận xét của Hội đồng chấm cho ${team} (chỉ đội này thấy)`)
          .fill("Hội đồng ghi nhận nỗ lực của đội.");
      }
      await andReload(btc, () => main.getByRole("button", { name: "Lưu Dự thảo" }).click());

      const council = councilPanel(btc);
      await council.getByLabel("Trưởng Ban giám khảo").selectOption(judges[0]!.id);
      await andReload(btc, () =>
        council.getByRole("button", { name: "Chỉ định Trưởng Ban giám khảo" }).click(),
      );
      await andReload(btc, () => council.getByRole("button", { name: "Gửi duyệt" }).click());
      const chair = judgePages[0]!;
      await chair.goto(`/judge/rounds/${round.id}/council`);
      await chair.getByRole("button", { name: "Xác nhận kết quả" }).click();
      await chair.getByRole("dialog").getByRole("button", { name: "Chốt kết quả" }).click();
      await expect(chair.getByText(/Đã xác nhận kết quả/)).toBeVisible();
      await btc.reload();
      await main.getByRole("button", { name: "Công bố ngay" }).last().click();
      await btc
        .getByRole("dialog", { name: "Công bố kết quả?" })
        .getByRole("button", { name: "Công bố cho 2 đội" })
        .click();
      await expect(main.getByText("Đã công bố", { exact: false }).first()).toBeVisible();
      await btc.reload();
      await expect(main.getByLabel(`Kết quả của ${winner}`)).toHaveValue("AWARDED");
      await expect(main.getByLabel(`Kết quả của ${winner}`)).toBeDisabled();

      const { slug } = await db.competition.findUniqueOrThrow({ where: { id: competitionId } });
      const guestContext = await browser.newContext({ baseURL });
      contexts.push(guestContext);
      const guest = await guestContext.newPage();
      await guest.goto(`/competitions/${slug}/results`);
      await expect(
        guest.getByRole("heading", { name: new RegExp(`Giải Nhất.*${winner}`) }),
      ).toBeVisible();
      await expect(guest.getByText(runnerUp)).toHaveCount(0);
    });

    await test.step("Báo cáo chỉ dành cho BTC của đơn vị", async () => {
      const path = `/api/v1/organizer/competitions/${competitionId}/exports/report.xlsx?roundId=${round.id}`;
      const afterPublish = await btc.request.get(path);
      expect(afterPublish.status()).toBe(200);
      expect([403, 404]).toContain((await judgePages[0]!.request.get(path)).status());
    });
  } finally {
    await Promise.allSettled(contexts.map((context) => context.close()));
    await db.$disconnect();
  }
});
