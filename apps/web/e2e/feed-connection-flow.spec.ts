import { randomUUID } from "node:crypto";

import { expect, test, type BrowserContext, type Page, type Response } from "@playwright/test";
import { CONNECTIONS_BRIDGE_CHANNEL } from "@ud-nexus/core";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { Redis } from "ioredis";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";

// E2E Bảng tin và kênh trao đổi (T-125): đăng ý tưởng → góp ý → yêu cầu kết nối → chấp nhận → nhắn
// tin → đồng thuận xem danh tính. Chạy thẳng với API, PostgreSQL và Redis thật, không dùng `page.route`.
//
// Job E2E không chạy apps/realtime, nên trang tự chuyển sang hỏi lại API mỗi 5 giây như khi mất
// Socket.IO. WS-16 được đọc nguyên văn trên cầu Redis mà Web phát cho Realtime; phần Realtime chuyển
// tới socket của hai bên nằm ở apps/realtime/src/connections/feed-adapter.integration.test.ts.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 375, height: 812 };
/** Đủ cho hai chu kỳ hỏi lại 5 giây của kênh khi không có Socket.IO. */
const POLL_TIMEOUT_MS = 15_000;
const CONSENT_BUTTON = "Đồng ý lưu lịch sử thảo luận";

interface Person {
  readonly id: string;
  readonly fullName: string;
  readonly email: string;
  readonly schoolEmail: string;
  readonly universityName: string;
}

/** Nhãn riêng cho mỗi lần chạy, chỉ gồm chữ cái để bộ lọc thông tin cá nhân không nhầm là số. */
function letters(): string {
  return randomUUID()
    .replaceAll("-", "")
    .slice(0, 10)
    .replace(/\d/g, (digit) => "ghijklmnop".charAt(Number(digit)));
}

async function createStudent(db: PrismaClient, name: string, runId: string): Promise<Person> {
  const factories = createTestFactories(db);
  const university = await factories.university();
  const slug = `${name.toLowerCase()}-${runId}`;
  const user = await factories.user({
    systemRole: "STUDENT",
    verificationStatus: "DOMAIN_VERIFIED",
    universityId: university.id,
    fullName: `Sinh viên ${name} ${runId}`,
    email: `${slug}@login.example.com`,
    schoolEmail: `${slug}@school.example.com`,
  });
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    schoolEmail: `${slug}@school.example.com`,
    universityName: university.name,
  };
}

async function signIn(db: PrismaClient, context: BrowserContext, person: Person, baseURL: string) {
  const session = await createSession(db, {
    userId: person.id,
    systemRole: "STUDENT",
    now: new Date(),
    userAgent: "Playwright T-125",
  });
  await context.addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);
}

const identityOf = (person: Person) => [
  person.id,
  person.fullName,
  person.email,
  person.schoolEmail,
  person.universityName,
];

function expectNoIdentity(text: string, person: Person, where: string): void {
  for (const value of identityOf(person)) {
    expect(text.includes(value), `${where} lộ "${value}"`).toBe(false);
  }
}

/** Ghi lại mọi phản hồi API Bảng tin và kết nối mà trang nhận được. */
function recordApiBodies(page: Page) {
  const pending: Promise<void>[] = [];
  const bodies: string[] = [];
  const onResponse = (response: Response) => {
    if (!/\/api\/v1\/(feed|connections|me\/contacts)/.test(response.url())) return;
    pending.push(
      response.text().then(
        (text) => void bodies.push(`${response.url()} ${text}`),
        // Trang chuyển đi trước khi đọc xong thân phản hồi: người dùng cũng không nhận được.
        () => undefined,
      ),
    );
  };
  page.on("response", onResponse);
  return {
    async finish() {
      page.off("response", onResponse);
      await Promise.all(pending);
      return bodies;
    },
  };
}

/** Gửi tin; lần đầu phải đồng ý lưu lịch sử thảo luận rồi tin tự gửi tiếp. */
async function sendFirstMessage(page: Page, peerAlias: string, text: string) {
  await page.getByLabel(`Tin nhắn gửi ${peerAlias}`).fill(text);
  await page.getByRole("button", { name: "Gửi", exact: true }).click();
  await page.getByRole("button", { name: CONSENT_BUTTON }).click();
  await expect(page.getByRole("log")).toContainText(text);
}

