import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { expect, test, type Page, type Request } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { expectNoWcagViolations, expectNoWcagViolationsFullPage } from "./axe";

const APPROVED_UNIT_ID = "01950000-0000-7000-8000-000000000777";
const CREATED_COMPETITION_ID = "01950000-0000-7000-8000-000000000888";

async function fitsViewport(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

function isShellRefresh(request: Request): boolean {
  const headers = request.headers();
  const tree = headers["next-router-state-tree"];
  if (headers["rsc"] !== "1" || tree === undefined) return false;
  return (JSON.parse(decodeURIComponent(tree)) as unknown[])[3] === "refetch";
}

/** CLB phải có Hội Sinh viên trường quản lý (ADR-55), seed gốc chưa có đơn vị nào nên tạo riêng cho E2E. */
async function createParentAssociation(universityId: string): Promise<{ id: string }> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("Cần DATABASE_URL trỏ tới CSDL thử nghiệm");
  const db = createPrismaClient(databaseUrl);
  try {
    return await createTestFactories(db).organizerUnit({
      universityId,
      name: `Hội Sinh viên trường E2E ${Date.now()}-${Math.floor(Math.random() * 10_000)}`,
      unitType: "STUDENT_ASSOCIATION",
      status: "APPROVED",
    });
  } finally {
    await db.$disconnect();
  }
}

async function loginAsOrganizerWithUnit(page: Page) {
  await page.goto("/");
  const origin = new URL(page.url()).origin;
  const loginRes = await page.request.post("/api/v1/auth/dev-login", {
    data: { account: "btc", returnTo: "/organizer" },
    headers: { origin },
  });
  expect(loginRes.ok()).toBe(true);

  const sessionRes = await page.request.get("/api/v1/auth/session");
  expect(sessionRes.ok()).toBe(true);
  const session = (await sessionRes.json()) as { csrfToken?: string };
  const csrfToken = session.csrfToken ?? "";

  const consentRes = await page.request.post("/api/v1/auth/consents", {
    data: { purposes: ["CORE_PROCESSING"], termsVersion: CONSENT_POLICY_VERSION },
    headers: { origin, "x-csrf-token": csrfToken },
  });
  expect(consentRes.ok()).toBe(true);

  const unitsRes = await page.request.get("/api/v1/organizer/units");
  expect(unitsRes.ok()).toBe(true);
  const unitsJson = (await unitsRes.json()) as { data?: { id: string }[] };
  if (!unitsJson.data?.length) {
    const univs = (await (await page.request.get("/api/v1/universities")).json()) as {
      id: string;
    }[];
    const universityId = univs[0]!.id;
    const parent = await createParentAssociation(universityId);
    const createUnitRes = await page.request.post("/api/v1/organizer/units", {
      data: {
        universityId,
        parentUnitId: parent.id,
        name: `Đơn vị E2E ${Date.now()}-${Math.floor(Math.random() * 10_000)}`,
        unitType: "CLUB",
        contactName: "Cán bộ BTC Mẫu",
        contactEmail: "seed.btc@due.edu.vn",
        evidenceUrl: "https://due.udn.vn/minh-chung-btc.pdf",
      },
      headers: { origin, "x-csrf-token": csrfToken },
    });
    expect(createUnitRes.ok()).toBe(true);
  }
}

