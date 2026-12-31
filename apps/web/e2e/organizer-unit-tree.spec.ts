import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

// Cây đơn vị (T-433, T-543, ADR-55): Quản trị cấp đơn vị đứng đầu nhánh, cấp trên trực tiếp duyệt cấp dưới.
// Chạy thật trên PostgreSQL.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

/** Mỗi ca mở hai tài khoản và quét axe nhiều lần ở hai khung nhìn, dài hơn hạn mặc định trên máy chậm. */
const MULTI_ACTOR_TIMEOUT_MS = 60_000;

// Khung đủ cao để cả trang nằm trên thanh điều hướng cố định: nút bị thanh này che một phần ở vị trí cuộn
// bất kỳ sẽ bị axe báo target-size dù cuộn tới là bấm được.
const VIEWPORTS = [
  { width: 375, height: 2000 },
  { width: 1280, height: 1600 },
] as const;

async function openAs(
  browser: Browser,
  db: PrismaClient,
  baseURL: string,
  user: { id: string; systemRole: string },
): Promise<{ context: BrowserContext; page: Page }> {
  const now = new Date();
  await db.consentRecord.create({
    data: {
      userId: user.id,
      purpose: "CORE_PROCESSING",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    },
  });
  const session = await createSession(db, {
    userId: user.id,
    systemRole: user.systemRole,
    now,
    userAgent: "Playwright T-433",
  });
  const context = await browser.newContext();
  await context.addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);
  return { context, page: await context.newPage() };
}

async function expectAccessible(page: Page, info: Parameters<typeof expectNoWcagViolations>[1]) {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expectNoWcagViolations(page, info);
  }
}

interface Registration {
  readonly universityId: string;
  readonly unitType: string;
  readonly parentName: string;
  readonly name: string;
}

async function register(page: Page, unit: Registration) {
  await page.goto("/organizer/units/new");
  await page.getByLabel(/^Trường trực thuộc/).selectOption(unit.universityId);
  await page.getByLabel(/^Loại đơn vị/).selectOption(unit.unitType);
  await page.getByLabel(/^Đơn vị quản lý trực tiếp/).selectOption({ label: unit.parentName });
  await page.getByLabel(/^Tên đơn vị/).fill(unit.name);
  await page.getByLabel(/^Người phụ trách/).fill("Nguyễn Văn An");
  await page.getByLabel(/^Email liên hệ/).fill("don-vi@example.edu.vn");
  await page.getByRole("radio", { name: "Dán đường dẫn" }).check();
  await page.getByLabel(/^Đường dẫn minh chứng/).fill("https://example.edu.vn/minh-chung");
  await page.getByRole("button", { name: "Gửi đăng ký đơn vị" }).click();
  await expect(page.getByRole("heading", { name: unit.name })).toBeVisible();
}

