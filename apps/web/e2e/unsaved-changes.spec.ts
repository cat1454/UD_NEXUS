// Không mất nội dung đang nhập khi rời trang (T-509). Dữ liệu màn hình được giả lập ở tầng mạng; phiên và vai
// trò dùng CSDL thật vì trang kiểm quyền phía máy chủ.
import { randomUUID } from "node:crypto";

import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");
test.beforeEach(({ browserName }, info) => {
  void browserName;
  test.skip(info.project.name === "chromium-tablet-touch", "Kiểm ở khung desktop và mobile");
});

const DAY_MS = 86_400_000;
const TYPED = "Nội dung đang nhập, chưa lưu";
const ROUND_ID = randomUUID();
const TEAM_IDS = [randomUUID(), randomUUID()] as const;

const BOOKING = {
  bookingId: randomUUID(),
  slotId: randomUUID(),
  startsAt: new Date(Date.now() - 3_600_000).toISOString(),
  endsAt: new Date().toISOString(),
  location: null,
  mode: "ONLINE",
  status: "BOOKED",
  teamId: TEAM_IDS[0],
  teamName: "Đội 1",
  competitionId: randomUUID(),
  competitionTitle: "Cuộc thi thử",
  roundId: ROUND_ID,
  roundName: "Vòng 1",
  feedback: null,
};

const main = (page: Page) => page.getByRole("main");
const leaveDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Bỏ nội dung chưa lưu?", exact: true });
const inLeaveDialog = (page: Page, name: string) =>
  leaveDialog(page).getByRole("button", { name, exact: true });

type Role = "student" | "organizer" | "judge" | "mentor";

/** Người dùng có đúng vai trò cần để mở trang, đăng nhập bằng phiên thật. */
async function signIn(db: PrismaClient, page: Page, role: Role, baseURL: string) {
  const factories = createTestFactories(db, { namespace: `u${randomUUID().slice(0, 8)}` });
  const university = await factories.university();
  const user = await factories.user(
    role === "student"
      ? { universityId: university.id, verificationStatus: "DOMAIN_VERIFIED" }
      : { systemRole: "STAFF" },
  );
  await factories.consentRecord({ userId: user.id, policyVersion: CONSENT_POLICY_VERSION });
  if (role !== "student") {
    const owner = role === "organizer" ? user : await factories.user({ systemRole: "STAFF" });
    const unit = await factories.organizerUnit({ contactUserId: owner.id, status: "APPROVED" });
    await db.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: owner.id, role: "LEAD" },
    });
    if (role !== "organizer") {
      const competition = await factories.competition({
        organizerUnitId: unit.id,
        createdById: owner.id,
        slug: `unsaved-${randomUUID()}`,
        status: "JUDGING",
      });
      await db.invitation.create({
        data: {
          kind: role === "judge" ? "JUDGE" : "MENTOR",
          competitionId: competition.id,
          email: user.email,
          tokenHash: randomUUID().replaceAll("-", "").padEnd(64, "0"),
          createdAt: new Date(),
          status: "ACCEPTED",
          invitedById: owner.id,
          acceptedById: user.id,
          acceptedAt: new Date(),
          coiDeclaredAt: role === "judge" ? new Date() : null,
          expiresAt: new Date(Date.now() + 7 * DAY_MS),
        },
      });
    }
  }
  const { token } = await createSession(db, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "Playwright T-509",
    now: new Date(),
  });
  await page.context().addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL }]);
}

const assignmentBody = (assignmentId: string) => ({
  assignmentId,
  assignmentStatus: "ASSIGNED",
  competitionId: randomUUID(),
  round: {
    roundId: ROUND_ID,
    name: "Vòng chấm thử",
    status: "JUDGING",
    judgingDeadlineAt: new Date(Date.now() + DAY_MS).toISOString(),
  },
  submission: {
    submissionId: randomUUID(),
    submittedVersionNo: 1,
    submittedAt: new Date().toISOString(),
    fields: { abstract: "Bản mô tả" },
    links: [],
    files: [],
  },
  rubric: ["Khả thi", "Sáng tạo", "Tác động"].map((name, index) => ({
    criterionId: randomUUID(),
    name,
    description: null,
    tieBreakPriority: index + 1,
  })),
  score: null,
});

