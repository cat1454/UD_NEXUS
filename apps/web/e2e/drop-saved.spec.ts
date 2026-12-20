import { test, expect, randomUUID } from "./m3-student";
test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng");
test("Kênh cũ mở theo ID, bỏ tin ẩn và không đặt lại con trỏ cuối", async ({ page, studentId }) => {
  const msg = (id: string) => ({
    messageId: id,
    alias: "Gió",
    text: "Tin " + id,
    createdAt: new Date().toISOString(),
    isMine: false,
  });
  let reads = 0;
  await page.route("**/api/v1/saved-connections**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/messages")) {
      if (url.searchParams.has("before"))
        return route.fulfill({ json: { data: [msg("1")], nextCursor: null } });
      reads++;
      return route.fulfill({
        json: { data: reads === 1 ? [msg("3"), msg("2")] : [msg("4"), msg("2")], nextCursor: "2" },
      });
    }
    return route.fulfill({
      json:
        url.searchParams.get("savedConnectionId") === studentId
          ? [
              {
                savedConnectionId: studentId,
                peerAlias: "Gió",
                status: "OPEN",
                expiresAt: new Date(Date.now() + 360000).toISOString(),
              },
            ]
          : [],
    });
  });
  await page.goto("/saved-connections/" + studentId);
  const older = page.getByRole("button", { name: "Tải tin nhắn cũ hơn" });
  await expect(page.getByText("Tin 3", { exact: true })).toBeVisible();
  await older.click();
  await expect(page.getByText("Tin 1", { exact: true })).toBeVisible();
  await expect(page.getByText("Tin 4", { exact: true })).toBeVisible({ timeout: 9000 });
  await expect(page.getByText("Tin 3", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Tin 1", { exact: true })).toBeVisible();
  await expect(older).toHaveCount(0);
});
test("Thẻ tổng kết ở trang hai", async ({ page, studentId }) => {
  const path = "**/api/v1/drop-rooms/" + studentId;
  const card = randomUUID();
  await page.route(path, (r) =>
    r.fulfill({
      json: {
        status: "CLOSED",
        serverTime: new Date().toISOString(),
        phaseEndsAt: new Date().toISOString(),
        me: { side: "A" },
      },
    }),
  );
  await page.route(path + "/outcome", (r) =>
    r.fulfill({ json: { outcome: "ENDED", takeawayCardId: card } }),
  );
  await page.route("**/api/v1/me/takeaway-cards**", (route) => {
    const second = new URL(route.request().url()).searchParams.get("page") === "2";
    return route.fulfill({
      json: {
        data: [
          {
            takeawayCardId: second ? card : randomUUID(),
            prompt: second ? "Đề bài trang hai" : "Đề bài cũ",
            ownStatement: "Bài làm",
            pinnedPoints: [],
          },
        ],
        meta: { totalPages: 2 },
      },
    });
  });
  await page.goto("/drop/rooms/" + studentId);
  await expect(page.getByText("Đề bài trang hai")).toBeVisible();
});