async function approve(page: Page, parentId: string, childName: string) {
  await page.goto(`/organizer/units/${parentId}/child-units`);
  await page.getByRole("button", { name: `Duyệt ${childName}` }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("Minh chứng hợp lệ");
  await dialog.getByRole("button", { name: "Duyệt đơn vị" }).click();
  await expect(page.getByText(`Đã duyệt đơn vị ${childName}.`)).toBeVisible();
}

/**
 * Chỉ có một Đoàn cấp ĐHĐN, mà CSDL thử nghiệm đã seed sẵn. Đổi tạm loại của đơn vị seed để cấp được đơn
 * vị mới; hàm trả về đổi lại như cũ.
 */
async function releaseUnionRoot(db: PrismaClient): Promise<() => Promise<void>> {
  const isRoot = {
    unitType: "YOUTH_UNION",
    universityId: null,
    parentId: null,
    status: "APPROVED",
  };
  const seeded = await db.organizerUnit.findMany({ where: isRoot, select: { id: true } });
  const setType = (unitType: string) =>
    db.organizerUnit.updateMany({
      where: { id: { in: seeded.map(({ id }) => id) } },
      data: { unitType },
    });
  await setType("EQUIVALENT_UNIT");
  return async () => {
    await db.organizerUnit.updateMany({ where: isRoot, data: { unitType: "EQUIVALENT_UNIT" } });
    await setType("YOUTH_UNION");
  };
}

test("Quản trị cấp Đoàn ĐHĐN, Đoàn ĐHĐN duyệt Đoàn trường, Đoàn trường duyệt Liên chi Đoàn, Liên chi Đoàn tạo cuộc thi", async ({
  browser,
  baseURL,
}, info) => {
  test.skip(info.project.name !== "chromium-desktop", "Chỉ một Đoàn cấp ĐHĐN nên chạy một lần");
  test.setTimeout(90_000);
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !baseURL) throw new Error("Cần DATABASE_URL và baseURL");
  const db = createPrismaClient(databaseUrl);
  const contexts: BrowserContext[] = [];
  const restoreRoot = await releaseUnionRoot(db);
  try {
    const factories = createTestFactories(db);
    const university = await factories.university();
    const [rootLead, schoolLead, branchLead] = [
      await factories.user(),
      await factories.user(),
      await factories.user(),
    ];
    const open = async (user: { id: string; systemRole: string }) => {
      const opened = await openAs(browser, db, baseURL, user);
      contexts.push(opened.context);
      return opened.page;
    };
    const rootName = `Đoàn Thanh niên ĐHĐN ${university.code}`;
    const schoolName = `Đoàn trường ${university.code}`;
    const branchName = `Liên chi Đoàn CNTT ${university.code}`;
    const idOf = async (name: string) =>
      (await db.organizerUnit.findFirstOrThrow({ where: { name } })).id;

    const admin = await open(await factories.user({ systemRole: "ADMIN" }));
    await admin.goto("/admin/units");
    await admin.getByRole("button", { name: "Cấp đơn vị" }).click();
    const dialog = admin.getByRole("dialog");
    await dialog.getByRole("button", { name: "Cấp đơn vị" }).click();
    await expect(dialog.getByText("Nhập tên đơn vị.")).toBeVisible();
    await expect(dialog.getByText("Nhập email hợp lệ.")).toBeVisible();
    await expectAccessible(admin, info);
    await dialog.getByLabel(/^Loại đơn vị/).selectOption("YOUTH_UNION");
    await dialog.getByLabel(/^Tên đơn vị/).fill(rootName);
    await dialog.getByLabel(/^Họ tên người phụ trách/).fill("Trần Thị Bình");
    await dialog.getByLabel(/^Email người phụ trách/).fill(rootLead.email);
    await expect(dialog.getByText("Nhập tên đơn vị.")).toHaveCount(0);
    await expect(dialog.getByText("Nhập email hợp lệ.")).toHaveCount(0);
    await admin.screenshot({ path: info.outputPath("cap-don-vi.png") });
    await dialog.getByRole("button", { name: "Cấp đơn vị" }).click();
    await expect(admin.getByText(`Đã cấp ${rootName}.`)).toBeVisible();
    await expect(
      admin.getByText(`Chờ ${rootLead.email} nhận lời mời Chủ trì.`).filter({ visible: true }),
    ).toBeVisible();

    const root = await open(rootLead);
    await root.goto("/invitations");
    await root.getByRole("button", { name: new RegExp(`${rootName}$`) }).click();
    await expect(root.getByText(`Đã nhận lời mời: ${rootName}`)).toBeVisible();

    const school = await open(schoolLead);
    await register(school, {
      universityId: university.id,
      unitType: "YOUTH_UNION",
      parentName: rootName,
      name: schoolName,
    });
    await approve(root, await idOf(rootName), schoolName);

    const branch = await open(branchLead);
    await register(branch, {
      universityId: university.id,
      unitType: "YOUTH_UNION_BRANCH",
      parentName: schoolName,
      name: branchName,
    });
    await approve(school, await idOf(schoolName), branchName);

    await branch.goto("/organizer/competitions/new");
    await expect(branch.locator('select[name="unitId"]')).toHaveValue(await idOf(branchName));
    await branch.locator('input[name="title"]').fill(`Cuộc thi ${university.code}`);
    await branch.locator('input[name="field"]').fill("Công nghệ");
    await branch.getByRole("button", { name: /Tiếp: Thông tin/ }).click();
    await branch.getByRole("button", { name: "Lưu nháp" }).click();
    await expect(branch.getByText("Bản nháp đã được lưu.")).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await restoreRoot();
    await db.$disconnect();
  }
});