async function mockResults(page: Page) {
  const base = `**/api/v1/organizer/rounds/${ROUND_ID}`;
  await page.route(`${base}/rankings`, (route) =>
    route.fulfill({
      json: {
        data: TEAM_IDS.map((teamId, index) => ({
          teamId,
          teamName: `Đội ${index + 1}`,
          rank: index + 1,
          averageScore: 8 - index,
          tieNeedsDecision: false,
        })),
        tieGroups: [],
      },
    }),
  );
  await page.route(`${base}/results/preview`, (route) =>
    route.fulfill({ json: { stale: false, publicLayer: [], privateLayer: [] } }),
  );
}

interface FormCase {
  readonly name: string;
  readonly role: Role;
  readonly open: (page: Page) => Promise<void>;
  readonly field: (page: Page) => ReturnType<Page["getByLabel"]>;
}

const FORMS: readonly FormCase[] = [
  {
    name: "phiếu chấm",
    role: "judge",
    open: async (page) => {
      const id = randomUUID();
      const body = assignmentBody(id);
      await page.route(`**/api/v1/judge/assignments/${id}`, (route) =>
        route.fulfill({ json: body }),
      );
      await page.goto(`/judge/assignments/${id}`);
    },
    field: (page) => main(page).getByLabel("Nhận xét chung"),
  },
  {
    name: "tạo cuộc thi",
    role: "organizer",
    open: async (page) => {
      await page.goto("/organizer/competitions/new");
    },
    field: (page) => main(page).locator('input[name="title"]'),
  },
  {
    name: "soạn kết quả công bố",
    role: "organizer",
    open: async (page) => {
      await mockResults(page);
      await page.goto(`/organizer/competitions/c-1/results?roundId=${ROUND_ID}`);
    },
    field: (page) =>
      main(page).getByLabel("Nhận xét của Hội đồng chấm cho Đội 1 (chỉ đội này thấy)"),
  },
  {
    name: "tạo đề tài nghiên cứu",
    role: "student",
    open: async (page) => {
      await page.goto("/research/new");
    },
    field: (page) => main(page).getByLabel(/^Tóm tắt/),
  },
  {
    name: "góp ý của cố vấn",
    role: "mentor",
    open: async (page) => {
      const id = randomUUID();
      await page.route(`**/api/v1/mentor/bookings/${id}/submission-draft`, (route) =>
        route.fulfill({
          json: {
            booking: BOOKING,
            submission: null,
          },
        }),
      );
      await page.goto(`/mentor/bookings/${id}`);
    },
    field: (page) => main(page).getByLabel("Nội dung góp ý cho đội"),
  },
];

/** Vào từ một trang trong ứng dụng để nút Quay lại có chỗ quay về. */
async function openAndType(page: Page, form: FormCase) {
  await form.open(page);
  const field = form.field(page);
  await field.click();
  await field.fill(TYPED);
  return field;
}

/** Thử đóng tab: trình duyệt hỏi lại thì chọn ở lại. Trả `true` khi có hỏi. */
async function asksBeforeClosing(page: Page) {
  let isAsked = false;
  page.once("dialog", (dialog) => {
    isAsked = dialog.type() === "beforeunload";
    void dialog.dismiss();
  });
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => isAsked || page.isClosed()).toBe(true);
  return isAsked;
}

const homeLink = (page: Page) => page.getByRole("banner").getByRole("link").first();

async function withDb(run: (db: PrismaClient) => Promise<void>) {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    await run(db);
  } finally {
    await db.$disconnect();
  }
}

