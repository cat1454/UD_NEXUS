import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

async function fitsViewport(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

const NOW_ISO = new Date("2026-12-16T10:00:00.000Z").toISOString();
const URGENT_DEADLINE = new Date("2026-12-17T18:00:00.000Z").toISOString(); // +32h (< 72h)
const NORMAL_DEADLINE = new Date("2026-12-26T10:00:00.000Z").toISOString(); // +10 ngày

const SAMPLE_ITEMS = [
  {
    id: "01940000-0000-7000-8000-000000000001",
    slug: "ud-hackathon-xanh-2026",
    title: "Hackathon Đà Nẵng Xanh 2026",
    template: "HACKATHON_48H",
    status: "PUBLISHED",
    field: "Công nghệ & Dữ liệu",
    registrationDeadline: URGENT_DEADLINE,
    interSchoolRequirement: {
      minTeamSize: 3,
      maxTeamSize: 5,
      minUniversities: 2,
    },
    nextDropSessionAt: "2026-12-17T13:00:00.000Z",
    organizerUnit: {
      id: "01940000-0000-7000-8000-000000000010",
      name: "Đoàn Thanh niên ĐH Bách khoa",
      unitType: "YOUTH_UNION",
      university: {
        id: "01940000-0000-7000-8000-000000000020",
        code: "DUT",
        name: "Trường Đại học Bách khoa - ĐHĐN",
      },
    },
  },
  {
    id: "01940000-0000-7000-8000-000000000002",
    slug: "khoi-nghiep-sv-udn-2026",
    title: "Khởi nghiệp Sinh viên ĐHĐN 2026",
    template: "STARTUP_3_ROUNDS",
    status: "JUDGING",
    field: "Khởi nghiệp",
    registrationDeadline: NORMAL_DEADLINE,
    interSchoolRequirement: {
      minTeamSize: 3,
      maxTeamSize: 5,
      minUniversities: 2,
    },
    nextDropSessionAt: null,
    organizerUnit: {
      id: "01940000-0000-7000-8000-000000000011",
      name: "CLB Khởi nghiệp DUE",
      unitType: "CLUB",
      university: {
        id: "01940000-0000-7000-8000-000000000021",
        code: "DUE",
        name: "Trường Đại học Kinh tế - ĐHĐN",
      },
    },
  },
];

test("SC-01 hiển thị đủ 4 chỉ số, cảnh báo < 72h và đạt chuẩn WCAG 2.2 AA trên mobile & desktop", async ({
  page,
}, info) => {
  await page.route("**/api/v1/competitions*", async (route) => {
    const url = new URL(route.request().url());
    const status = url.searchParams.get("status");
    const keyword = url.searchParams.get("keyword")?.toLowerCase() ?? "";
    const filtered = SAMPLE_ITEMS.filter((item) => {
      if (status && item.status !== status) return false;
      if (keyword && !item.title.toLowerCase().includes(keyword)) return false;
      return true;
    });
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "application/json",
        Date: new Date(NOW_ISO).toUTCString(),
      },
      body: JSON.stringify({
        data: filtered,
        meta: {
          page: Number(url.searchParams.get("page") ?? 1),
          size: Number(url.searchParams.get("size") ?? 20),
          total: filtered.length,
          totalPages: filtered.length === 0 ? 0 : 1,
        },
      }),
    });
  });

  await page.goto("/competitions");
  await expect(page.getByRole("heading", { name: "Cổng thông tin cuộc thi" })).toBeVisible();

  const cardLink = page.getByRole("link", { name: "Hackathon Đà Nẵng Xanh 2026" });
  await expect(cardLink).toBeVisible();
  await expect(cardLink).toHaveAttribute("href", "/competitions/ud-hackathon-xanh-2026");

  // Cảnh báo < 72 giờ có cả biểu tượng và chữ
  await expect(page.getByText("Dưới 72 giờ")).toBeVisible();
  await expect(page.getByText("Bắt buộc ≥ 2 trường · Quy mô 3–5 thành viên").first()).toBeVisible();
  await expect(page.getByText(/Phiên ghép đội kế tiếp:.*GMT\+7/).first()).toBeVisible();

  // Không tràn ngang trên cả 375 px lẫn 1280 px
  await fitsViewport(page);
  await expectNoWcagViolations(page, info);

  // Kiểm tra không có chữ thừa ở phân trang và không còn nút "Áp dụng lĩnh vực"
  await expect(page.getByText("Đang ở trang đầu")).toHaveCount(0);
  await expect(page.getByText("Đang ở trang cuối")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Áp dụng lĩnh vực" })).toHaveCount(0);
});

test("SC-01 lọc, giữ bộ lọc khi F5, chuyển trang, trạng thái trống và lỗi thử lại", async ({
  page,
}) => {
  let shouldFail = false;

  await page.route("**/api/v1/competitions*", async (route) => {
    if (shouldFail) {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            message: "Dịch vụ tạm thời bận.",
            hint: "Vui lòng thử lại sau ít phút.",
            correlationId: "e2e-corr-503",
          },
        }),
      });
      return;
    }

    const url = new URL(route.request().url());
    const keyword = url.searchParams.get("keyword")?.toLowerCase() ?? "";
    const pageNum = Number(url.searchParams.get("page") ?? 1);
    const filtered = SAMPLE_ITEMS.filter(
      (item) => keyword === "" || item.title.toLowerCase().includes(keyword),
    );

    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "application/json",
        Date: new Date(NOW_ISO).toUTCString(),
      },
      body: JSON.stringify({
        data: filtered,
        meta: {
          page: pageNum,
          size: 20,
          total: filtered.length === 0 ? 0 : 25,
          totalPages: filtered.length === 0 ? 0 : 2,
        },
      }),
    });
  });

  await page.goto("/competitions");
  await expect(page.getByRole("link", { name: "Hackathon Đà Nẵng Xanh 2026" })).toBeVisible();

  // Chuyển sang trang 2 và kiểm tra nút phân trang disable sạch sẽ
  await expect(page.getByRole("button", { name: "Trang trước" })).toBeDisabled();
  await page.getByRole("button", { name: "Trang sau" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByRole("button", { name: "Trang sau" })).toBeDisabled();

  // Tìm kiếm từ khóa không tồn tại -> Trạng thái trống + Xóa bộ lọc
  await page.getByLabel("Tìm kiếm cuộc thi").fill("Không tồn tại XYZ");
  await page.getByRole("button", { name: "Tìm kiếm" }).click();
  await expect(page).toHaveURL(/keyword=/);
  await expect(page.getByText("Chưa có cuộc thi phù hợp bộ lọc")).toBeVisible();

  // F5 vẫn giữ bộ lọc trên URL
  await page.reload();
  await expect(page.getByText("Chưa có cuộc thi phù hợp bộ lọc")).toBeVisible();

  // Bấm Xóa bộ lọc
  await page
    .getByRole("region", { name: "Danh sách cuộc thi" })
    .getByRole("button", { name: "Xóa bộ lọc" })
    .click();
  await expect(page).toHaveURL(/\/competitions$/);
  await expect(page.getByRole("link", { name: "Hackathon Đà Nẵng Xanh 2026" })).toBeVisible();

  // Kiểm tra trạng thái lỗi + nút Thử lại
  shouldFail = true;
  await page.getByRole("button", { name: "Đang mở đăng ký" }).click();
  await expect(
    page.getByRole("region", { name: "Danh sách cuộc thi" }).getByRole("alert"),
  ).toContainText("Dịch vụ tạm thời bận.");

  shouldFail = false;
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByRole("link", { name: "Hackathon Đà Nẵng Xanh 2026" })).toBeVisible();
});