async function enableReveal(page: Page) {
  await page.getByRole("button", { name: "Bật chia sẻ danh tính", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Bật Xem danh tính" }).click();
}

async function expectStillAnonymous(page: Page, peerAlias: string, peer: Person) {
  await expect(page.getByRole("heading", { level: 1, name: peerAlias })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hai bạn đã xem danh tính nhau" })).toHaveCount(0);
  expectNoIdentity(await page.content(), peer, "Trang kênh");
}

async function expectRevealed(page: Page, peer: Person) {
  await expect(page.getByRole("heading", { name: "Hai bạn đã xem danh tính nhau" })).toBeVisible({
    timeout: POLL_TIMEOUT_MS,
  });
  await expect(page.getByRole("heading", { level: 1, name: peer.fullName })).toBeVisible();
  const card = page.getByRole("definition");
  await expect(card.filter({ hasText: peer.fullName })).toBeVisible();
  await expect(card.filter({ hasText: peer.universityName })).toBeVisible();
  await expect(card.filter({ hasText: peer.schoolEmail })).toBeVisible();
}

async function cleanUp(db: PrismaClient, userIds: readonly string[], connectionId: string | null) {
  const ids = [...userIds];
  if (connectionId) {
    const events = await db.outboxEvent.findMany({
      where: { aggregateId: connectionId },
      select: { id: true },
    });
    const eventIds = events.map((event) => event.id);
    await db.notification.deleteMany({ where: { outboxEventId: { in: eventIds } } });
    await db.outboxEvent.deleteMany({ where: { id: { in: eventIds } } });
  }
  await db.feedConnection.deleteMany({ where: { posterId: { in: ids } } });
  await db.feedPost.deleteMany({ where: { authorId: { in: ids } } });
  await db.consentRecord.deleteMany({ where: { userId: { in: ids } } });
  await db.authSession.deleteMany({ where: { userId: { in: ids } } });
  const users = await db.user.findMany({
    where: { id: { in: ids } },
    select: { universityId: true },
  });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.university.deleteMany({
    where: { id: { in: users.flatMap((user) => user.universityId ?? []) } },
  });
}

test("T-125 đăng ý tưởng → kết nối → nhắn tin → chỉ lộ danh tính khi cả hai đồng ý", async ({
  browser,
  baseURL,
}, info) => {
  test.skip(
    info.project.name !== "chromium-desktop",
    "Chạy một lượt; người góp ý đã dùng khung mobile 375×812",
  );
  test.setTimeout(120_000);

  const databaseUrl = process.env.DATABASE_URL;
  const redisUrl = process.env.REDIS_URL;
  if (!databaseUrl || !redisUrl || !baseURL) {
    throw new Error("Thiếu DATABASE_URL, REDIS_URL hoặc baseURL cho E2E T-125");
  }

  const db = createPrismaClient(databaseUrl);
  const bridge = new Redis(redisUrl);
  const bridgeMessages: string[] = [];
  const contexts: BrowserContext[] = [];
  const userIds: string[] = [];
  let connectionId: string | null = null;

  try {
    bridge.on("message", (_channel, raw) => bridgeMessages.push(raw));
    await bridge.subscribe(CONNECTIONS_BRIDGE_CHANNEL);

    const runId = letters();
    const poster = await createStudent(db, "An", runId);
    userIds.push(poster.id);
    const commenter = await createStudent(db, "Bình", runId);
    userIds.push(commenter.id);

    const posterContext = await browser.newContext({ viewport: DESKTOP });
    const commenterContext = await browser.newContext({
      viewport: MOBILE,
      isMobile: true,
      hasTouch: true,
    });
    contexts.push(posterContext, commenterContext);
    await signIn(db, posterContext, poster, baseURL);
    await signIn(db, commenterContext, commenter, baseURL);
    const posterPage = await posterContext.newPage();
    const commenterPage = await commenterContext.newPage();
    const posterApi = recordApiBodies(posterPage);
    const commenterApi = recordApiBodies(commenterPage);

    // 1. Đăng ý tưởng (API-56)
    const idea = `Ứng dụng chia sẻ giáo trình cũ ${runId}`;
    await posterPage.goto("/feed");
    await posterPage.getByLabel("Nội dung ý tưởng").fill(idea);
    await posterPage.getByRole("button", { name: "Đăng ý tưởng" }).click();
    await expect(posterPage.getByRole("listitem").filter({ hasText: idea })).toBeVisible();

    // 2. Góp ý rồi gửi yêu cầu kết nối (API-59, API-61)
    const feedback = `Nên thử với một khoa trước ${runId}`;
    await commenterPage.goto("/feed");
    const post = commenterPage.getByRole("listitem").filter({ hasText: idea });
    await post.getByRole("button", { name: /^Góp ý \d+$/ }).click();
    await post.getByPlaceholder("Viết góp ý…").fill(feedback);
    await post.getByRole("button", { name: "Gửi góp ý" }).click();
    await post.getByRole("button", { name: "Kết nối với người đăng" }).click();
    await expect(post.getByRole("button", { name: "Đã gửi yêu cầu" })).toBeVisible();

    const connection = await db.feedConnection.findFirstOrThrow({
      where: { posterId: poster.id, commenterId: commenter.id },
    });
    connectionId = connection.id;
    expect(connection.status).toBe("REQUESTED");
    const aliases = await db.feedAlias.findMany({ where: { postId: connection.postId } });
    const posterAlias = aliases.find((row) => row.userId === poster.id)?.alias;
    const commenterAlias = aliases.find((row) => row.userId === commenter.id)?.alias;
    if (!posterAlias || !commenterAlias) throw new Error("Thiếu bí danh của một trong hai bên");

    // 3. Người đăng chấp nhận (API-63) và được đưa vào kênh
    await posterPage.goto("/connections?tab=incoming");
    const request = posterPage.getByRole("listitem").filter({ hasText: commenterAlias });
    await request.getByRole("button", { name: "Chấp nhận" }).click();
    await expect(posterPage).toHaveURL(new RegExp(`/connections/${connectionId}$`));
    await commenterPage.goto(`/connections/${connectionId}`);

    // 4. Hai bên nhắn tin (API-65), tin ghi bí danh của người gửi
    const question = `Bạn muốn thử ở khoa nào ${runId}`;
    const answer = `Mình nghĩ nên bắt đầu ở khoa cơ khí ${runId}`;
    await sendFirstMessage(posterPage, commenterAlias, question);
    await expect(commenterPage.getByRole("log")).toContainText(question, {
      timeout: POLL_TIMEOUT_MS,
    });
    await sendFirstMessage(commenterPage, posterAlias, answer);
    await expect(posterPage.getByRole("log")).toContainText(answer, { timeout: POLL_TIMEOUT_MS });

    // 5. Chỉ người góp ý đồng ý: cả hai vẫn thấy bí danh, kể cả sau khi tải lại
    await enableReveal(commenterPage);
    await expect(
      commenterPage.getByText("Bạn đã bật. Bên kia không biết cho tới khi cũng bật."),
    ).toBeVisible();
    await posterPage.reload();
    await commenterPage.reload();
    await expectStillAnonymous(posterPage, commenterAlias, commenter);
    await expectStillAnonymous(commenterPage, posterAlias, poster);
    // Người đăng cũng không được biết bên kia đã bật.
    await expect(posterPage.getByText("Bạn chưa bật.")).toBeVisible();
    expect(
      await db.feedConnection.findUniqueOrThrow({ where: { id: connectionId } }),
    ).toMatchObject({
      status: "OPEN",
      revealByCommenter: true,
      revealByPoster: false,
      revealedAt: null,
    });
    // Không phản hồi API nào trước khi đồng thuận chứa danh tính của bên kia.
    const posterBodies = await posterApi.finish();
    const commenterBodies = await commenterApi.finish();
    const detailPath = `/api/v1/connections/${connectionId} `;
    expect(posterBodies.some((body) => body.includes(detailPath))).toBe(true);
    expect(commenterBodies.some((body) => body.includes(detailPath))).toBe(true);
    for (const body of posterBodies) expectNoIdentity(body, commenter, "API của người đăng");
    for (const body of commenterBodies) expectNoIdentity(body, poster, "API của người góp ý");

    // 6. Người góp ý mất mạng đúng lúc người đăng đồng ý, rồi kết nối lại
    await commenterContext.setOffline(true);
    await enableReveal(posterPage);
    await expectRevealed(posterPage, commenter);
    await expectStillAnonymous(commenterPage, posterAlias, poster);
    await commenterContext.setOffline(false);
    await expectRevealed(commenterPage, poster);

    // 7. Tải lại vẫn thấy đúng đối phương; liên hệ có trong Danh bạ (API-67)
    await posterPage.reload();
    await commenterPage.reload();
    await expectRevealed(posterPage, commenter);
    await expectRevealed(commenterPage, poster);
    await posterPage.goto("/connections?tab=contacts");
    await expect(posterPage.getByRole("tabpanel")).toContainText(commenter.fullName);

    // 8. WS-16 mà Web phát chỉ mang trạng thái kênh
    const channelId = connectionId;
    const ownMessages = () => bridgeMessages.filter((raw) => raw.includes(channelId));
    await expect.poll(() => ownMessages().some((raw) => raw.includes('"REVEALED"'))).toBe(true);
    const statusPayloads = ownMessages()
      .map((raw) => JSON.parse(raw) as { type: string; payload: Record<string, unknown> })
      .filter((message) => message.type === "channel_status_changed")
      .map((message) => message.payload);
    const revealed = statusPayloads.filter((payload) => payload.status === "REVEALED");
    expect(revealed).toHaveLength(1);
    expect(Object.keys(revealed[0] ?? {}).sort()).toEqual([
      "channelId",
      "channelType",
      "choiceDeadlineAt",
      "expiresAt",
      "revealed",
      "status",
    ]);
    for (const payload of statusPayloads) {
      expectNoIdentity(JSON.stringify(payload), poster, "WS-16");
      expectNoIdentity(JSON.stringify(payload), commenter, "WS-16");
    }
  } finally {
    await Promise.allSettled(contexts.map((context) => context.close()));
    bridge.disconnect();
    try {
      await cleanUp(db, userIds, connectionId);
    } catch (error) {
      console.warn("[T-125 cleanup]", error);
    } finally {
      await db.$disconnect();
    }
  }
});
