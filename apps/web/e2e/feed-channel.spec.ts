import { test, expect, mockJoin, randomUUID } from "./m3-student";
test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng");
test("Chuyển tab chậm không gắn Bỏ qua lên kênh đang mở", async ({ page, studentId }) => {
  let ready = () => {};
  const request = new Promise<void>((resolve) => {
    ready = resolve;
  });
  let release = () => {};
  await page.route("**/api/v1/connections?**", async (route) => {
    // Chỉ giữ yêu cầu danh sách (size=20); yêu cầu đếm số trên tab (size=1) trả ngay.
    const url = route.request().url();
    const incoming = url.includes("INCOMING") && url.includes("size=20");
    if (incoming)
      await new Promise<void>((done) => {
        release = done;
        ready();
      });
    await route.fulfill({
      json: {
        data: [{ connectionId: studentId, status: "OPEN", peerAlias: "Gió" }],
        meta: { page: 1, totalPages: 1, total: 1, size: 20 },
      },
    });
  });
  await page.goto("/connections");
  await expect(page.getByText("Gió")).toBeVisible();

  await page.getByRole("tab", { name: /^Yêu cầu đến/ }).click();
  await request;
  await expect(page.getByText("Gió")).toHaveCount(0);
  release();
  await expect(page.getByText("Gió")).toBeVisible();
  await expect(page.getByRole("button", { name: "Bỏ qua" })).toHaveCount(0);
});
test("Kết quả OPEN cũ không che danh tính và kênh đã lộ diện vẫn cho rời", async ({
  page,
  studentId,
}) => {
  const base = "**/api/v1/connections/" + studentId;
  let emit: ReturnType<typeof mockJoin> | undefined;
  await page.routeWebSocket("**/socket.io/**", (ws) => {
    emit = mockJoin(ws, "connections");
  });
  let hold = false;
  let revealed = false;
  let ready = () => {};
  const pending = new Promise<void>((resolve) => {
    ready = resolve;
  });
  let release = () => {};
  await page.route(base, async (route) => {
    const json = {
      connectionId: studentId,
      peerAlias: "Gió",
      status: revealed ? "REVEALED" : "OPEN",
      serverTime: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 300000).toISOString(),
      revealed,
      peerIdentity: revealed
        ? { displayName: "Người dùng thử", university: "DUT", contactEmail: "tester@example.org" }
        : null,
    };
    if (hold)
      await new Promise<void>((done) => {
        release = done;
        ready();
      });
    await route.fulfill({ json });
  });
  await page.route(base + "/messages**", (r) =>
    r.fulfill({ json: { data: [], nextCursor: null } }),
  );
  await page.goto("/connections/" + studentId);
  await expect(page.locator('[data-connection="online"]')).toHaveCount(1);
  const update = () =>
    emit?.("channel_status_changed", {
      channelType: "FEED",
      channelId: studentId,
      status: "REVEALED",
    });
  hold = true;
  update();
  await pending;
  hold = false;
  revealed = true;
  update();
  const peer = page.getByRole("main").getByText("Người dùng thử", { exact: true }).first();
  await expect(peer).toBeVisible();
  const late = page.waitForResponse((r) => r.url().endsWith("/connections/" + studentId));
  release();
  await late;
  await expect(peer).toBeVisible();
  // Rời kênh, Chặn nằm trong nút "⋯" ở đầu kênh.
  await page.getByRole("button", { name: /^Thao tác với kênh/ }).click();
  await expect(page.getByRole("button", { name: "Rời kênh", exact: true })).toBeVisible();
});
test("Mất socket vẫn nhận tin và đọc hạn lựa chọn khi hết 72 giờ", async ({ page, studentId }) => {
  const base = "**/api/v1/connections/" + studentId;
  await page.routeWebSocket("**/socket.io/**", (ws) => {
    void ws.close();
  });
  let deadline = 0;
  await page.route(base, (r) => {
    deadline ||= Date.now() + 1900;
    return r.fulfill({
      json: {
        connectionId: studentId,
        peerAlias: "Gió",
        status: Date.now() < deadline ? "OPEN" : "EXPIRED",
        serverTime: new Date().toISOString(),
        expiresAt: new Date(deadline).toISOString(),
        choiceDeadlineAt: new Date(deadline + 86400000).toISOString(),
      },
    });
  });
  let reads = 0;
  await page.route(base + "/messages**", (r) =>
    r.fulfill({
      json: {
        data:
          ++reads === 1
            ? []
            : [
                {
                  messageId: randomUUID(),
                  alias: "Gió",
                  text: "Tin từ API",
                  createdAt: new Date().toISOString(),
                  isMine: false,
                },
              ],
        nextCursor: null,
      },
    }),
  );
  await page.goto("/connections/" + studentId);
  await expect(page.getByRole("timer", { name: /Hạn chọn/ })).toBeVisible({ timeout: 4500 });
  await expect(page.getByText("Tin từ API").first()).toBeVisible({ timeout: 9000 });
});