test("Quản trị tạm dừng rồi mở lại đơn vị kèm lý do, đơn vị thấy lý do và không tạo được cuộc thi", async ({
  browser,
  baseURL,
}, info) => {
  test.setTimeout(MULTI_ACTOR_TIMEOUT_MS);
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !baseURL) throw new Error("Cần DATABASE_URL và baseURL");
  const db = createPrismaClient(databaseUrl);
  const contexts: BrowserContext[] = [];
  try {
    const factories = createTestFactories(db);
    const university = await factories.university();
    const lead = await factories.user();
    const unitName = `Hội Sinh viên trường ${university.code}`;
    const unit = await factories.organizerUnit({
      universityId: university.id,
      name: unitName,
      unitType: "STUDENT_ASSOCIATION",
      status: "APPROVED",
      contactUserId: lead.id,
    });
    await db.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: lead.id, role: "LEAD" },
    });
    const admin = await openAs(browser, db, baseURL, await factories.user({ systemRole: "ADMIN" }));
    contexts.push(admin.context);
    const { page } = admin;
    await page.goto(`/admin/units?unitStatus=APPROVED&unitUniversity=${university.id}`);

    async function submitReason(action: "Tạm dừng" | "Mở lại", reason: string, done: string) {
      await page.getByRole("button", { name: `${action} ${unitName}` }).click();
      const dialog = page.getByRole("dialog");
      const confirm = dialog.getByRole("button", { name: `${action} đơn vị` });
      await expect(confirm).toBeDisabled();
      await dialog.getByRole("textbox").fill(reason);
      await expectAccessible(page, info);
      await confirm.click();
      await expect(page.getByText(done)).toBeVisible();
    }

    // Nhãn nút phải nằm trên một dòng ở màn rộng.
    await page.setViewportSize({ width: 1280, height: 800 });
    const suspend = page.getByRole("button", { name: `Tạm dừng ${unitName}` });
    expect((await suspend.boundingBox())?.height).toBeLessThanOrEqual(44);
    await submitReason("Tạm dừng", "Đang kiện toàn nhân sự", `Đã tạm dừng ${unitName}.`);
    await expect(page.getByText("Đang tạm dừng").filter({ visible: true })).toBeVisible();
    await expectAccessible(page, info);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({ path: info.outputPath("tam-dung.png") });

    const member = await openAs(browser, db, baseURL, lead);
    contexts.push(member.context);
    await member.page.goto("/organizer/units/new");
    await expect(member.page.getByText("Đang kiện toàn nhân sự")).toBeVisible();
    const createLink = member.page.getByRole("main").getByRole("link", { name: "Tạo cuộc thi" });
    await expect(createLink).toHaveCount(0);
    await expectAccessible(member.page, info);

    await submitReason("Mở lại", "Đã kiện toàn nhân sự", `Đã mở lại ${unitName}.`);
    await member.page.reload();
    await expect(createLink).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await db.$disconnect();
  }
});

test("CLB chọn Hội Sinh viên trường khi đăng ký rồi Chủ trì Hội duyệt hồ sơ", async ({
  browser,
  baseURL,
}, info) => {
  test.setTimeout(MULTI_ACTOR_TIMEOUT_MS);
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !baseURL) throw new Error("Cần DATABASE_URL và baseURL");
  const db = createPrismaClient(databaseUrl);
  const contexts: BrowserContext[] = [];
  try {
    const factories = createTestFactories(db);
    const university = await factories.university();
    const [representative, lead] = [await factories.user(), await factories.user()];
    const associationName = `Hội Sinh viên trường ${university.code}`;
    const clubName = `CLB Robotics ${university.code}`;
    const facultyName = `Khoa Điện ${university.code}`;
    const association = await factories.organizerUnit({
      universityId: university.id,
      name: associationName,
      unitType: "STUDENT_ASSOCIATION",
      status: "APPROVED",
      contactUserId: lead.id,
    });
    const faculty = await factories.organizerUnit({
      universityId: university.id,
      name: facultyName,
      unitType: "FACULTY",
      status: "APPROVED",
    });
    await db.organizerMember.createMany({
      data: [
        { organizerUnitId: association.id, userId: lead.id, role: "LEAD" },
        { organizerUnitId: faculty.id, userId: lead.id, role: "COLLABORATOR" },
      ],
    });

    const club = await openAs(browser, db, baseURL, representative);
    contexts.push(club.context);
    await club.page.goto("/organizer/units/new");
    await club.page.getByLabel(/^Trường trực thuộc/).selectOption(university.id);
    // Trường này chưa có Đoàn trường nên Liên chi Đoàn được báo cần có đơn vị nào trước.
    await club.page.getByLabel(/^Loại đơn vị/).selectOption("YOUTH_UNION_BRANCH");
    await expect(club.page.getByText("Đoàn trường cần đăng ký và được duyệt trước.")).toBeVisible();
    await club.page.getByLabel(/^Loại đơn vị/).selectOption("CLUB");
    await club.page
      .getByLabel(/^Đơn vị quản lý trực tiếp/)
      .selectOption({ label: associationName });
    await expect(
      club.page.getByText(`${associationName} sẽ duyệt hồ sơ. Nếu chưa có quyết định`),
    ).toBeVisible();
    await club.page.getByLabel(/^Tên đơn vị/).fill(clubName);
    await club.page.getByLabel(/^Người phụ trách/).fill("Nguyễn Văn An");
    await club.page.getByLabel(/^Email liên hệ/).fill("clb@example.edu.vn");
    await club.page.getByRole("radio", { name: "Dán đường dẫn" }).check();
    await club.page.getByLabel(/^Đường dẫn minh chứng/).fill("https://example.edu.vn/minh-chung");
    await expectAccessible(club.page, info);
    await club.page.getByRole("button", { name: "Gửi đăng ký đơn vị" }).click();
    await expect(
      club.page.getByRole("listitem").getByText(`Đang chờ ${associationName} duyệt.`),
    ).toBeVisible();

    const parent = await openAs(browser, db, baseURL, lead);
    contexts.push(parent.context);
    await parent.page.goto(`/organizer/units/${association.id}/child-units`);
    await expect(parent.page.getByText("Hội Sinh viên · Bạn là Chủ trì")).toBeVisible();
    await expect(parent.page.getByRole("heading", { name: clubName })).toBeVisible();
    await expect(parent.page.getByText(/· còn 1[45] ngày$/)).toBeVisible();
    await expectAccessible(parent.page, info);
    await parent.page.setViewportSize({ width: 1280, height: 720 });
    await parent.page.screenshot({ path: info.outputPath("hang-cho-duyet.png") });

    await parent.page.getByRole("button", { name: `Duyệt ${clubName}` }).click();
    const dialog = parent.page.getByRole("dialog");
    const confirm = dialog.getByRole("button", { name: "Duyệt đơn vị" });
    await expect(confirm).toBeDisabled();
    await dialog.getByRole("textbox").fill("Minh chứng hợp lệ");
    await expectNoWcagViolations(parent.page, info);
    await confirm.click();
    await expect(parent.page.getByText(`Đã duyệt đơn vị ${clubName}.`)).toBeVisible();
    await expect(parent.page.getByText("Không có hồ sơ chờ duyệt")).toBeVisible();

    // Đổi sang đơn vị khác thì tên và vai trò đổi theo.
    await parent.page.getByLabel("Chuyển đơn vị").selectOption(faculty.id);
    await expect(parent.page).toHaveURL(new RegExp(`/organizer/units/${faculty.id}/members$`));
    await expect(parent.page.getByText("Khoa / Bộ môn · Bạn là Cộng tác viên")).toBeVisible();

    await club.page.reload();
    await expect(
      club.page.getByRole("main").getByRole("link", { name: "Tạo cuộc thi" }),
    ).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await db.$disconnect();
  }
});

