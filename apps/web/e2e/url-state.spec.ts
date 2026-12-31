// Bộ lọc, tab và số trang nằm trên đường dẫn: tải lại hoặc bấm Quay lại vẫn thấy đúng danh sách.
import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

const DAY_MS = 86_400_000;

type Role = "ADMIN" | "ORGANIZER" | "STUDENT";
interface Ids {
  readonly unitId: string;
  readonly competitionId: string;
}
interface Screen {
  readonly name: string;
  readonly role: Role;
  readonly path: (ids: Ids) => string;
  /** Đổi bộ lọc như người dùng. */
  readonly change: (page: Page) => Promise<void>;
  /** Dấu hiệu bộ lọc vừa chọn còn nguyên. */
  readonly expectKept: (page: Page) => Promise<void>;
}

async function withDb(run: (db: PrismaClient) => Promise<void>) {
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    await run(db);
  } finally {
    await db.$disconnect();
  }
}

/** ADMIN là Quản trị; ORGANIZER là Chủ trì một đơn vị có một cuộc thi; STUDENT là sinh viên thường. */
async function signIn(page: Page, baseURL: string, role: Role): Promise<Ids> {
  let ids: Ids = { unitId: "", competitionId: "" };
  await withDb(async (db) => {
    const factories = createTestFactories(db, { namespace: `u${randomUUID().slice(0, 8)}` });
    const now = new Date();
    const university = await factories.university();
    const user = await factories.user({
      universityId: university.id,
      verificationStatus: "DOMAIN_VERIFIED",
      systemRole: role === "ADMIN" ? "ADMIN" : "STUDENT",
    });
    await factories.consentRecord({ userId: user.id, policyVersion: CONSENT_POLICY_VERSION });
    if (role === "ORGANIZER") {
      const unit = await factories.organizerUnit({ contactUserId: user.id, status: "APPROVED" });
      await db.organizerMember.create({
        data: { organizerUnitId: unit.id, userId: user.id, role: "LEAD" },
      });
      const competition = await factories.competition({
        organizerUnitId: unit.id,
        createdById: user.id,
        status: "PUBLISHED",
        // Hết hạn đăng ký để không hiện ra ở trang Tạo đội của các test khác dùng chung CSDL.
        registrationDeadline: new Date(now.getTime() - DAY_MS),
      });
      await db.round.create({
        data: {
          competitionId: competition.id,
          seq: 1,
          name: "Vòng thử",
          status: "JUDGING",
          opensAt: new Date(now.getTime() - 3 * DAY_MS),
          submissionDeadline: new Date(now.getTime() - DAY_MS),
        },
      });
      ids = { unitId: unit.id, competitionId: competition.id };
    }
    const { token } = await createSession(db, {
      userId: user.id,
      systemRole: user.systemRole,
      userAgent: "Playwright",
      now,
    });
    await page.context().addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL }]);
  });
  return ids;
}

const main = (page: Page) => page.getByRole("main");
const chip = (page: Page, name: RegExp) => main(page).getByRole("button", { name });
/** Bảng tin có hai bản của cùng bộ lọc theo độ rộng màn hình: chỉ lấy bản đang hiện. */
const field = (page: Page, label: string | RegExp) =>
  main(page).getByLabel(label).filter({ visible: true });

const sortSelect = (page: Page) => main(page).getByRole("combobox", { name: /^Sắp xếp/ });

/** Màn lọc bằng nút: bấm nút, sau đó nút phải còn ở trạng thái đang chọn. */
const byChip = (name: RegExp) => ({
  change: (page: Page) => chip(page, name).click(),
  expectKept: (page: Page) => expect(chip(page, name)).toHaveAttribute("aria-pressed", "true"),
});
/** Màn lọc bằng ô chọn. */
const bySelect = (label: string | RegExp, value: string) => ({
  change: async (page: Page) => {
    await field(page, label).selectOption(value);
  },
  expectKept: (page: Page) => expect(field(page, label)).toHaveValue(value),
});

