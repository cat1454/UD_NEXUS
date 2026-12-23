// Nghiệm thu xét chọn nhiều vòng (T-340) trên PostgreSQL thật, không giả lập API: BTC chọn đội hạng 2 kèm
// giải trình → Trưởng BGK trả lại rồi duyệt → BTC công bố → khách xem kết quả → chỉ đội được chọn vào vòng 2.
// Phân quyền và thao tác đồng thời kiểm ở lib/judging/results.integration.test.ts.
import { randomUUID } from "node:crypto";

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { finalizeRoundScoring } from "@ud-nexus/results-publisher/testing";

import { createSession, deriveCsrfToken, SESSION_COOKIE } from "../lib/auth/session";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

const BLOCKED = 409;
const HOUR_MS = 3_600_000;
const REASON = "Ưu tiên đội đã vận hành thử tại ký túc xá";
const RETURN_REASON = "Bổ sung nhận xét cho đội dừng lại";
const COMMENT = "Sản phẩm chạy ổn định khi thử thật";

const main = (page: Page) => page.getByRole("main");
const panel = (page: Page) => page.getByRole("region", { name: "Xét duyệt Hội đồng" });

async function andReload(page: Page, act: () => Promise<void>) {
  await Promise.all([page.waitForEvent("load"), act()]);
  await expect(panel(page)).toBeVisible();
}