test("Quản trị gắn đơn vị quản lý cho đơn vị đăng ký trước khi có cây đơn vị", async ({
  browser,
  baseURL,
}, info) => {
  test.setTimeout(MULTI_ACTOR_TIMEOUT_MS);
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !baseURL) throw new Error("Cần DATABASE_URL và baseURL");
  const db = createPrismaClient(databaseUrl);
  let context: BrowserContext | undefined;
  try {
    const factories = createTestFactories(db);
    const university = await factories.university();
    const shared = { universityId: university.id, status: "APPROVED" };
    const associationName = `Hội Sinh viên trường ${university.code}`;
    const clubName = `CLB Cơ khí ${university.code}`;
    const association = await factories.organizerUnit({
      ...shared,
      name: associationName,
      unitType: "STUDENT_ASSOCIATION",
    });
    const club = await factories.organizerUnit({ ...shared, name: clubName, unitType: "CLUB" });

    const admin = await openAs(browser, db, baseURL, await factories.user({ systemRole: "ADMIN" }));
    context = admin.context;
    const { page } = admin;
    await page.goto("/admin/units");
    await page.getByRole("button", { name: /^Đã duyệt/ }).click();
    await page.getByLabel(/^Trường/).selectOption(university.id);
    await page.getByRole("button", { name: `Gắn đơn vị quản lý cho ${clubName}` }).click();
    const dialog = page.getByRole("dialog");
    const confirm = dialog.getByRole("button", { name: "Gắn đơn vị quản lý" });
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel(/^Đơn vị quản lý trực tiếp/).selectOption({ label: associationName });
    await expectAccessible(page, info);
    await confirm.click();
    await expect(page.getByText(`${clubName} giờ trực thuộc ${associationName}.`)).toBeVisible();
    // Bảng (màn rộng) và thẻ (điện thoại) cùng nằm trong DOM, chỉ một bản hiện ra.
    await expect(
      page.getByText(`Trực thuộc ${associationName}`, { exact: true }).filter({ visible: true }),
    ).toHaveCount(1);
    await expectAccessible(page, info);
    expect(await db.organizerUnit.findUniqueOrThrow({ where: { id: club.id } })).toMatchObject({
      parentId: association.id,
    });
  } finally {
    await context?.close();
    await db.$disconnect();
  }
});