const SCREENS: readonly Screen[] = [
  {
    name: "Nhật ký hệ thống",
    role: "ADMIN",
    path: () => "/admin/audit-logs",
    change: async (page) => {
      await field(page, "Mã hành động").fill("IDENTITY_VIEWED");
      await chip(page, /^Lọc nhật ký$/).click();
    },
    expectKept: (page) => expect(field(page, "Mã hành động")).toHaveValue("IDENTITY_VIEWED"),
  },
  {
    name: "Tên miền email",
    role: "ADMIN",
    path: () => "/admin/email-domains",
    ...bySelect("Đăng nhập bằng", "GOOGLE"),
  },
  {
    name: "Vai trò hệ thống",
    role: "ADMIN",
    path: () => "/admin/roles",
    ...byChip(/^Sinh viên/),
  },
  {
    name: "Kiểm duyệt, tab Báo cáo",
    role: "ADMIN",
    path: () => "/admin/moderation",
    ...byChip(/^Đã bác bỏ/),
  },
  {
    name: "Kiểm duyệt, tab Khiếu nại",
    role: "ADMIN",
    path: () => "/admin/moderation?tab=appeals",
    ...byChip(/^Đã từ chối/),
  },
  {
    name: "Đơn vị, tab Hồ sơ",
    role: "ADMIN",
    path: () => "/admin/units",
    ...byChip(/^Đã duyệt/),
  },
  {
    name: "Đơn vị, tab Xác minh sinh viên",
    role: "ADMIN",
    path: () => "/admin/units?tab=students",
    ...byChip(/^Đã xác minh thủ công/),
  },
  {
    name: "Hội đồng giám khảo",
    role: "ORGANIZER",
    path: ({ competitionId }) => `/organizer/competitions/${competitionId}/judges?tab=assign`,
    ...bySelect("Lọc trạng thái", "LOCKED"),
  },
  {
    name: "Đội thi, tab Giám sát",
    role: "ORGANIZER",
    path: ({ competitionId }) => `/organizer/competitions/${competitionId}/teams`,
    change: async (page) => {
      await main(page).getByRole("tab", { name: "Giám sát đội" }).click();
      await sortSelect(page).selectOption("name,asc");
    },
    expectKept: async (page) => {
      await expect(main(page).getByRole("tab", { name: "Giám sát đội" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(sortSelect(page)).toHaveValue("name,asc");
    },
  },
  {
    name: "Đơn vị trực thuộc",
    role: "ORGANIZER",
    path: ({ unitId }) => `/organizer/units/${unitId}/child-units`,
    ...byChip(/^Tất cả$/),
  },
  {
    name: "Nghiên cứu khoa học",
    role: "STUDENT",
    path: () => "/research",
    ...bySelect("Trạng thái", "DRAFT"),
  },
  {
    name: "Đội đang tuyển",
    role: "STUDENT",
    path: () => "/teams/recruiting",
    ...bySelect("Số chỗ cần tuyển", "2"),
  },
  {
    name: "Bảng tin",
    role: "STUDENT",
    path: () => "/feed",
    ...bySelect("Sắp xếp", "createdAt,asc"),
  },
];

/** Khung cao bằng cả trang: nút không nằm nửa sau thanh dưới đáy chỉ vì vị trí cuộn. */
async function showWholePage(page: Page) {
  await page.waitForLoadState("networkidle");
  const { width } = page.viewportSize()!;
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width, height });
}

for (const screen of SCREENS) {
  test(`${screen.name}: tải lại và Quay lại vẫn giữ bộ lọc`, async ({
    page,
    baseURL,
  }, testInfo) => {
    const ids = await signIn(page, baseURL!, screen.role);
    await page.goto(screen.path(ids));
    await screen.change(page);
    await screen.expectKept(page);
    await page.reload();
    await screen.expectKept(page);
    await showWholePage(page);
    await expectNoWcagViolations(page, testInfo);

    await page.goto("/notifications");
    await page.goBack();
    await screen.expectKept(page);
  });
}

/** Danh sách tên miền giả có ba trang; mỗi trang một dòng mang số trang để nhận ra. */
async function mockDomainPages(page: Page) {
  await page.route("**/api/v1/admin/email-domains?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const current = Number(query.get("page"));
    return route.fulfill({
      json: {
        data: [
          {
            id: randomUUID(),
            domain: `trang-${current}.udn.vn`,
            universityId: randomUUID(),
            university: { id: randomUUID(), code: "DUT", name: "Trường thử" },
            accountType: "STUDENT",
            provider: "GOOGLE",
            tenantId: null,
            isActive: true,
          },
        ],
        meta: { page: current, size: 1, total: 3, totalPages: 3 },
      },
    });
  });
}