test.describe("Cổng Ban Tổ Chức (SC-21 & SC-23)", () => {
  test("SC-21 giữ tiêu đề trang hợp lệ và đạt axe cả khi workspace-pending đang khóa menu lúc chuyển trang", async ({
    page,
  }, info) => {
    await loginAsOrganizerWithUnit(page);

    let gate = Promise.resolve();
    await page.route("**/*", async (route) => {
      if (!isShellRefresh(route.request())) return route.continue();
      const released = gate;
      const response = await route.fetch();
      const body = await response.text();
      await released;
      await route.fulfill({ response, body }).catch(() => undefined);
    });

    await page.goto("/organizer");
    const unitLink = page
      .getByRole("main")
      .getByRole("link", { name: /Đăng ký đơn vị|Đơn vị/ })
      .first();
    await expect(unitLink).toBeVisible();

    let release!: () => void;
    gate = new Promise((resolve) => (release = resolve));

    await unitLink.click();
    await expect(page).toHaveURL(/\/organizer\/units\/new$/);
    await expect(page.getByTestId("workspace-pending")).toBeVisible();
    await expect(page).toHaveTitle("Đơn vị tổ chức · UD_NEXUS");
    await fitsViewport(page);
    await expectNoWcagViolations(page, info);

    release();
    await expect(page.getByTestId("workspace-pending")).toHaveCount(0);
    await expect(page).toHaveTitle("Đơn vị tổ chức · UD_NEXUS");
    await expectNoWcagViolationsFullPage(page, info);
  });

  test("SC-23 chỉ có 1 thẻ main của AppShell, tự sinh slug khi gõ từng phím (kể cả chữ Đ), chuyển 3 biểu mẫu và lưu POST → PATCH giữ nguyên 3 vòng", async ({
    page,
  }, info) => {
    await loginAsOrganizerWithUnit(page);

    const postBodies: Record<string, unknown>[] = [];
    const patchBodies: { url: string; body: Record<string, unknown> }[] = [];

    await page.route("**/api/v1/organizer/units**", async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            {
              id: APPROVED_UNIT_ID,
              name: "Đoàn Thanh niên ĐH Kinh tế",
              status: "APPROVED",
            },
          ],
          meta: { page: 1, size: 50, total: 1 },
        }),
      });
    });

    await page.route("**/api/v1/organizer/competitions**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (req.method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ data: [], meta: { page: 1, size: 20, total: 0 } }),
        });
        return;
      }
      if (req.method() === "POST" && url.pathname === "/api/v1/organizer/competitions") {
        const parsed = JSON.parse(req.postData() ?? "{}") as Record<string, unknown>;
        postBodies.push(parsed);
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ id: CREATED_COMPETITION_ID, ...parsed }),
        });
        return;
      }
      if (
        req.method() === "PATCH" &&
        url.pathname === `/api/v1/organizer/competitions/${CREATED_COMPETITION_ID}`
      ) {
        const parsed = JSON.parse(req.postData() ?? "{}") as Record<string, unknown>;
        patchBodies.push({ url: url.pathname, body: parsed });
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ id: CREATED_COMPETITION_ID, ...parsed }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/organizer/competitions/new");
    await expect(page.getByRole("heading", { level: 1, name: "Tạo cuộc thi mới" })).toBeVisible();

    // Mục 4: Chỉ có duy nhất 1 phần tử main (#noi-dung) từ AppShell, không có menu trùng.
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("main")).toHaveAttribute("id", "noi-dung");
    await expect(page.getByRole("navigation", { name: "Điều hướng Ban tổ chức" })).toHaveCount(0);
    await fitsViewport(page);
    await expectNoWcagViolations(page, info);

    const unitSelect = page.locator('select[name="unitId"]');
    await expect(unitSelect).toHaveValue(APPROVED_UNIT_ID);

    // Mục 2: Gõ từng phím với pressSequentially, kiểm tra tự sinh đường dẫn (gồm cả tiếng Việt có dấu & chữ Đ) và sửa tay.
    const titleInput = page.locator('input[name="title"]');
    const slugInput = page.locator('input[name="slug"]');
    const fieldInput = page.locator('input[name="field"]');

    await titleInput.pressSequentially("Demo 2027");
    await expect(slugInput).toHaveValue("demo-2027");

    await titleInput.fill("");
    await titleInput.pressSequentially("Đổi mới Đà Nẵng 2027");
    await expect(slugInput).toHaveValue("doi-moi-da-nang-2027");

    // Kiểm tra báo lỗi tiếng Việt tại ô slug, tự quay về bước 0 và focus đúng ô khi lưu ở bước sau.
    await slugInput.fill("a b");
    await fieldInput.fill("Công nghệ");
    await page.getByRole("button", { name: /Tiếp: Thông tin/ }).click();
    await page.getByRole("button", { name: "Lưu nháp" }).click();
    await expect(page.locator("#field-error-slug")).toContainText("Đường dẫn ngắn chỉ gồm");
    await expect(slugInput).toBeFocused();

    // Sửa tay slug thành demo-rieng rồi đổi tên cuộc thi → slug giữ nguyên demo-rieng.
    await slugInput.fill("demo-rieng");
    await titleInput.fill("");
    await titleInput.pressSequentially("Demo 2027");
    await expect(slugInput).toHaveValue("demo-rieng");

    // Mục 1: Đổi qua các biểu mẫu B01, kiểm tra không mang cấu hình cũ và mẫu Khởi nghiệp có đủ 3 vòng.
    const templateSelect = page.locator('select[name="template"]');
    await templateSelect.selectOption("DIGITAL_TRANSFORMATION");
    await templateSelect.selectOption("HACKATHON_48H");
    await templateSelect.selectOption("STARTUP_3_ROUNDS");

    await page.getByRole("button", { name: /Tiếp: Thông tin/ }).click();
    await fitsViewport(page);
    await page.getByRole("button", { name: /Tiếp: Vòng thi/ }).click();
    await expect(page.locator("fieldset")).toHaveCount(3);
    await expect(page.locator('input[value="Vòng 1: Sơ loại ý tưởng"]')).toBeVisible();
    await expect(page.locator('input[value="Vòng 2: Phát triển mô hình"]')).toBeVisible();
    await expect(page.locator('input[value="Vòng 3: Chung kết gọi vốn"]')).toBeVisible();

    await page.getByRole("button", { name: /Tiếp: Tiêu chí chấm/ }).click();
    await page.getByRole("button", { name: /Tiếp: Phiên ghép đội/ }).click();
    await page.getByRole("button", { name: /Tiếp: Xem lại/ }).click();
    await expect(page.getByRole("heading", { name: "3 vòng thi" })).toBeVisible();

    // Lưu lần 1 (POST): gửi đủ 3 vòng với template STARTUP_3_ROUNDS.
    await page.getByRole("button", { name: "Lưu cuộc thi nháp" }).click();
    await expect(page.getByText("Bản nháp đã được lưu.")).toBeVisible();
    expect(postBodies).toHaveLength(1);
    expect(postBodies[0]?.unitId).toBe(APPROVED_UNIT_ID);
    expect(postBodies[0]?.template).toBe("STARTUP_3_ROUNDS");
    expect(postBodies[0]?.slug).toBe("demo-rieng");
    expect(Array.isArray(postBodies[0]?.rounds) && postBodies[0]?.rounds.length).toBe(3);

    // Quay về bước 0 sửa riêng tiêu đề rồi lưu lần 2 (PATCH): giữ nguyên ID, không gửi unitId, giữ đủ 3 vòng.
    for (let i = 0; i < 5; i += 1) {
      await page.getByRole("button", { name: "← Quay lại" }).click();
    }
    await expect(unitSelect).toBeDisabled();
    await titleInput.fill("Khởi nghiệp Liên trường 2027");
    await expect(slugInput).toHaveValue("demo-rieng");

    await page.getByRole("button", { name: /Tiếp: Thông tin/ }).click();
    await page.getByRole("button", { name: "Lưu nháp" }).click();
    await expect(page.getByText("Bản nháp đã được lưu.")).toBeVisible();
    expect(patchBodies).toHaveLength(1);
    expect(patchBodies[0]?.url).toBe(`/api/v1/organizer/competitions/${CREATED_COMPETITION_ID}`);
    expect("unitId" in (patchBodies[0]?.body ?? {})).toBe(false);
    expect(patchBodies[0]?.body.title).toBe("Khởi nghiệp Liên trường 2027");
    expect(Array.isArray(patchBodies[0]?.body.rounds) && patchBodies[0]?.body.rounds.length).toBe(
      3,
    );

    // Nếu người dùng đã chỉnh vòng thi, đổi biểu mẫu hiện hộp thoại xác nhận trước khi ghi đè.
    await page.getByRole("button", { name: /Tiếp: Vòng thi/ }).click();
    const firstRoundName = page.locator("fieldset").first().locator("input").first();
    await firstRoundName.fill("Vòng 1 tùy chỉnh riêng");
    await page.getByRole("button", { name: "← Quay lại" }).click();
    await page.getByRole("button", { name: "← Quay lại" }).click();
    await templateSelect.selectOption("HACKATHON_48H");
    await expect(page.getByRole("dialog")).toContainText("Áp dụng vòng thi từ biểu mẫu mới?");
    await page.getByRole("button", { name: "Giữ vòng hiện tại" }).click();
    await expect(templateSelect).toHaveValue("STARTUP_3_ROUNDS");
  });

  test("SC-22 và SC-41 đạt WCAG 2.2 AA (axe), không tràn ngang và dẫn đúng returnTo cho khách", async ({
    page,
  }, info) => {
    const validToken = "a".repeat(48);
    await page.route(`**/api/v1/invitations/${validToken}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          kind: "ORGANIZER_MEMBER",
          targetName: "Đoàn Thanh niên ĐH Kinh tế",
          expiresAt: "2027-01-20T00:00:00.000Z",
        }),
      });
    });

    await page.goto(`/invitations/${validToken}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Đoàn Thanh niên ĐH Kinh tế" }),
    ).toBeVisible();
    await expect(page.getByText("Thành viên Ban tổ chức", { exact: true })).toBeVisible();
    await fitsViewport(page);
    await expectNoWcagViolations(page, info);

    await expect(page.getByRole("button", { name: "Chấp nhận lời mời" })).toHaveCount(0);
    const loginLink = page.getByRole("link", { name: "Đăng nhập để chấp nhận" });
    await expect(loginLink).toBeVisible();
    await expect(loginLink).toHaveAttribute(
      "href",
      `/login?returnTo=${encodeURIComponent(`/invitations/${validToken}`)}`,
    );
    await expectNoWcagViolations(page, info);

    await loginAsOrganizerWithUnit(page);
    const unitsRes = await page.request.get("/api/v1/organizer/units");
    const unitsJson = (await unitsRes.json()) as { data: { id: string }[] };
    const myUnitId = unitsJson.data[0]!.id;

    await page.goto(`/organizer/units/${myUnitId}/members`);
    await expect(page.getByRole("heading", { level: 1, name: /^Thành viên/ })).toBeVisible();
    await fitsViewport(page);
    await expectNoWcagViolations(page, info);
  });
});