test("T-340: hai vòng, Hội đồng chọn khác thứ hạng, trả lại, duyệt, công bố và đi tiếp", async ({
  browser,
  baseURL,
}, info) => {
  test.skip(info.project.name !== "chromium-desktop", "Luồng nhiều vai trò chỉ chạy một lượt");
  test.setTimeout(90_000);
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E T-340");

  const db = createPrismaClient(dbUrl);
  const runId = randomUUID().slice(0, 8);
  const f = createTestFactories(db, { namespace: `c${runId}` });
  const now = new Date();
  const at = (hours: number) => new Date(now.getTime() + hours * HOUR_MS);
  const contexts: BrowserContext[] = [];

  try {
    const university = await f.university();
    const staff = { systemRole: "STAFF", verificationStatus: "MANUALLY_VERIFIED" } as const;
    const student = { universityId: university.id, verificationStatus: "DOMAIN_VERIFIED" } as const;
    const [organizer, chair, chosenLeader, droppedLeader] = await Promise.all([
      f.user(staff),
      f.user({ ...staff, fullName: `Trưởng BGK ${runId}` }),
      f.user(student),
      f.user(student),
    ]);
    const unit = await f.organizerUnit({
      contactUserId: organizer.id,
      universityId: university.id,
    });
    await db.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: organizer.id, role: "LEAD" },
    });
    const competition = await f.competition({
      organizerUnitId: unit.id,
      createdById: organizer.id,
      slug: `council-flow-${runId}`,
      title: `Cuộc thi nhiều vòng ${runId}`,
      status: "PUBLISHED",
      minTeamSize: 1,
      minUniversities: 1,
      councilRequired: true,
      registrationDeadline: at(-72),
    });
    const createRound = (seq: number, status: string, opens: number, deadline: number) =>
      db.round.create({
        data: {
          competitionId: competition.id,
          seq,
          name: `Vòng ${seq}`,
          status,
          opensAt: at(opens),
          submissionDeadline: at(deadline),
        },
      });
    const first = await createRound(1, "JUDGING", -48, -24);
    const second = await createRound(2, "OPEN", -1, 48);

    const createTeam = async (name: string, leaderId: string) => {
      const team = await db.team.create({
        data: { competitionId: competition.id, name, source: "DIRECT", status: "ELIGIBLE" },
      });
      await db.teamMember.create({
        data: {
          teamId: team.id,
          competitionId: competition.id,
          userId: leaderId,
          universityId: university.id,
          role: "LEADER",
        },
      });
      await db.submission.create({
        data: { teamId: team.id, roundId: first.id, status: "UNDER_REVIEW" },
      });
      return team;
    };
    const topTeam = await createTeam(`Đội Hạng Nhất ${runId}`, droppedLeader.id);
    const chosenTeam = await createTeam(`Đội Thực Tế ${runId}`, chosenLeader.id);

    await finalizeRoundScoring(db, first.id, now);
    // Đội không được chọn có điểm cao hơn, để lựa chọn của Hội đồng thật sự khác thứ hạng.
    await db.scoreItem.updateMany({
      where: { score: { submission: { teamId: topTeam.id } } },
      data: { value: 9 },
    });
    await finalizeRoundScoring(db, first.id, now);
    await db.invitation.create({
      data: {
        kind: "JUDGE",
        competitionId: competition.id,
        email: chair.email,
        tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
        status: "ACCEPTED",
        invitedById: organizer.id,
        acceptedById: chair.id,
        acceptedAt: now,
        coiDeclaredAt: now,
      },
    });

    const open = async (user: { id: string; systemRole: string } | null) => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      contexts.push(context);
      if (user) {
        const { token } = await createSession(db, {
          userId: user.id,
          systemRole: user.systemRole,
          now,
          userAgent: "Playwright T-340",
        });
        await context.addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL }]);
      }
      return context.newPage();
    };
    const [btc, chairPage, guest, chosen, dropped] = await Promise.all(
      [organizer, chair, null, chosenLeader, droppedLeader].map(open),
    );
    if (!btc || !chairPage || !guest || !chosen || !dropped) throw new Error("Thiếu trang");

    // 1. BTC chỉ định Trưởng BGK, chọn đội hạng 2 kèm giải trình rồi trình duyệt.
    await btc.goto(`/organizer/competitions/${competition.id}/results?roundId=${first.id}`);
    await panel(btc).getByLabel("Trưởng BGK").selectOption(chair.id);
    await andReload(btc, () =>
      panel(btc).getByRole("button", { name: "Chỉ định Trưởng BGK" }).click(),
    );
    const saveDraft = async (comment: string) => {
      await main(btc).getByLabel(`Kết quả của ${topTeam.name}`).selectOption("ELIMINATED");
      await main(btc).getByLabel(`Kết quả của ${chosenTeam.name}`).selectOption("ADVANCED");
      await main(btc)
        .getByLabel(`Nhận xét Hội đồng cho ${chosenTeam.name} (chỉ đội này thấy)`)
        .fill(comment);
      await main(btc)
        .getByLabel(/Giải trình nội bộ khi chọn khác thứ hạng/)
        .fill(REASON);
      await andReload(btc, () => main(btc).getByRole("button", { name: "Lưu Dự thảo" }).click());
    };
    const submit = () =>
      andReload(btc, () => panel(btc).getByRole("button", { name: "Trình duyệt" }).click());
    await saveDraft("");
    await submit();

    // 2. Trưởng BGK thấy giải trình, trả lại; BTC sửa và trình lại; Trưởng BGK duyệt.
    const councilUrl = `/judge/rounds/${first.id}/council`;
    await chairPage.goto(councilUrl);
    await expect(main(chairPage).getByText(REASON)).toBeVisible();
    await chairPage.getByRole("button", { name: "Trả lại BTC" }).click();
    await chairPage.getByRole("dialog").getByLabel("Lý do trả lại").fill(RETURN_REASON);
    await chairPage.getByRole("dialog").getByRole("button", { name: "Trả lại dự thảo" }).click();
    await expect(chairPage.getByText(/Đã trả lại/)).toBeVisible();

    await btc.reload();
    await expect(panel(btc).getByText(RETURN_REASON).first()).toBeVisible();
    await saveDraft(COMMENT);
    await submit();

    await chairPage.goto(councilUrl);
    await chairPage.getByRole("button", { name: "Xác nhận kết quả" }).click();
    await chairPage.getByRole("dialog").getByRole("button", { name: "Chốt kết quả" }).click();
    await expect(chairPage.getByText(/Đã xác nhận kết quả/)).toBeVisible();

    // 3. Đã duyệt nhưng chưa công bố: đội được chọn chưa vào được vòng 2.
    const startRoundTwo = async (page: Page, teamId: string) => {
      const session = (await page.context().cookies()).find(({ name }) => name === SESSION_COOKIE);
      const response = await page.request.post(
        `${baseURL}/api/v1/teams/${teamId}/rounds/${second.id}/submission`,
        { headers: { origin: baseURL, "X-CSRF-Token": deriveCsrfToken(session?.value ?? "") } },
      );
      return response.status();
    };
    expect(await startRoundTwo(chosen, chosenTeam.id)).toBe(BLOCKED);

    // 4. BTC công bố thật.
    await btc.reload();
    await main(btc).getByRole("button", { name: "Công bố ngay" }).last().click();
    const dialog = btc.getByRole("dialog", { name: "Công bố kết quả?" });
    await dialog.getByRole("button", { name: /^Công bố cho/ }).click();
    await expect
      .poll(
        async () =>
          (await db.round.findUniqueOrThrow({ where: { id: first.id } })).resultsPublishedAt,
      )
      .not.toBeNull();

    // 5. Khách chỉ thấy đội đi tiếp, không thấy giải trình, nhận xét riêng hay đội dừng lại.
    await guest.goto(`/competitions/${competition.slug}/results`);
    await expect(main(guest).getByText(chosenTeam.name).first()).toBeVisible();
    const publicText = await main(guest).innerText();
    for (const secret of [REASON, RETURN_REASON, COMMENT, topTeam.name])
      expect(publicText).not.toContain(secret);
    await info.attach("ket-qua-cong-khai", {
      body: await guest.screenshot({ fullPage: true }),
      contentType: "image/png",
    });

    // 6. Đội được chọn soạn được bài vòng 2; đội hạng 1 bị dừng lại thì không.
    await chosen.goto(`/teams/${chosenTeam.id}/submissions/${second.id}`);
    await expect(chosen.getByLabel("Tên đề tài / giải pháp")).toBeEnabled();
    expect(await startRoundTwo(dropped, topTeam.id)).toBe(BLOCKED);
  } finally {
    await Promise.allSettled(contexts.map((context) => context.close()));
    await db.$disconnect();
  }
});
