import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { beforeAll, afterAll, it, expect } from "vitest";
import { createSession, deriveCsrfToken } from "@/lib/auth/session";
import { aliasFor, feedRoutes } from "./handlers";

let db: TestDatabase;
const now = new Date("2026-12-14T09:00:00Z");
const closedEvents: { ids: string[]; statuses: string[] }[] = [];
let isHookBroken = false;
const routes = feedRoutes(
  () => db.prisma,
  () => now,
  {
    onConnectionsClosed: (rows) => {
      if (isHookBroken) return Promise.reject(new Error("Redis hỏng"));
      closedEvents.push({ ids: rows.map((r) => r.id), statuses: rows.map((r) => r.status) });
      return Promise.resolve();
    },
    logger: { error: () => undefined },
  },
);
type Actor = { id: string; token: string; email: string; studentCode: string; fullName: string };
let poster: Actor, reader: Actor, commenter: Actor, author: Actor, peer: Actor, staff: Actor;
const bodies: string[] = [];
beforeAll(async () => {
  db = await createTestDatabase("it_t103");
  const { id: universityId } = await db.prisma.university.create({
    data: { code: "DUT", name: "DUT" },
  });
  async function login(key: string, systemRole: "STUDENT" | "STAFF" = "STUDENT") {
    const { id } = await db.prisma.user.create({
      data: {
        universityId,
        email: key + "@example.com",
        fullName: "Nguyễn " + key,
        studentCode: systemRole === "STUDENT" ? "SV" + key.toUpperCase() : null,
        authProvider: "GOOGLE",
        providerSubject: key,
        systemRole,
        verificationStatus: "DOMAIN_VERIFIED",
      },
    });
    const { token } = await createSession(db.prisma, {
      userId: id,
      systemRole,
      userAgent: "test",
      now,
    });
    return {
      id,
      token,
      email: key + "@example.com",
      studentCode: "SV" + key.toUpperCase(),
      fullName: "Nguyễn " + key,
    };
  }
  poster = await login("poster");
  reader = await login("reader");
  commenter = await login("commenter");
  author = await login("author");
  peer = await login("peer");
  staff = await login("staff", "STAFF");
}, 120000);
afterAll(async () => {
  await db?.drop();
});
function call(
  op: keyof typeof routes,
  actor?: Actor,
  body?: object,
  postId = "",
): Promise<Response> {
  const method = {
    rate: "PUT",
    unrate: "DELETE",
    create: "POST",
    reply: "POST",
    remove: "DELETE",
    list: "GET",
    detail: "GET",
    comments: "GET",
    hide: "PUT",
    unhide: "DELETE",
  }[op];
  const headers = new Headers({ "content-type": "application/json" });
  if (actor) {
    headers.set("cookie", "ud_session=" + actor.token);
    headers.set("x-csrf-token", deriveCsrfToken(actor.token));
  }
  const request = new Request("http://localhost/api/v1/feed/posts", {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return routes[op](request, { params: Promise.resolve({ postId, type: reactionType }) }).then(
    async (res) => {
      bodies.push(await res.clone().text());
      return res;
    },
  );
}
let reactionType = "CREATIVE";
/** Bí danh "<cảnh vật> <sắc thái>", có thể kèm số thứ tự; không có chuỗi hex (#370). */
const READABLE_ALIAS = /^\p{Lu}\p{Ll}* \p{Lu}\p{Ll}*( \d+)?$/u;
async function post(actor: Actor, content: string) {
  const res = await call("create", actor, { content });
  expect(res.status).toBe(201);
  return ((await res.json()) as { postId: string }).postId;
}
it("limits guest keyword matches and totals to the visible excerpt", async () => {
  await post(poster, "Visible" + "💡".repeat(100) + "Hidden");
  const search = async (keyword: string, actor?: Actor): Promise<unknown> =>
    (
      await routes.list(
        new Request(
          "http://localhost/api/v1/feed/posts?keyword=" + keyword,
          actor ? { headers: { cookie: "ud_session=" + actor.token } } : {},
        ),
      )
    ).json();
  expect(await search("hidden")).toMatchObject({ data: [], meta: { total: 0 } });
  expect(await search("hidden", reader)).toMatchObject({ meta: { total: 1 } });
  expect(await search("VISIBLE")).toMatchObject({ meta: { total: 1 } });
});
it("protects guest text and keeps one alias per user per post", async () => {
  const content = "💡".repeat(300);
  const id = await post(poster, content);
  expect((await call("list")).status).toBe(200);
  expect(await (await call("list")).text()).not.toContain(content);
  expect((await call("detail", undefined, undefined, id)).status).toBe(401);
  const reply = (p: string) => call("reply", reader, { content: "Góp ý", tag: "RISK" }, p);
  const [a, b] = await Promise.all([reply(id), reply(id)]);
  expect([a.status, b.status]).toEqual([201, 201]);
  const alias = async (r: Response) => ((await r.json()) as { alias: string }).alias;
  const name = await alias(a);
  expect(await alias(b)).toBe(name);
  expect(name).toMatch(READABLE_ALIAS);
  expect(await alias(await reply(await post(poster, "Bài khác")))).toMatch(READABLE_ALIAS);
  for (const op of ["rate", "rate", "unrate", "unrate"] as const)
    expect((await call(op, reader, undefined, id)).status).toBe(204);
  const details = await call("detail", reader, undefined, id);
  expect(await details.json()).toMatchObject({
    myAlias: name,
    commentCount: 2,
    content,
    myReactions: [],
  });
  const comments = await (await call("comments", reader, undefined, id)).text();
  expect(comments).toContain(name);
  expect(comments).not.toContain(reader.id);
  expect((await call("reply", reader, { content: "abc" }, id)).status).toBe(400);
  await db.prisma.aliasBlock.create({
    data: {
      blockerId: poster.id,
      blockedUserId: reader.id,
      contextId: id,
      contextType: "FEED_POST",
      alias: name,
    },
  });
  expect((await reply(id)).status).toBe(409);
  expect((await call("remove", reader, undefined, id)).status).toBe(404);
  const comment = await db.prisma.feedComment.findFirstOrThrow({ where: { postId: id } });
  const connection = await db.prisma.feedConnection.create({
    data: {
      postId: id,
      posterId: poster.id,
      commenterId: reader.id,
      requesterId: reader.id,
      commentId: comment.id,
      requestExpiresAt: now,
      status: "OPEN",
    },
  });
  expect((await call("remove", poster, undefined, id)).status).toBe(204);
  expect(
    (await db.prisma.feedConnection.findUniqueOrThrow({ where: { id: connection.id } })).status,
  ).toBe("CLOSED");
  expect((await call("detail", reader, undefined, id)).status).toBe(404);
});
it("enforces the daily cap under contention, filters personal info and invisible rows", async () => {
  for (const content of ["", "a".repeat(301), "0905123456"])
    expect((await call("create", reader, { content })).status).toBe(400);
  for (let i = 0; i < 9; i++) await post(reader, "Z".repeat(i === 0 ? 299 : 1));
  const responses = await Promise.all([
    call("create", reader, { content: "abc" }),
    call("create", reader, { content: "abc" }),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([201, 429]);
  await db.prisma.feedPost.updateMany({
    where: { authorId: reader.id },
    data: { status: "AUTO_HIDDEN" },
  });
  expect(await (await call("list", reader)).text()).not.toContain("ZZZZ");
});

it("returns every reaction type, tolerates repeats and never reveals who reacted", async () => {
  await db.prisma.aliasBlock.deleteMany({});
  const id = await post(poster, "Ý tưởng về cổng thông tin sinh viên");
  reactionType = "FEASIBLE";
  expect((await call("rate", poster, undefined, id)).status).toBe(403);
  for (const op of ["rate", "rate"] as const)
    expect((await call(op, reader, undefined, id)).status).toBe(204);
  const detail = (await (await call("detail", reader, undefined, id)).json()) as {
    reactions: { type: string; count: number }[];
    myReactions: string[];
  };
  expect(detail.reactions).toHaveLength(4);
  expect(detail.reactions.find((r) => r.type === "FEASIBLE")?.count).toBe(1);
  expect(detail.myReactions).toEqual(["FEASIBLE"]);
  expect((await call("unrate", reader, undefined, id)).status).toBe(204);
  expect((await call("unrate", reader, undefined, id)).status).toBe(204);
  reactionType = "CREATIVE";
});
it("rejects restricted accounts and filtered text, and recovers after the restriction ends", async () => {
  const id = await post(poster, "Ý tưởng cho câu lạc bộ");
  await db.prisma.user.update({
    where: { id: reader.id },
    data: { accountStatus: "ANON_RESTRICTED", anonRestrictedUntil: new Date(now.getTime() + 1000) },
  });
  expect((await call("create", reader, { content: "Bài mới" })).status).toBe(403);
  expect((await call("reply", reader, { content: "Ok", tag: "RISK" }, id)).status).toBe(403);
  expect((await call("list", reader)).status).toBe(200);
  await db.prisma.user.update({
    where: { id: reader.id },
    data: { anonRestrictedUntil: new Date(now.getTime() - 1000) },
  });
  expect((await call("reply", reader, { content: "Ok", tag: "RISK" }, id)).status).toBe(201);
  const filtered = await call("reply", reader, { content: "gọi 0905123456 nhé", tag: "RISK" }, id);
  expect(filtered.status).toBe(400);
  await db.prisma.user.update({
    where: { id: reader.id },
    data: { accountStatus: "ACTIVE", anonRestrictedUntil: null },
  });
});
it("paginates in a stable order", async () => {
  const marker = await post(poster, "Phân trang một");
  await post(poster, "Phân trang hai");
  const first = (await (await call("list", reader)).json()) as {
    meta: { total: number };
    data: { postId: string }[];
  };
  expect(first.meta.total).toBeGreaterThan(1);
  const ids = first.data.map((p) => p.postId);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toContain(marker);
});
it("accepts each of the four comment tags and rejects any other tag", async () => {
  const id = await post(author, "Ý tưởng bốn nhãn");
  for (const tag of ["TECH_CONTRIBUTION", "BUSINESS_CRITIQUE", "RISK", "JOIN_TEAM"])
    expect((await call("reply", author, { content: "Ý kiến", tag }, id)).status).toBe(201);
  expect((await call("reply", reader, { content: "Ý kiến", tag: "OTHER" }, id)).status).toBe(400);
});
it("soft deletes a post: keeps the row, hides it and blocks every interaction", async () => {
  const id = await post(author, "Ý tưởng sẽ bị gỡ");
  expect((await call("reply", reader, { content: "Góp ý", tag: "RISK" }, id)).status).toBe(201);
  expect((await call("rate", reader, undefined, id)).status).toBe(204);
  expect((await call("remove", author, undefined, id)).status).toBe(204);
  expect((await call("remove", author, undefined, id)).status).toBe(404);
  const row = await db.prisma.feedPost.findUniqueOrThrow({ where: { id } });
  expect(row.status).toBe("REMOVED");
  expect(await db.prisma.feedComment.count({ where: { postId: id } })).toBe(1);
  expect(await (await call("list", reader)).text()).not.toContain(id);
  for (const op of ["detail", "comments", "rate", "unrate"] as const)
    expect((await call(op, reader, undefined, id)).status).toBe(404);
  expect((await call("reply", reader, { content: "Góp ý", tag: "RISK" }, id)).status).toBe(404);
});
it("hands the channels closed by a deletion to Realtime after commit, even if publishing fails", async () => {
  async function seed() {
    const id = await post(author, "Ý tưởng có kênh trao đổi");
    const connections = [];
    for (const [who, status] of [
      [reader, "OPEN"],
      [peer, "REQUESTED"],
    ] as const) {
      const reply = await call("reply", who, { content: "Góp ý", tag: "RISK" }, id);
      const { commentId } = (await reply.json()) as { commentId: string };
      connections.push(
        await db.prisma.feedConnection.create({
          data: {
            postId: id,
            commentId,
            posterId: author.id,
            commenterId: who.id,
            requesterId: who.id,
            requestExpiresAt: new Date(now.getTime() + 3_600_000),
            status,
          },
        }),
      );
    }
    return { id, ids: connections.map((c) => c.id) };
  }
  closedEvents.length = 0;
  const first = await seed();
  expect((await call("remove", author, undefined, first.id)).status).toBe(204);
  expect(closedEvents).toEqual([{ ids: first.ids, statuses: ["CLOSED", "CLOSED"] }]);
  isHookBroken = true;
  try {
    const second = await seed();
    expect((await call("remove", author, undefined, second.id)).status).toBe(204);
    const rows = await db.prisma.feedConnection.findMany({ where: { id: { in: second.ids } } });
    expect(rows.map((r) => r.status)).toEqual(["CLOSED", "CLOSED"]);
  } finally {
    isHookBroken = false;
  }
  expect(closedEvents).toHaveLength(1);
});
it("suspends a reported (AUTO_HIDDEN) post and resumes it when the report is dismissed", async () => {
  const id = await post(author, "Ý tưởng bị báo cáo");
  const reply = await call("reply", reader, { content: "Góp ý", tag: "RISK" }, id);
  const { commentId } = (await reply.json()) as { commentId: string };
  await db.prisma.feedPost.update({ where: { id }, data: { status: "AUTO_HIDDEN" } });
  expect(await (await call("list")).text()).not.toContain(id);
  expect(await (await call("list", reader)).text()).not.toContain(id);
  for (const op of ["detail", "comments", "rate", "unrate"] as const)
    expect((await call(op, reader, undefined, id)).status).toBe(404);
  expect((await call("reply", reader, { content: "Góp ý", tag: "RISK" }, id)).status).toBe(404);
  // Kiểm duyệt bác báo cáo: bài hiện lại, dữ liệu cũ còn nguyên.
  await db.prisma.feedPost.update({ where: { id }, data: { status: "VISIBLE" } });
  expect((await call("detail", reader, undefined, id)).status).toBe(200);
  // Bình luận bị ẩn do báo cáo không còn trong danh sách và không được đếm.
  await db.prisma.feedComment.update({ where: { id: commentId }, data: { status: "AUTO_HIDDEN" } });
  const comments = (await (await call("comments", reader, undefined, id)).json()) as {
    data: unknown[];
    meta: { total: number };
  };
  expect(comments.data).toHaveLength(0);
  expect(comments.meta.total).toBe(0);
  const detail = (await (await call("detail", reader, undefined, id)).json()) as {
    commentCount: number;
  };
  expect(detail.commentCount).toBe(0);
});
it("never exposes user identifiers in any response", () => {
  const forbidden = [poster, reader, author].flatMap((u) => [
    u.id,
    u.email,
    u.studentCode,
    u.fullName,
  ]);
  expect(bodies.length).toBeGreaterThan(10);
  for (const body of bodies) for (const value of forbidden) expect(body).not.toContain(value);
  for (const body of bodies) {
    expect(body).not.toMatch(/"(authorId|userId|email|studentCode|fullName|posterId|commenterId)"/);
  }
});

it("limits comments per account across posts, including simultaneous requests", async () => {
  const a = await post(poster, "Sản phẩm theo dõi cây xanh");
  const b = await post(poster, "Sản phẩm đo độ ẩm");
  const body = { content: "Góp ý", tag: "RISK" };
  for (let i = 0; i < 29; i++) expect((await call("reply", commenter, body, a)).status).toBe(201);
  const responses = await Promise.all([
    call("reply", commenter, body, a),
    call("reply", commenter, body, b),
  ]);
  expect(responses.map((response) => response.status).sort()).toEqual([201, 429]);
  expect(responses.find((response) => response.status === 429)?.headers.get("retry-after")).toBe(
    "3600",
  );
});

it("handles stale cookies, STAFF viewers, bidirectional alias blocks, AUTO_HIDDEN delete, EXPIRED/REVEALED connections, and invalid control characters", async () => {
  const longText = "Ý tưởng về hệ thống giám sát nhiệt độ phòng thí nghiệm " + "A".repeat(200);
  const id = await post(author, longText);
  const peerReply = await call("reply", peer, { content: "Góp ý của peer", tag: "RISK" }, id);
  expect(peerReply.status).toBe(201);
  const { commentId: peerCommentId } = (await peerReply.json()) as { commentId: string };
  const readerReply = await call("reply", reader, { content: "Góp ý của reader", tag: "RISK" }, id);
  expect(readerReply.status).toBe(201);
  const { commentId: readerCommentId } = (await readerReply.json()) as { commentId: string };

  // Cookie phiên hết hạn/không tồn tại rơi về chế độ khách (200 trích đoạn) thay vì 401.
  const staleRes = await routes.list(
    new Request("http://localhost/api/v1/feed/posts", {
      headers: { cookie: "ud_session=expired-or-unknown-token" },
    }),
    { params: Promise.resolve({}) },
  );
  expect(staleRes.status).toBe(200);
  expect(await staleRes.text()).not.toContain(longText);

  // STAFF đã đăng nhập vẫn xem được danh sách đầy đủ (200) thay vì 403.
  const staffRes = await call("list", staff);
  expect(staffRes.status).toBe(200);
  expect(await staffRes.text()).toContain(longText);

  // Ký tự NUL và chuỗi chỉ có ký tự định dạng vô hình bị chặn 400 (không 500 PG).
  expect((await call("create", poster, { content: "abc\u0000def" })).status).toBe(400);
  expect((await call("create", poster, { content: "\u200B\u200C\uFEFF" })).status).toBe(400);
  expect((await call("reply", reader, { content: "\u200B", tag: "RISK" }, id)).status).toBe(400);

  // Chặn bí danh hai chiều: ẩn bài và bình luận giữa hai phía, đánh giá trả 404.
  await db.prisma.aliasBlock.create({
    data: {
      blockerId: reader.id,
      blockedUserId: author.id,
      contextId: id,
      contextType: "FEED_POST",
      alias: "Bạn test",
    },
  });
  expect(await (await call("list", reader)).text()).not.toContain(id);
  expect((await call("detail", reader, undefined, id)).status).toBe(404);
  expect((await call("comments", reader, undefined, id)).status).toBe(404);
  expect((await call("rate", reader, undefined, id)).status).toBe(404);
  // Tác giả cũng không thấy bình luận của người đã chặn mình trong danh sách và bộ đếm.
  const authorComments = (await (await call("comments", author, undefined, id)).json()) as {
    data: { commentId: string }[];
    meta: { total: number };
  };
  expect(authorComments.data.map((c) => c.commentId)).toEqual([peerCommentId]);
  expect(authorComments.meta.total).toBe(1);
  const authorDetail = (await (await call("detail", author, undefined, id)).json()) as {
    commentCount: number;
  };
  expect(authorDetail.commentCount).toBe(1);
  await db.prisma.aliasBlock.deleteMany({});

  // Bài đang bị AUTO_HIDDEN để kiểm duyệt không cho tác giả tự gỡ (404).
  await db.prisma.feedPost.update({ where: { id }, data: { status: "AUTO_HIDDEN" } });
  expect((await call("remove", author, undefined, id)).status).toBe(404);
  await db.prisma.feedPost.update({ where: { id }, data: { status: "VISIBLE" } });

  // API-58: đóng cả kênh đã lộ diện còn hạn, giữ dấu mốc lộ diện của liên hệ.
  const expiresAt = new Date(now.getTime() - 3_600_000);
  const revealDeadline = new Date(expiresAt.getTime() + 24 * 3_600_000);
  const expiredConn = await db.prisma.feedConnection.create({
    data: {
      postId: id,
      commentId: peerCommentId,
      posterId: author.id,
      commenterId: peer.id,
      requesterId: peer.id,
      requestExpiresAt: expiresAt,
      expiresAt,
      revealDeadline,
      status: "EXPIRED",
    },
  });
  const revealedConn = await db.prisma.feedConnection.create({
    data: {
      postId: id,
      commentId: readerCommentId,
      posterId: author.id,
      commenterId: reader.id,
      requesterId: reader.id,
      requestExpiresAt: expiresAt,
      openedAt: new Date(now.getTime() - 71 * 3_600_000),
      expiresAt: new Date(now.getTime() + 3_600_000),
      revealDeadline: new Date(now.getTime() + 25 * 3_600_000),
      revealByPoster: true,
      revealByCommenter: true,
      status: "REVEALED",
      revealedAt: now,
    },
  });
  expect((await call("remove", author, undefined, id)).status).toBe(204);
  expect(
    (await db.prisma.feedConnection.findUniqueOrThrow({ where: { id: expiredConn.id } })).status,
  ).toBe("CLOSED");
  expect(
    await db.prisma.feedConnection.findUniqueOrThrow({ where: { id: revealedConn.id } }),
  ).toMatchObject({
    status: "CLOSED",
    closedById: author.id,
    revealedAt: now,
    revealByPoster: true,
    revealByCommenter: true,
  });
});
/** Tạo bài thẳng trong CSDL như publishIdea, tránh hạn mức 10 bài/ngày của `poster` đã dùng ở test trước. */
async function seedPost(body: string): Promise<string> {
  return db.prisma.$transaction(async (tx) => {
    const { id } = await tx.feedPost.create({
      data: { authorId: poster.id, body, createdAt: now },
    });
    await aliasFor(tx, id, poster.id);
    return id;
  });
}
it("gives readable aliases that stay unique within a post, even under simultaneous first interactions (#370)", async () => {
  const id = await seedPost("Bài nhiều người góp ý");
  const commenters = [reader, commenter, author, peer];
  const responses = await Promise.all(
    // Đánh giá nhanh cũng cấp bí danh mà không vướng hạn mức 30 góp ý/giờ đã dùng ở test trước.
    commenters.map((actor) => call("rate", actor, undefined, id)),
  );
  expect(responses.map((r) => r.status)).toEqual([204, 204, 204, 204]);
  const rows = await db.prisma.feedAlias.findMany({ where: { postId: id } });
  const aliases = rows.map((row) => row.alias);
  expect(rows).toHaveLength(commenters.length + 1);
  expect(new Set(aliases).size).toBe(aliases.length);
  for (const name of aliases) {
    expect(name).toMatch(READABLE_ALIAS);
    expect(name).not.toMatch(/[0-9a-f]{20}/);
  }
});
it("keeps an alias created before #370 for the same user and post", async () => {
  const id = await seedPost("Bài có bí danh cũ");
  const legacy = "Bạn e424af359a803577effc";
  await db.prisma.feedAlias.create({ data: { postId: id, userId: reader.id, alias: legacy } });
  const res = await call("reply", reader, { content: "Góp ý", tag: "RISK" }, id);
  expect(((await res.json()) as { alias: string }).alias).toBe(legacy);
  expect(await db.prisma.$transaction((tx) => aliasFor(tx, id, reader.id))).toBe(legacy);
});
it("returns per-type reaction counts in API-20 that match API-57, without N+1, and hides them from guests (#369)", async () => {
  const ids: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    const { id } = await db.prisma.feedPost.create({
      data: { authorId: poster.id, body: `Bài đếm đánh giá ${i}`, createdAt: now },
    });
    ids.push(id);
  }
  const [rated] = ids;
  await db.prisma.feedReaction.createMany({
    data: [
      { postId: rated!, userId: reader.id, kind: "CREATIVE" },
      { postId: rated!, userId: commenter.id, kind: "CREATIVE" },
      { postId: rated!, userId: reader.id, kind: "FEASIBLE" },
      { postId: rated!, userId: peer.id, kind: "NEEDS_WORK" },
    ],
  });
  type Item = { postId: string; reactions: { type: string; count: number }[] | null };
  let queries = 0;
  const counted = db.prisma.$extends({
    query: {
      $allOperations({ args, query }) {
        queries += 1;
        return query(args);
      },
    },
  });
  const countingRoutes = feedRoutes(
    () => counted as unknown as typeof db.prisma,
    () => now,
  );
  const listAs = async (size: number, actor?: Actor) => {
    queries = 0;
    const res = await countingRoutes.list(
      new Request(
        `http://localhost/api/v1/feed/posts?size=${size}`,
        actor ? { headers: { cookie: "ud_session=" + actor.token } } : {},
      ),
    );
    expect(res.status).toBe(200);
    return { items: ((await res.json()) as { data: Item[] }).data, queries };
  };
  const small = await listAs(2, reader);
  const large = await listAs(6, reader);
  expect(large.items).toHaveLength(6);
  expect(large.queries).toBe(small.queries);

  const listed = large.items.find((item) => item.postId === rated);
  const detail = (await (await call("detail", reader, undefined, rated)).json()) as Item;
  expect(listed?.reactions).toEqual(detail.reactions);
  expect(listed?.reactions).toEqual([
    { type: "CREATIVE", count: 2 },
    { type: "FEASIBLE", count: 1 },
    { type: "IMPACTFUL", count: 0 },
    { type: "NEEDS_WORK", count: 1 },
  ]);
  const unrated = large.items.find((item) => item.postId === ids[1]);
  expect(unrated?.reactions?.every((r) => r.count === 0)).toBe(true);

  const guest = await listAs(6);
  expect(guest.items.every((item) => item.reactions === null)).toBe(true);
});
it("hides a post only from the viewer's own feed, idempotently, and can undo it (#366)", async () => {
  const { id } = await db.prisma.feedPost.create({
    data: { authorId: poster.id, body: "Bài để ẩn thử", createdAt: now },
  });
  const listed = async (actor?: Actor) =>
    (await (
      await routes.list(
        new Request(
          "http://localhost/api/v1/feed/posts?size=100",
          actor ? { headers: { cookie: "ud_session=" + actor.token } } : {},
        ),
      )
    ).json()) as { data: { postId: string }[]; meta: { total: number } };
  const has = async (actor?: Actor) => (await listed(actor)).data.some((p) => p.postId === id);
  expect(await has(reader)).toBe(true);
  const before = (await listed(reader)).meta.total;

  for (let i = 0; i < 2; i += 1)
    expect((await call("hide", reader, undefined, id)).status).toBe(204);
  expect(await has(reader)).toBe(false);
  expect((await listed(reader)).meta.total).toBe(before - 1);
  expect(await has(peer)).toBe(true);
  expect(await has()).toBe(true);
  expect((await db.prisma.feedPost.findUniqueOrThrow({ where: { id } })).status).toBe("VISIBLE");
  expect(await db.prisma.feedPostHide.count({ where: { postId: id } })).toBe(1);

  for (let i = 0; i < 2; i += 1)
    expect((await call("unhide", reader, undefined, id)).status).toBe(204);
  expect(await has(reader)).toBe(true);

  expect((await call("hide", undefined, undefined, id)).status).toBe(401);
  expect((await call("hide", staff, undefined, id)).status).toBe(403);
  expect((await call("hide", reader, undefined, crypto.randomUUID())).status).toBe(404);
  await db.prisma.user.update({ where: { id: peer.id }, data: { accountStatus: "SUSPENDED" } });
  try {
    const suspended = await call("hide", peer, undefined, id);
    expect(suspended.status).toBe(403);
    expect(await suspended.json()).toMatchObject({ errorCode: "ACCOUNT_SUSPENDED" });
  } finally {
    await db.prisma.user.update({ where: { id: peer.id }, data: { accountStatus: "ACTIVE" } });
  }
  await db.prisma.feedPost.update({ where: { id }, data: { status: "REMOVED" } });
  expect((await call("hide", reader, undefined, id)).status).toBe(404);
});
