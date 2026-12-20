import { test, expect, mockJoin, randomUUID } from "./m3-student";
test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng");
test("Phòng giữ tin, ghim và focus qua snapshot chậm rồi chuyển pha theo máy chủ", async ({
  page,
  studentId,
}) => {
  const path = "/api/v1/drop-rooms/" + studentId;
  const msg = (i: number) => ({
    messageId: randomUUID(),
    kind: "USER",
    alias: "Gió",
    text: "Tin số " + i,
    createdAt: new Date(Date.now() + i).toISOString(),
  });
  const room = {
    roomId: studentId,
    status: "DISCUSSING",
    kind: "ONE_ON_ONE",
    me: { side: "A", alias: "Mây", isDecider: true },
    participants: [],
    messages: Array.from({ length: 20 }, (_, i) => msg(i)),
    pinnedMessageIds: [],
    serverTime: new Date().toISOString(),
    phaseEndsAt: new Date(Date.now() + 180000).toISOString(),
  };
  let emit: ReturnType<typeof mockJoin> | undefined;
  await page.routeWebSocket("**/socket.io/**", (ws) => {
    emit = mockJoin(ws, "drop");
  });
  let held = () => {};
  const request = new Promise<void>((resolve) => {
    held = resolve;
  });
  let hold = false;
  let release = () => {};
  await page.route("**" + path, async (route) => {
    if (hold)
      await new Promise<void>((done) => {
        release = done;
        held();
      });
    await route.fulfill({ json: room });
  });
  await page.goto("/drop/rooms/" + studentId);
  const pin = page.getByRole("button", { name: "Ghim ý", exact: true }).first();
  await expect(pin).toBeEnabled();
  await pin.focus();
  await expect(pin).toBeInViewport();
  hold = true;

  emit?.("room_state", {});
  await request;
  const incoming = msg(99);
  emit?.("message_created", incoming);
  emit?.("message_pinned", { messageId: incoming.messageId, pinned: true });
  const log = page.getByRole("log");
  await expect(log.getByText("Tin số 99")).toHaveCount(1);
  const response = page.waitForResponse((r) => r.url().endsWith(path));
  hold = false;
  release();
  await response;
  await expect(log.getByText("Đã ghim")).toHaveCount(1);
  await expect(pin).toBeFocused();
  await expect(pin).toBeInViewport();
  room.status = "CHOOSING";
  room.phaseEndsAt = new Date(Date.now() + 90000).toISOString();
  emit?.("server_time", { serverTime: room.serverTime, phaseEndsAt: room.phaseEndsAt });
  await expect(page.getByRole("heading", { name: "Lựa chọn cuối phiên" })).toBeVisible();
});

test("Tab mất mạng hơn 60 giây vẫn có thể vào lại khi máy chủ cho phép", async ({
  page,
  studentId,
}) => {
  await page.clock.install();
  const room = {
    roomId: studentId,
    status: "DISCUSSING",
    kind: "ONE_ON_ONE",
    me: { side: "A", alias: "Mây", isDecider: true },
    participants: [],
    messages: [],
    pinnedMessageIds: [],
    serverTime: new Date().toISOString(),
    phaseEndsAt: new Date(Date.now() + 300000).toISOString(),
  };
  await page.route("**/api/v1/drop-rooms/" + studentId, (r) => r.fulfill({ json: room }));
  let disconnect = async () => {};
  await page.routeWebSocket("**/socket.io/**", (ws) => {
    mockJoin(ws, "drop");
    disconnect = () => ws.close();
  });
  await page.goto("/drop/rooms/" + studentId);
  const online = page.getByText("Đã kết nối thời gian thực");
  await expect(online).toBeVisible();
  await disconnect();
  await expect(online).toHaveCount(0);
  await page.clock.fastForward(65000);
  await expect(online).toBeVisible({ timeout: 10000 });
});
