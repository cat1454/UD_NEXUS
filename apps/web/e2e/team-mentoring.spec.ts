import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { expectNoWcagViolations } from "./axe";
import { expect, randomUUID, test } from "./m3-student";

// SC-11 (T-094): chạy với API và PostgreSQL thử nghiệm thật, không giả lập phản hồi.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng");

const HOUR_MS = 60 * 60 * 1000;

async function seedTeam(studentId: string) {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    const f = createTestFactories(db);
    const student = await db.user.findUniqueOrThrow({ where: { id: studentId } });
    const mentor = await f.user({ fullName: "Trần Cố Vấn", systemRole: "STAFF" });
    const unit = await f.organizerUnit({ contactUserId: mentor.id });
    const competition = await f.competition({
      organizerUnitId: unit.id,
      createdById: mentor.id,
      status: "PUBLISHED",
    });
    const now = Date.now();
    const round = await db.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng ý tưởng",
        opensAt: new Date(now - HOUR_MS),
        submissionDeadline: new Date(now + 72 * HOUR_MS),
        status: "OPEN",
        mentoringEnabled: true,
        mentorSessionsPerTeam: 2,
      },
    });
    await db.invitation.create({
      data: {
        kind: "MENTOR",
        competitionId: competition.id,
        email: mentor.email,
        tokenHash: randomUUID(),
        invitedById: mentor.id,
        status: "ACCEPTED",
        acceptedById: mentor.id,
        acceptedAt: new Date(now),
        expiresAt: new Date(now + 168 * HOUR_MS),
      },
    });
    const team = await db.team.create({
      data: { competitionId: competition.id, name: "Đội Sao Biển", source: "DIRECT" },
    });
    await db.teamMember.create({
      data: {
        teamId: team.id,
        competitionId: competition.id,
        userId: studentId,
        universityId: student.universityId!,
        role: "LEADER",
      },
    });
    const slot = (hours: number) =>
      db.mentorSlot.create({
        data: {
          competitionId: competition.id,
          mentorId: mentor.id,
          startsAt: new Date(now + hours * HOUR_MS),
          endsAt: new Date(now + (hours + 1) * HOUR_MS),
          meetingLink: "https://meet.example.com/doi-sao-bien",
        },
      });
    const done = await db.mentorBooking.create({
      data: {
        slotId: (await slot(-24)).id,
        teamId: team.id,
        roundId: round.id,
        status: "DONE",
        bookedById: studentId,
      },
    });
    await db.mentorFeedback.create({
      data: {
        bookingId: done.id,
        mentorId: mentor.id,
        teamId: team.id,
        content: "Làm rõ đối tượng người dùng.",
      },
    });
    await slot(24);
    await slot(48);
    return team.id;
  } finally {
    await db.$disconnect();
  }
}

