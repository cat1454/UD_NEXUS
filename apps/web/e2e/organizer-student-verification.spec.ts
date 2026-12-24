import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { CONSENT_POLICY_VERSION, NOTIFY_EVENT_TYPE, notifyPayloadSchema } from "@ud-nexus/core";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

// T-527: Ban tổ chức xét xác minh thì sinh viên được báo và tự sửa được MSSV, chạy với API và PostgreSQL thật.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng");

const REASON = "MSSV không khớp danh sách của trường.";

async function withDb<T>(run: (db: ReturnType<typeof createPrismaClient>) => Promise<T>) {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    return await run(db);
  } finally {
    await db.$disconnect();
  }
}

/** Sinh viên đã khai MSSV nhưng chưa xác minh, đang ở một đội của cuộc thi do `lead` chủ trì. */
function seed() {
  return withDb(async (db) => {
    const f = createTestFactories(db, { namespace: randomUUID().slice(0, 8) });
    const university = await f.university({ isActive: true });
    const lead = await f.user({ systemRole: "STAFF" });
    const student = await f.user({
      systemRole: "STUDENT",
      fullName: `Sinh viên ${randomUUID().slice(0, 8)}`,
      universityId: university.id,
      studentCode: "102240001",
      verificationStatus: "UNVERIFIED",
    });
    for (const [userId, purpose] of [
      [lead.id, "CORE_PROCESSING"],
      [student.id, "CORE_PROCESSING"],
      [student.id, "STUDENT_CODE"],
    ] as const) {
      await f.consentRecord({ userId, purpose, policyVersion: CONSENT_POLICY_VERSION });
    }
    const unit = await f.organizerUnit({ contactUserId: lead.id });
    await db.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: lead.id, role: "LEAD" },
    });
    const competition = await f.competition({
      organizerUnitId: unit.id,
      createdById: lead.id,
      status: "PUBLISHED",
    });
    const team = await db.team.create({
      data: { competitionId: competition.id, name: "Đội Sông Hàn", source: "DIRECT" },
    });
    await db.teamMember.create({
      data: {
        teamId: team.id,
        competitionId: competition.id,
        userId: student.id,
        universityId: university.id,
        role: "LEADER",
      },
    });
    return { lead, student, university, competition };
  });
}

async function signIn(
  page: Page,
  baseURL: string | undefined,
  user: { readonly id: string; readonly systemRole: string },
) {
  const { token } = await withDb((db) =>
    createSession(db, {
      userId: user.id,
      systemRole: user.systemRole,
      now: new Date(),
      userAgent: "Playwright",
    }),
  );
  await page.context().addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL! }]);
}

function noticesFor(userId: string) {
  return withDb(async (db) => {
    const events = await db.outboxEvent.findMany({
      where: { aggregateType: "USER", aggregateId: userId, eventType: NOTIFY_EVENT_TYPE },
    });
    return events.map(({ payload }) => notifyPayloadSchema.parse(payload));
  });
}

test("Ban tổ chức từ chối thì sinh viên nhận một thông báo có lý do rồi tự sửa MSSV", async ({
  page,
  baseURL,
}, info) => {
  const { lead, student, university, competition } = await seed();
  await signIn(page, baseURL, lead);
  await page.goto(`/organizer/competitions/${competition.id}/teams`);
  await page
    .getByRole("button", { name: `Từ chối xác minh sinh viên ${student.fullName}` })
    .click();
  const rejectDialog = page.getByRole("dialog");
  await expect(rejectDialog).toContainText("nhận thông báo kèm lý do bạn ghi");
  await rejectDialog.getByLabel(/Lý do/).fill(REASON);
  await expectNoWcagViolations(page, info);
  await rejectDialog.getByRole("button", { name: "Từ chối xác minh" }).click();
  await expect(page.getByText("Sinh viên nhận thông báo kèm lý do.")).toBeVisible();

  const notices = await noticesFor(student.id);
  expect(notices).toHaveLength(1);
  expect(notices[0]).toMatchObject({
    type: "STUDENT_VERIFICATION_REJECTED",
    recipientIds: [student.id],
    linkPath: "/teams",
  });
  expect(notices[0]!.body).toContain(`cuộc thi “${competition.title}”`);
  expect(notices[0]!.body).toContain(`Lý do: ${REASON}`);

  // Liên kết trong thông báo dẫn tới trang Đội; ở đó phải sửa được MSSV chứ không chỉ nhập mã OTP.
  await signIn(page, baseURL, student);
  await page.goto(notices[0]!.linkPath!);
  await page.getByRole("button", { name: "Xác minh hoặc sửa MSSV" }).click();
  const identityDialog = page.getByRole("dialog");
  await identityDialog.getByRole("tab", { name: /Trường \+ MSSV/ }).click();
  await identityDialog.getByLabel(/Trường thành viên/).selectOption(university.id);
  await identityDialog.getByLabel(/Mã số sinh viên/).fill("102240002");
  await expectNoWcagViolations(page, info);
  await identityDialog.getByRole("button", { name: "Lưu thông tin sinh viên" }).click();
  await expect(identityDialog).toBeHidden();
  await expect
    .poll(() =>
      withDb((db) =>
        db.user.findUniqueOrThrow({
          where: { id: student.id },
          select: { studentCode: true, verificationStatus: true },
        }),
      ),
    )
    .toEqual({ studentCode: "102240002", verificationStatus: "UNVERIFIED" });
});