// Bảng (màn rộng) và thẻ (điện thoại) cùng nằm trong trang, chỉ một cái hiện.
const domainRow = (page: Page, current: number) =>
  main(page).getByText(`trang-${current}.udn.vn`).filter({ visible: true }).first();

test("số trang nằm trên đường dẫn, đổi bộ lọc thì về trang 1", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, "ADMIN");
  await mockDomainPages(page);
  await page.goto("/admin/email-domains");
  await expect(domainRow(page, 1)).toBeVisible();
  await chip(page, /^Trang sau$/).click();
  await expect(page).toHaveURL(/[?&]page=2$/);
  await page.reload();
  await expect(domainRow(page, 2)).toBeVisible();

  await field(page, "Đăng nhập bằng").selectOption("GOOGLE");
  await expect(page).toHaveURL(/\/admin\/email-domains\?provider=GOOGLE$/);
  await expect(domainRow(page, 1)).toBeVisible();
});

test("từ khóa tên miền còn trong ô tìm sau khi tải lại", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, "ADMIN");
  await page.goto("/admin/email-domains");
  await field(page, "Tìm tên miền").fill("dut");
  await expect(page).toHaveURL(/\?q=dut$/);
  await page.reload();
  await expect(field(page, "Tìm tên miền")).toHaveValue("dut");
});

test("tên người tìm trong Vai trò không lên đường dẫn", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, "ADMIN");
  await page.goto("/admin/roles");
  const searched = page.waitForRequest((request) => request.url().includes("keyword=Nguyen"));
  await field(page, "Tìm theo tên hoặc email").fill("Nguyen");
  await searched;
  expect(page.url()).not.toContain("Nguyen");
});

test("giá trị lạ trên đường dẫn được bỏ qua", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, "ADMIN");
  await page.goto("/admin/units?unitStatus=LA&unitPage=-3&unitUniversity=abc");
  await expect(
    main(page)
      .getByRole("group", { name: /trạng thái/i })
      .getByRole("button")
      .first(),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(main(page).getByRole("alert")).toHaveCount(0);
});

test("Bảng tin: máy chủ trả sẵn danh sách theo bộ lọc trên đường dẫn", async ({
  page,
  baseURL,
}) => {
  await signIn(page, baseURL!, "STUDENT");
  const prefix = `Ý tưởng ${randomUUID().slice(0, 8)}`;
  await withDb(async (db) => {
    const factories = createTestFactories(db, { namespace: `p${randomUUID().slice(0, 8)}` });
    const author = await factories.user({ verificationStatus: "DOMAIN_VERIFIED" });
    const unit = await factories.organizerUnit({ contactUserId: author.id, status: "APPROVED" });
    const competition = await factories.competition({
      organizerUnitId: unit.id,
      createdById: author.id,
      status: "PUBLISHED",
      registrationDeadline: new Date(Date.now() - DAY_MS),
    });
    await db.feedPost.createMany({
      data: [
        { authorId: author.id, body: `${prefix} đúng cuộc thi`, competitionId: competition.id },
        { authorId: author.id, body: `${prefix} không gắn cuộc thi` },
      ],
    });
    // Chặn lần tải của trình duyệt: nội dung thấy được chỉ có thể do máy chủ trả.
    await page.route("**/api/v1/feed/posts?*", () => undefined);
    await page.goto(`/feed?competition=${competition.id}`);
  });
  await expect(main(page).getByText(`${prefix} đúng cuộc thi`)).toBeVisible();
  await expect(main(page).getByText(`${prefix} không gắn cuộc thi`)).toHaveCount(0);
});