test("đội đặt lịch, hết hạn mức, hủy lịch và xem góp ý", async ({ page, studentId }, testInfo) => {
  const teamId = await seedTeam(studentId);
  await page.goto(`/teams/${teamId}/mentoring`);

  const slots = page.getByRole("region", { name: "Khung giờ còn trống" });
  const bookings = page.getByRole("region", { name: "Lịch hẹn của đội" });
  const bookButtons = slots.getByRole("button", { name: /^Đặt lịch .* với Trần Cố Vấn$/ });
  await expect(slots.getByText("1/2", { exact: true })).toBeVisible();
  await expect(bookButtons).toHaveCount(2);
  await expect(page.getByText("Làm rõ đối tượng người dùng.")).toBeVisible();

  await bookButtons.first().click();
  await expect(page.getByText("Đã đặt lịch. Cả đội và Cố vấn sẽ nhận thông báo.")).toBeVisible();
  await expect(slots.getByText("0/2", { exact: true })).toBeVisible();
  await expect(bookButtons).toHaveCount(0);
  await expect(slots.getByText("Đội đã hết lượt đặt của vòng")).toBeVisible();

  await expectNoWcagViolations(page, testInfo);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "trang không cuộn ngang").toBeLessThanOrEqual(0);
  await testInfo.attach("sc-11.png", {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });

  const cancelButton = bookings.getByRole("button", { name: /^Hủy lịch .* với Trần Cố Vấn$/ });
  await expect(cancelButton).toHaveCount(1);
  const box = await cancelButton.boundingBox();
  if (testInfo.project.name !== "chromium-desktop") {
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await cancelButton.click();
  await page.getByRole("dialog").getByRole("button", { name: "Hủy lịch hẹn" }).click();
  await expect(page.getByText("Đã hủy lịch và trả lại một lượt đặt.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(bookButtons).toHaveCount(2);
  await expect(cancelButton).toHaveCount(0);
});

test("người ngoài đội không thấy lịch cố vấn", async ({ page, studentId }) => {
  expect(studentId).toBeTruthy();
  await page.goto(`/teams/${randomUUID()}/mentoring`);
  await expect(page.getByRole("heading", { name: "Không tìm thấy nội dung" })).toBeVisible();
});

async function seedMentorSlots(mentorId: string) {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    const f = createTestFactories(db);
    const mentor = await db.user.findUniqueOrThrow({ where: { id: mentorId } });
    const owner = await f.user({ systemRole: "STAFF" });
    const unit = await f.organizerUnit({ contactUserId: owner.id });
    const competition = await f.competition({
      organizerUnitId: unit.id,
      createdById: owner.id,
      status: "PUBLISHED",
    });
    const now = Date.now();
    await db.invitation.create({
      data: {
        kind: "MENTOR",
        competitionId: competition.id,
        email: mentor.email,
        tokenHash: randomUUID(),
        invitedById: owner.id,
        status: "ACCEPTED",
        acceptedById: mentorId,
        acceptedAt: new Date(now),
        expiresAt: new Date(now + 168 * HOUR_MS),
      },
    });
    await db.mentorSlot.createMany({
      data: [24, 48].map((hours) => ({
        competitionId: competition.id,
        mentorId,
        startsAt: new Date(now + hours * HOUR_MS),
        endsAt: new Date(now + (hours + 1) * HOUR_MS),
      })),
    });
  } finally {
    await db.$disconnect();
  }
}

test("Cố vấn không mở hoặc dời khung giờ chồng lên khung khác của mình", async ({
  page,
  studentId,
}, testInfo) => {
  await seedMentorSlots(studentId);
  await page.goto("/mentor/slots");

  const overlapError = page.getByText("Bạn đã có khung giờ cố vấn khác trùng giờ này.");
  const editButtons = page.getByRole("button", { name: "Sửa", exact: true });
  const dialog = page.getByRole("dialog");
  await expect(editButtons).toHaveCount(2);

  await editButtons.first().click();
  const startsAt = await dialog.getByLabel(/^Bắt đầu/).inputValue();
  const endsAt = await dialog.getByLabel(/^Kết thúc/).inputValue();
  await dialog.getByRole("button", { name: "Hủy", exact: true }).click();

  // Hộp thoại che trang nên lỗi phải nằm trong hộp, và mất đi khi đóng hộp.
  await editButtons.last().click();
  await dialog.getByLabel(/^Bắt đầu/).fill(startsAt);
  await dialog.getByLabel(/^Kết thúc/).fill(endsAt);
  await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(dialog.getByText("Bạn đã có khung giờ cố vấn khác trùng giờ này.")).toBeVisible();
  await expectNoWcagViolations(page, testInfo);
  await dialog.getByRole("button", { name: "Hủy", exact: true }).click();
  await expect(overlapError).toHaveCount(0);

  await page.getByLabel(/^Bắt đầu/).fill(startsAt);
  await page.getByLabel(/^Kết thúc/).fill(endsAt);
  await page.getByRole("button", { name: "Thêm khung giờ" }).click();
  await expect(overlapError).toBeVisible();
  await expect(editButtons).toHaveCount(2);
});