for (const form of FORMS) {
  test(`${form.name}: hỏi lại khi rời trang còn nội dung chưa lưu`, async ({
    page,
    baseURL,
  }, info: TestInfo) => {
    await withDb(async (db) => {
      await signIn(db, page, form.role, baseURL!);
      const field = await openAndType(page, form);
      const url = page.url();

      await homeLink(page).click();
      await expect(leaveDialog(page)).toBeVisible();
      await expect(inLeaveDialog(page, "Ở lại")).toBeFocused();
      await expectNoWcagViolations(page, info);
      await info.attach("hoi-lai", { body: await page.screenshot(), contentType: "image/png" });
      await inLeaveDialog(page, "Ở lại").click();
      await expect(leaveDialog(page)).toHaveCount(0);
      expect(page.url()).toBe(url);
      await expect(field).toHaveValue(TYPED);

      expect(await asksBeforeClosing(page), "đóng tab phải được hỏi lại").toBe(true);
      await expect(field).toHaveValue(TYPED);

      await homeLink(page).click();
      await inLeaveDialog(page, "Bỏ thay đổi").click();
      await expect.poll(() => new URL(page.url()).pathname).toBe("/home");
    });
  });
}

test("nút Quay lại hỏi trước khi bỏ nội dung, và lưu xong thì không hỏi nữa", async ({
  page,
  baseURL,
}) => {
  await withDb(async (db) => {
    await signIn(db, page, "student", baseURL!);
    await page.goto("/research");
    await main(page)
      .getByRole("link", { name: /Tạo đề tài/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/research\/new$/);
    const summary = main(page).getByLabel(/^Tóm tắt/);
    await main(page)
      .getByLabel(/^Tên đề tài/)
      .fill("Đề tài thử nhắc rời trang");
    await summary.fill(TYPED);

    await page.evaluate(() => window.history.back());
    await expect(leaveDialog(page)).toBeVisible();
    await inLeaveDialog(page, "Ở lại").click();
    await expect(summary).toHaveValue(TYPED);
    await expect(page).toHaveURL(/\/research\/new$/);

    // Tạo xong chuyển thẳng sang hồ sơ đề tài, không hỏi.
    await main(page).getByRole("button", { name: "Tạo bản nháp" }).click();
    await expect(page).toHaveURL(/\/research\/[0-9a-f-]{36}$/);
    const question = main(page).getByLabel(/^Câu hỏi nghiên cứu/);
    await question.fill(TYPED);
    await homeLink(page).click();
    await inLeaveDialog(page, "Ở lại").click();
    // Hồ sơ tải lại chậm: vừa báo đã lưu mà rời đi ngay thì cũng không được hỏi.
    await page.route(/\/api\/v1\/research-projects\/[0-9a-f-]{36}$/, async (route) => {
      if (route.request().method() === "GET") await new Promise((done) => setTimeout(done, 3000));
      await route.continue();
    });
    await main(page).getByRole("button", { name: "Lưu bản nháp" }).click();
    await expect(page.getByText("Đã lưu bản nháp.")).toBeVisible();
    await homeLink(page).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/home");
    await expect(leaveDialog(page)).toHaveCount(0);
  });
});

test("chưa nhập gì thì rời trang tạo cuộc thi không bị hỏi", async ({ page, baseURL }) => {
  await withDb(async (db) => {
    await signIn(db, page, "organizer", baseURL!);
    await page.goto("/organizer/competitions/new");
    await expect(main(page).locator('select[name="unitId"]')).not.toHaveValue("");
    await homeLink(page).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/home");
  });
});

test("hộp thoại đồ án PBL hỏi lại trước khi đóng mà bỏ thay đổi", async ({
  page,
  baseURL,
}, info) => {
  await withDb(async (db) => {
    await signIn(db, page, "student", baseURL!);
    await page.goto("/me");
    const add = main(page)
      .getByRole("button", { name: /Thêm đồ án/ })
      .first();
    const form = page.getByRole("dialog", { name: "Thêm đồ án học phần (PBL)" });

    await add.click();
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);

    await add.click();
    const title = form.getByLabel(/Tên đồ án/);
    await title.fill(TYPED);
    await page.keyboard.press("Escape");
    await expect(leaveDialog(page)).toBeVisible();
    await expectNoWcagViolations(page, info);
    await page.keyboard.press("Escape");
    await expect(leaveDialog(page)).toHaveCount(0);
    await expect(title).toHaveValue(TYPED);
    expect(await asksBeforeClosing(page), "đóng tab phải được hỏi lại").toBe(true);

    await form.getByRole("button", { name: "Hủy", exact: true }).click();
    await inLeaveDialog(page, "Bỏ thay đổi").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
