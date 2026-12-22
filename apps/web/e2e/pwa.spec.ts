// T-130: ứng dụng cài được lên màn hình chính. Cài thật trên Android và iOS 16.4+ phải kiểm bằng thiết bị.
import { expect, test } from "@playwright/test";

test.describe("T-130 · PWA", () => {
  test("manifest đủ điều kiện cài đặt và biểu tượng tải được", async ({ page, request }) => {
    await page.goto("/");
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    const response = await request.get(href ?? "");
    expect(response.headers()["content-type"]).toContain("application/manifest+json");
    const manifest = (await response.json()) as {
      display: string;
      start_url: string;
      icons: { src: string; sizes: string; purpose?: string }[];
    };
    expect(manifest).toMatchObject({ display: "standalone", start_url: "/" });
    expect(manifest.icons.map((icon) => icon.sizes)).toEqual(["192x192", "512x512", "512x512"]);
    for (const icon of manifest.icons) {
      const image = await request.get(icon.src);
      expect(image.headers()["content-type"], icon.src).toBe("image/png");
    }
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
  });
});
