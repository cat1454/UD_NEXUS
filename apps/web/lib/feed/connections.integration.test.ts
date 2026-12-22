import { CONSENT_POLICY_VERSION, type ConnectionsBridgeMessage } from "@ud-nexus/core";
import { closeFeedConnectionsForBlock } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createSession, deriveCsrfToken } from "@/lib/auth/session";

import { connectionRoutes, feedConnectionHooks } from "./connections-handlers";
import { feedRoutes } from "./handlers";

const HOUR = 3_600_000;
let now = new Date("2026-12-16T09:00:00Z");
let db: TestDatabase;
const published: ConnectionsBridgeMessage[] = [];
const idem = new Map<string, string>();
/** Khóa giới hạn gửi tin như Redis `SET NX PX`, tính theo đồng hồ của test. */
const slots = new Map<string, { expiresAt: number; token: string }>();
let isPublishBroken = false;
const deps: Parameters<typeof connectionRoutes>[1] = {
  publish: (message) => {
    if (isPublishBroken) return Promise.reject(new Error("Redis hỏng"));
    published.push(message);
    return Promise.resolve();
  },
  idempotency: () => ({
    get: (key) => Promise.resolve(idem.get(key) ?? null),
    claimId: (key, proposedId) => {
      const existing = idem.get(key);
      if (existing !== undefined) return Promise.resolve(existing);
      idem.set(key, proposedId);
      return Promise.resolve(proposedId);
    },
    claimSendSlot: (key, windowMs, token) => {
      const current = slots.get(key);
      if (current && current.expiresAt > now.getTime()) {
        return Promise.resolve(token !== undefined && current.token === token);
      }
      slots.set(key, { expiresAt: now.getTime() + windowMs, token: token ?? "1" });
      return Promise.resolve(true);
    },
  }),
  logger: { error: () => undefined },
};
const routes = connectionRoutes(
  () => db.prisma,
  deps,
  () => now,
);
interface Actor {
  id: string;
  token: string;
  email: string;
  studentCode: string;
  fullName: string;
}
let poster: Actor;
let stranger: Actor;
let commenters: Actor[];
const bodies: string[] = [];

async function login(key: string, universityId: string): Promise<Actor> {
  const studentCode = "SV" + key.toUpperCase();
  const fullName = "Trần " + key;
  const email = key + "@example.com";
  const { id } = await db.prisma.user.create({
    data: {
      universityId,
      email,
      fullName,
      studentCode,
      authProvider: "GOOGLE",
      providerSubject: key,
      systemRole: "STUDENT",
      verificationStatus: "DOMAIN_VERIFIED",
    },
  });
  await db.prisma.consentRecord.create({
    data: {
      userId: id,
      purpose: "CHAT_HISTORY",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    },
  });
  const { token } = await createSession(db.prisma, {
    userId: id,
    systemRole: "STUDENT",
    userAgent: "test",
    now,
  });
  return { id, token, email, studentCode, fullName };
}

beforeAll(async () => {
  db = await createTestDatabase("it_t104");
  const { id: universityId } = await db.prisma.university.create({
    data: { code: "DUT", name: "DUT" },
  });
  poster = await login("poster", universityId);
  stranger = await login("stranger", universityId);
  commenters = [];
  for (let i = 0; i < 7; i++) commenters.push(await login("commenter" + i, universityId));
}, 120000);
afterAll(async () => {
  await db?.drop();
});
beforeEach(() => {
  slots.clear();
});

type Op = keyof typeof routes;
async function call(
  op: Op,
  actor: Actor,
  options: { connectionId?: string; body?: object; query?: string; allowIdentity?: boolean } = {},
): Promise<Response> {
  const method = {
    request: "POST",
    accept: "POST",
    leave: "POST",
    send: "POST",
    list: "GET",
    messages: "GET",
    detail: "GET",
    reveal: "PUT",
    contacts: "GET",
    markRead: "PUT",
  }[op];
  const headers = new Headers({ "content-type": "application/json" });
  headers.set("cookie", "ud_session=" + actor.token);
  headers.set("x-csrf-token", deriveCsrfToken(actor.token));
  const url = "http://localhost/api/v1/connections" + (options.query ?? "");
  const res = await routes[op](
    new Request(url, {
      method,
      headers,
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    }),
    { params: Promise.resolve({ connectionId: options.connectionId ?? "" }) },
  );
  const payload = await res.clone().text();
  if (!options.allowIdentity) bodies.push(payload);
  return res;
}
const json = async <T = Record<string, unknown>>(res: Response) => (await res.json()) as T;

/** Bài mới của `poster` với một bình luận của mỗi người trong `by`; bí danh tạo sẵn như API-59. */
async function seedPost(by: Actor[]) {
  const post = await db.prisma.feedPost.create({
    data: { authorId: poster.id, body: "Ý tưởng thử nghiệm", createdAt: now },
  });
  await db.prisma.feedAlias.create({
    data: { postId: post.id, userId: poster.id, alias: "Chủ " + post.id.slice(-8) },
  });
  const comments: Record<string, string> = {};
  for (const [i, actor] of by.entries()) {
    await db.prisma.feedAlias.create({
      data: { postId: post.id, userId: actor.id, alias: `Khách ${i} ${post.id.slice(-6)}` },
    });
    const comment = await db.prisma.feedComment.create({
      data: { postId: post.id, authorId: actor.id, directionTag: "RISK", body: "Góp ý " + i },
    });
    comments[actor.id] = comment.id;
  }
  return { postId: post.id, comments };
}
async function requestFrom(actor: Actor, commentId: string) {
  return call("request", actor, { body: { commentId } });
}

describe("API-61..64 requests and channels", () => {
  it("keeps a declined request indistinguishable from pending for the sender until expiry", async () => {
    const start = now;
    const peer = commenters[6]!;
    const { comments } = await seedPost([peer]);
    const { connectionId } = await json<{ connectionId: string }>(
      await requestFrom(peer, comments[peer.id]!),
    );
    const outgoing = async () =>
      json<{ data: { connectionId: string; status: string }[] }>(
        await call("list", peer, { query: "?box=OUTGOING" }),
      );
    const before = await outgoing();
    expect(before.data).toContainEqual(
      expect.objectContaining({ connectionId, status: "REQUESTED" }),
    );
    expect((await call("leave", poster, { connectionId })).status).toBe(200);
    expect(await outgoing()).toEqual(before);
    const incoming = await json<{ data: { connectionId: string }[] }>(
      await call("list", poster, { query: "?box=INCOMING" }),
    );
    expect(incoming.data.map((row) => row.connectionId)).not.toContain(connectionId);
    expect(published.some((event) => event.payload.channelId === connectionId)).toBe(false);
    try {
      now = new Date(start.getTime() + 72 * HOUR);
      expect((await outgoing()).data.map((row) => row.connectionId)).not.toContain(connectionId);
    } finally {
      now = start;
    }
  });

  it("hides a sender cancellation even when the recipient already declined", async () => {
    const peer = commenters[6]!;
    const { comments } = await seedPost([peer]);
    const { connectionId } = await json<{ connectionId: string }>(
      await requestFrom(poster, comments[peer.id]!),
    );
    await call("leave", peer, { connectionId });
    await call("leave", poster, { connectionId });
    const sent = await json<{ data: { connectionId: string }[] }>(
      await call("list", poster, { query: "?box=OUTGOING" }),
    );
    expect(sent.data.map((row) => row.connectionId)).not.toContain(connectionId);
  });

  it("rejects a second request for the same pair from either side, even concurrently", async () => {
    const { comments } = await seedPost([commenters[0]!]);
    const commentId = comments[commenters[0]!.id]!;
    const results = await Promise.all([
      requestFrom(poster, commentId),
      requestFrom(commenters[0]!, commentId),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const loser = results.find((r) => r.status === 409)!;
    expect((await json<{ errorCode: string }>(loser)).errorCode).toBe("CONNECTION_REQUEST_EXISTS");
    expect((await requestFrom(poster, commentId)).status).toBe(409);
  });

  it("only lets the two parties of the comment send a request", async () => {
    const { comments } = await seedPost([commenters[1]!]);
    const commentId = comments[commenters[1]!.id]!;
    expect((await requestFrom(stranger, commentId)).status).toBe(403);
    expect((await requestFrom(commenters[1]!, "00000000-0000-7000-8000-000000000000")).status).toBe(
      404,
    );
    const own = await db.prisma.feedComment.create({
      data: {
        postId: (await db.prisma.feedComment.findUniqueOrThrow({ where: { id: commentId } }))
          .postId,
        authorId: poster.id,
        directionTag: "RISK",
        body: "Tự bình luận",
      },
    });
    expect((await requestFrom(poster, own.id)).status).toBe(403);
  });

  it("requires mutual consent, supports withdrawal, keeps WS-16 anonymous and enforces privacy", async () => {
    interface PeerIdentityDto {
      userId: string;
      displayName: string;
      university: string | null;
      contactEmail: string;
    }
    interface RevealDto {
      myRevealChoice: boolean;
      revealed: boolean;
      peerIdentity?: PeerIdentityDto;
    }
    interface DetailDto {
      connectionId: string;
      status: string;
      revealed: boolean;
      serverTime: string;
      myRevealChoice: boolean;
      peerIdentity?: PeerIdentityDto;
    }
    interface ContactDto extends PeerIdentityDto {
      source: "FEED" | "DROP";
      connectedAt: string;
    }
    interface ContactsPageDto {
      data: ContactDto[];
      meta: { page: number; size: number; total: number; totalPages: number };
    }

    const actor = commenters[2]!;
    await db.prisma.user.update({
      where: { id: actor.id },
      data: { schoolEmail: "actor.school@dut.udn.vn" },
    });
    const { comments } = await seedPost([actor]);
    const { connectionId } = await json<{ connectionId: string }>(
      await requestFrom(actor, comments[actor.id]!),
    );
    expect((await call("accept", poster, { connectionId })).status).toBe(200);
    const set = (who: Actor, reveal: boolean, allowIdentity = false) =>
      call("reveal", who, { connectionId, body: { reveal }, allowIdentity });

    expect((await set(stranger, true)).status).toBe(404);
    expect((await call("detail", stranger, { connectionId })).status).toBe(404);

    const firstYes = await set(actor, true);
    expect(firstYes.headers.get("cache-control")).toBe("private, no-store");
    expect(await json<RevealDto>(firstYes)).toEqual({ myRevealChoice: true, revealed: false });

    const hiddenDetail = await call("detail", poster, { connectionId });
    expect(hiddenDetail.headers.get("cache-control")).toBe("private, no-store");
    const hiddenBody = await json<DetailDto>(hiddenDetail);
    expect(hiddenBody.revealed).toBe(false);
    expect(hiddenBody.myRevealChoice).toBe(false);
    expect(hiddenBody.peerIdentity).toBeUndefined();
    expect(hiddenBody.serverTime).toBeTruthy();

    expect(await json<RevealDto>(await set(actor, false))).toEqual({
      myRevealChoice: false,
      revealed: false,
    });

    const publishedBefore = published.length;
    const responses = await Promise.all([set(actor, true, true), set(poster, true, true)]);
    expect(responses.map((r) => r.status)).toEqual([200, 200]);

    const revealEvents = published
      .slice(publishedBefore)
      .filter((m) => m.type === "channel_status_changed" && m.payload.channelId === connectionId);
    expect(revealEvents).toHaveLength(1);
    const eventText = JSON.stringify(revealEvents[0]);
    expect(eventText).toContain('"status":"REVEALED"');
    expect(eventText).toContain('"revealed":true');
    expect(eventText).not.toContain(actor.email);
    expect(eventText).not.toContain("actor.school@dut.udn.vn");
    expect(eventText).not.toContain(actor.fullName);
    expect(eventText).not.toContain("peerIdentity");

    // Gọi lại reveal: true khi đã REVEALED là idempotent, không phát lại WS-16.
    const repeatReveal = await set(poster, true, true);
    expect(repeatReveal.status).toBe(200);
    expect(
      published
        .slice(publishedBefore)
        .filter((m) => m.type === "channel_status_changed" && m.payload.channelId === connectionId),
    ).toHaveLength(1);

    const revealedDetailRes = await call("detail", poster, {
      connectionId,
      allowIdentity: true,
    });
    expect(revealedDetailRes.status).toBe(200);
    expect(revealedDetailRes.headers.get("cache-control")).toBe("private, no-store");
    const revealedDetail = await json<DetailDto>(revealedDetailRes);
    expect(revealedDetail.revealed).toBe(true);
    expect(revealedDetail.peerIdentity).toEqual({
      userId: actor.id,
      displayName: actor.fullName,
      university: "DUT",
      contactEmail: "actor.school@dut.udn.vn",
    });

    expect((await set(actor, false)).status).toBe(409);

    const contactsRes = await call("contacts", poster, {
      query: "?source=FEED&page=1&size=10",
      allowIdentity: true,
    });
    expect(contactsRes.status).toBe(200);
    expect(contactsRes.headers.get("cache-control")).toBe("private, no-store");
    const contactsPage = await json<ContactsPageDto>(contactsRes);
    expect(contactsPage.meta.page).toBe(1);
    expect(contactsPage.meta.size).toBe(10);
    expect(contactsPage.meta.total).toBeGreaterThanOrEqual(1);
    const matchedContact = contactsPage.data.find(
      (c) => c.userId === actor.id && c.source === "FEED",
    );
    expect(matchedContact).toBeDefined();
    expect(matchedContact?.displayName).toBe(actor.fullName);
    expect(matchedContact?.university).toBe("DUT");
    expect(matchedContact?.contactEmail).toBe("actor.school@dut.udn.vn");
    expect(matchedContact?.connectedAt).toBeTruthy();

    await db.prisma.user.update({
      where: { id: actor.id },
      data: { schoolEmail: null, verificationStatus: "MANUALLY_VERIFIED" },
    });
    const manualDetail = await json<DetailDto>(
      await call("detail", poster, { connectionId, allowIdentity: true }),
    );
    expect(manualDetail.peerIdentity?.contactEmail).toBe(actor.email);
    const manualContacts = await json<ContactsPageDto>(
      await call("contacts", poster, { query: "?source=FEED", allowIdentity: true }),
    );
    expect(manualContacts.data.find((c) => c.userId === actor.id)?.contactEmail).toBe(actor.email);
    await db.prisma.user.update({
      where: { id: actor.id },
      data: { verificationStatus: "DOMAIN_VERIFIED" },
    });
  });

  it("handles 72h/96h reveal window, closed channels, anon restrictions and blocks", async () => {
    const start = now;
    const peerA = commenters[3]!;
    const peerB = commenters[4]!;
    const { postId, comments } = await seedPost([peerA, peerB]);
    const connA = (
      await json<{ connectionId: string }>(await requestFrom(peerA, comments[peerA.id]!))
    ).connectionId;
    const connB = (
      await json<{ connectionId: string }>(await requestFrom(peerB, comments[peerB.id]!))
    ).connectionId;
    expect((await call("accept", poster, { connectionId: connA })).status).toBe(200);
    expect((await call("accept", poster, { connectionId: connB })).status).toBe(200);

    // Kênh đã rời (CLOSED) không cho chọn Xem danh tính.
    expect((await call("leave", peerB, { connectionId: connB })).status).toBe(200);
    const closedRes = await call("reveal", poster, {
      connectionId: connB,
      body: { reveal: true },
    });
    expect(closedRes.status).toBe(409);
    expect((await json<{ errorCode: string }>(closedRes)).errorCode).toBe("CHOICE_WINDOW_CLOSED");

    // Hạn 72 giờ (EXPIRED): vẫn cho chọn trong cửa sổ 24 giờ sau đó.
    try {
      now = new Date(start.getTime() + 73 * HOUR);
      const expiredOne = await call("reveal", peerA, {
        connectionId: connA,
        body: { reveal: true },
      });
      expect(expiredOne.status).toBe(200);
      expect(await json<{ revealed: boolean }>(expiredOne)).toEqual({
        myRevealChoice: true,
        revealed: false,
      });

      // Hết 72 + 24 = 96 giờ: chặn bằng CHOICE_WINDOW_CLOSED.
      now = new Date(start.getTime() + 96 * HOUR);
      const expiredWindow = await call("reveal", poster, {
        connectionId: connA,
        body: { reveal: true },
      });
      expect(expiredWindow.status).toBe(409);
      expect((await json<{ errorCode: string }>(expiredWindow)).errorCode).toBe(
        "CHOICE_WINDOW_CLOSED",
      );
    } finally {
      now = start;
    }

    // Bị hạn chế ẩn danh (ANON_RESTRICTED): 403.
    await db.prisma.user.update({
      where: { id: peerA.id },
      data: {
        accountStatus: "ANON_RESTRICTED",
        anonRestrictedUntil: new Date(start.getTime() + HOUR),
      },
    });
    try {
      const restricted = await call("reveal", peerA, {
        connectionId: connA,
        body: { reveal: true },
      });
      expect(restricted.status).toBe(403);
    } finally {
      await db.prisma.user.update({
        where: { id: peerA.id },
        data: { accountStatus: "ACTIVE", anonRestrictedUntil: null },
      });
    }

    // Đã chặn bí danh: reveal trả 409 ALIAS_BLOCKED, detail trả 404.
    await db.prisma.aliasBlock.create({
      data: {
        blockerId: poster.id,
        blockedUserId: peerA.id,
        contextType: "FEED_POST",
        contextId: postId,
        alias: "Ẩn danh",
      },
    });
    try {
      const blockedReveal = await call("reveal", poster, {
        connectionId: connA,
        body: { reveal: true },
      });
      expect(blockedReveal.status).toBe(409);
      expect((await json<{ errorCode: string }>(blockedReveal)).errorCode).toBe("ALIAS_BLOCKED");
      expect((await call("detail", poster, { connectionId: connA })).status).toBe(404);
      const afterBlockContacts = await json<{ data: { userId: string }[] }>(
        await call("contacts", poster, { query: "?source=FEED", allowIdentity: true }),
      );
      expect(afterBlockContacts.data.some((c) => c.userId === peerA.id)).toBe(false);
    } finally {
      await db.prisma.aliasBlock.deleteMany({
        where: { blockerId: poster.id, blockedUserId: peerA.id },
      });
    }
  });

  it("hides DROP contacts once the viewer or peer leaves the resulting team", async () => {
    const uni = await db.prisma.university.findFirstOrThrow();
    const unit = await db.prisma.organizerUnit.create({
      data: {
        name: "BTC Drop Contacts",
        unitType: "CLUB",
        universityId: uni.id,
        contactUserId: poster.id,
        contactName: poster.fullName,
        contactEmail: poster.email,
        status: "APPROVED",
      },
    });
    const comp = await db.prisma.competition.create({
      data: {
        slug: "drop-contacts-test-" + Date.now(),
        title: "Drop Contacts Test",
        template: "HACKATHON_48H",
        organizerUnitId: unit.id,
        createdById: poster.id,
        status: "PUBLISHED",
        registrationDeadline: new Date(now.getTime() + 7 * 24 * HOUR),
        minTeamSize: 2,
        maxTeamSize: 4,
        minUniversities: 1,
      },
    });
    const session = await db.prisma.dropSession.create({
      data: {
        competitionId: comp.id,
        startsAt: now,
        status: "CLOSED",
        promptSnapshot: "Prompt",
      },
    });
    const mate = commenters[5]!;
    const team = await db.prisma.team.create({
      data: {
        competitionId: comp.id,
        name: "Team Drop Contacts",
        status: "ELIGIBLE",
        source: "DROP_SESSION",
      },
    });
    await db.prisma.teamMember.createMany({
      data: [
        {
          teamId: team.id,
          competitionId: comp.id,
          userId: poster.id,
          universityId: uni.id,
          role: "LEADER",
        },
        {
          teamId: team.id,
          competitionId: comp.id,
          userId: mate.id,
          universityId: uni.id,
          role: "MEMBER",
        },
      ],
    });
    const room = await db.prisma.dropRoom.create({
      data: {
        sessionId: session.id,
        kind: "ONE_ON_ONE",
        status: "CLOSED",
        outcome: "TEAM_FORMED",
        createdTeamId: team.id,
        discussionEndsAt: now,
        choiceEndsAt: now,
        closedAt: now,
      },
    });
    await db.prisma.dropParticipant.createMany({
      data: [
        {
          sessionId: session.id,
          roomId: room.id,
          userId: poster.id,
          side: "SOLO",
          alias: "A",
          isDecider: true,
        },
        {
          sessionId: session.id,
          roomId: room.id,
          userId: mate.id,
          side: "SOLO",
          alias: "B",
          isDecider: true,
        },
      ],
    });

    const active = await json<{ data: { userId: string; source: string }[] }>(
      await call("contacts", poster, { query: "?source=DROP", allowIdentity: true }),
    );
    expect(active.data.some((c) => c.userId === mate.id && c.source === "DROP")).toBe(true);

    // Khi đồng đội rời đội -> không còn trong danh sách liên hệ DROP của poster.
    await db.prisma.teamMember.update({
      where: { teamId_userId: { teamId: team.id, userId: mate.id } },
      data: { leftAt: now },
    });
    const afterPeerLeft = await json<{ data: { userId: string; source: string }[] }>(
      await call("contacts", poster, { query: "?source=DROP", allowIdentity: true }),
    );
    expect(afterPeerLeft.data.some((c) => c.userId === mate.id)).toBe(false);
    expect(
      (
        await json<{ data: { userId: string; source: string }[] }>(
          await call("contacts", mate, { query: "?source=DROP", allowIdentity: true }),
        )
      ).data.some((c) => c.userId === poster.id),
    ).toBe(false);
  });
  it("opens a 72-hour channel only for the receiving side and is safe to repeat", async () => {
    const { comments } = await seedPost([commenters[2]!]);
    const created = await requestFrom(commenters[2]!, comments[commenters[2]!.id]!);
    expect(created.status).toBe(201);
    const dto = await json<{ connectionId: string; status: string; expiresAt: string | null }>(
      created,
    );
    expect(dto.status).toBe("REQUESTED");
    expect(dto.expiresAt).toBeNull();
    const id = dto.connectionId;
    expect((await call("accept", commenters[2]!, { connectionId: id })).status).toBe(403);
    expect((await call("accept", stranger, { connectionId: id })).status).toBe(404);
    const incoming = await json<{ data: { connectionId: string }[] }>(
      await call("list", poster, { query: "?box=INCOMING" }),
    );
    expect(incoming.data.map((c) => c.connectionId)).toContain(id);
    const outgoing = await json<{ data: { connectionId: string }[] }>(
      await call("list", commenters[2]!, { query: "?box=OUTGOING" }),
    );
    expect(outgoing.data.map((c) => c.connectionId)).toContain(id);

    const accepted = await call("accept", poster, { connectionId: id });
    expect(accepted.status).toBe(200);
    const opened = await json<{
      status: string;
      expiresAt: string;
      choiceDeadlineAt: string;
      myRevealChoice: boolean;
    }>(accepted);
    expect(opened.status).toBe("OPEN");
    expect(opened.expiresAt).toBe(new Date(now.getTime() + 72 * HOUR).toISOString());
    expect(opened.choiceDeadlineAt).toBe(new Date(now.getTime() + 96 * HOUR).toISOString());
    expect(opened.myRevealChoice).toBe(false);
    const again = await json<{ expiresAt: string }>(
      await call("accept", poster, { connectionId: id }),
    );
    expect(again.expiresAt).toBe(opened.expiresAt);
  });

  it("caps a post at five channels, including simultaneous accepts", async () => {
    const six = commenters.slice(0, 6);
    const { postId, comments } = await seedPost(six);
    const ids: string[] = [];
    for (const actor of six) {
      const res = await requestFrom(actor, comments[actor.id]!);
      expect(res.status).toBe(201);
      ids.push((await json<{ connectionId: string }>(res)).connectionId);
    }
    const results = await Promise.all(
      ids.map((id) => call("accept", poster, { connectionId: id })),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(5);
    const refused = results.filter((r) => r.status === 409);
    expect(refused).toHaveLength(1);
    expect((await json<{ errorCode: string }>(refused[0]!)).errorCode).toBe(
      "CONNECTION_LIMIT_REACHED",
    );
    expect(await db.prisma.feedConnection.count({ where: { postId, status: "OPEN" } })).toBe(5);
    const extra = await seedPost([]);
    expect(extra.postId).not.toBe(postId);
    const seventh = await db.prisma.feedComment.create({
      data: { postId, authorId: commenters[6]!.id, directionTag: "RISK", body: "Thứ bảy" },
    });
    const late = await requestFrom(commenters[6]!, seventh.id);
    expect(late.status).toBe(409);
    expect((await json<{ errorCode: string }>(late)).errorCode).toBe("CONNECTION_LIMIT_REACHED");
  });

  it("expires requests and channels by the clock and frees the slot", async () => {
    const start = now;
    const { comments, postId } = await seedPost([commenters[3]!, commenters[4]!]);
    const waiting = await json<{ connectionId: string }>(
      await requestFrom(commenters[3]!, comments[commenters[3]!.id]!),
    );
    const open = await json<{ connectionId: string }>(
      await requestFrom(commenters[4]!, comments[commenters[4]!.id]!),
    );
    expect((await call("accept", poster, { connectionId: open.connectionId })).status).toBe(200);
    expect(
      (
        await call("send", commenters[4]!, {
          connectionId: open.connectionId,
          body: { text: "Xin chào" },
        })
      ).status,
    ).toBe(201);

    now = new Date(start.getTime() + 72 * HOUR);
    const late = await call("accept", poster, { connectionId: waiting.connectionId });
    expect(late.status).toBe(409);
    expect((await json<{ errorCode: string }>(late)).errorCode).toBe("CONNECTION_NOT_OPEN");
    const blocked = await call("send", commenters[4]!, {
      connectionId: open.connectionId,
      body: { text: "Quá hạn" },
    });
    expect(blocked.status).toBe(409);
    expect((await json<{ errorCode: string }>(blocked)).errorCode).toBe("CONNECTION_NOT_OPEN");
    const expiredBox = await json<{ data: { connectionId: string; status: string }[] }>(
      await call("list", poster, { query: "?box=EXPIRED" }),
    );
    expect(expiredBox.data.find((c) => c.connectionId === open.connectionId)?.status).toBe(
      "EXPIRED",
    );
    expect((await call("messages", poster, { connectionId: open.connectionId })).status).toBe(200);
    for (const user of [commenters[3]!, commenters[4]!]) {
      const tooEarly = await requestFrom(user, comments[user.id]!);
      expect(tooEarly.status).toBe(409);
      expect(await json(tooEarly)).toMatchObject({ errorCode: "CONNECTION_REQUEST_EXISTS" });
    }
    now = new Date(start.getTime() + 96 * HOUR);
    const renewed = await requestFrom(commenters[3]!, comments[commenters[3]!.id]!);
    expect(renewed.status).toBe(201);
    expect(
      await db.prisma.feedConnection.count({ where: { postId, status: "REQUEST_EXPIRED" } }),
    ).toBe(1);

    now = new Date(start.getTime() + 96 * HOUR);
    // Sau khi Worker đã lưu CLOSED tự nhiên, cùng cặp vẫn được yêu cầu lại.
    await db.prisma.feedConnection.update({
      where: { id: open.connectionId },
      data: { status: "CLOSED", closedById: null },
    });
    expect((await requestFrom(commenters[4]!, comments[commenters[4]!.id]!)).status).toBe(201);
    const afterWindow = await json<{ data: unknown[] }>(
      await call("list", poster, { query: "?box=EXPIRED" }),
    );
    expect(
      afterWindow.data.find(
        (c) => (c as { connectionId: string }).connectionId === open.connectionId,
      ),
    ).toBeUndefined();
    now = start;
  });

  it("closes a channel when a party leaves, silently and repeatably", async () => {
    const { comments } = await seedPost([commenters[5]!]);
    const { connectionId } = await json<{ connectionId: string }>(
      await requestFrom(poster, comments[commenters[5]!.id]!),
    );
    await call("accept", commenters[5]!, { connectionId });
    expect((await call("leave", stranger, { connectionId })).status).toBe(404);
    const left = await call("leave", commenters[5]!, { connectionId });
    expect(await json(left)).toEqual({ connectionId, status: "CLOSED" });
    expect((await call("leave", commenters[5]!, { connectionId })).status).toBe(200);
    const sent = await call("send", poster, { connectionId, body: { text: "Còn đó không?" } });
    expect(sent.status).toBe(409);
    const row = await db.prisma.feedConnection.findUniqueOrThrow({ where: { id: connectionId } });
    expect(row.closedById).toBe(commenters[5]!.id);
  });
});

describe("API-65 messages", () => {
  async function openChannel(commenter: Actor) {
    const { comments } = await seedPost([commenter]);
    const { connectionId } = await json<{ connectionId: string }>(
      await requestFrom(commenter, comments[commenter.id]!),
    );
    await call("accept", poster, { connectionId });
    return connectionId;
  }

  it("pages by cursor, shows aliases only and hides outsiders", async () => {
    const connectionId = await openChannel(commenters[0]!);
    for (let i = 0; i < 5; i++) {
      now = new Date(now.getTime() + 1000);
      const who = i % 2 === 0 ? commenters[0]! : poster;
      expect((await call("send", who, { connectionId, body: { text: "Tin " + i } })).status).toBe(
        201,
      );
    }
    const first = await json<{
      data: { text: string; alias: string; isMine: boolean }[];
      nextCursor: string | null;
    }>(await call("messages", poster, { connectionId, query: "?size=2" }));
    expect(first.data.map((m) => m.text)).toEqual(["Tin 3", "Tin 4"]);
    expect(first.nextCursor).not.toBeNull();
    const second = await json<{ data: { text: string }[]; nextCursor: string | null }>(
      await call("messages", poster, { connectionId, query: `?size=2&before=${first.nextCursor}` }),
    );
    expect(second.data.map((m) => m.text)).toEqual(["Tin 1", "Tin 2"]);
    const last = await json<{ data: { text: string }[]; nextCursor: string | null }>(
      await call("messages", poster, {
        connectionId,
        query: `?size=2&before=${second.nextCursor}`,
      }),
    );
    expect(last.data.map((m) => m.text)).toEqual(["Tin 0"]);
    expect(last.nextCursor).toBeNull();
    expect(
      (await call("messages", poster, { connectionId, query: "?before=khong-hop-le" })).status,
    ).toBe(400);
    expect((await call("messages", stranger, { connectionId })).status).toBe(404);
    expect((await call("send", stranger, { connectionId, body: { text: "Xen vào" } })).status).toBe(
      404,
    );
  });

  it("filters personal info, replays clientMsgId and queues realtime events", async () => {
    const connectionId = await openChannel(commenters[1]!);
    const filtered = await call("send", poster, { connectionId, body: { text: "gọi 0905123456" } });
    expect(filtered.status).toBe(400);
    expect((await json<{ errorCode: string }>(filtered)).errorCode).toBe("CONTENT_FILTERED");
    const clientMsgId = "01920000-0000-7000-8000-000000000001";
    const [a, b] = await Promise.all([
      call("send", poster, { connectionId, body: { text: "Một lần", clientMsgId } }),
      call("send", poster, { connectionId, body: { text: "Một lần", clientMsgId } }),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect((await json<{ messageId: string }>(a)).messageId).toBe(
      (await json<{ messageId: string }>(b)).messageId,
    );
    expect(await db.prisma.feedConnectionMessage.count({ where: { connectionId } })).toBe(1);
    const row = await db.prisma.feedConnectionMessage.findFirstOrThrow({ where: { connectionId } });
    expect(row.purgeAfter.getTime() - row.createdAt.getTime()).toBe(90 * 24 * HOUR);
    const forChannel = published.filter((m) => m.payload.channelId === connectionId);
    expect(forChannel.map((m) => m.type)).toEqual([
      "channel_status_changed",
      "channel_message_created",
    ]);
    expect(JSON.stringify(forChannel)).not.toContain(poster.id);
    expect((await call("send", poster, { connectionId, body: { text: "   " } })).status).toBe(400);
    expect(
      (await call("send", poster, { connectionId, body: { text: "x".repeat(1001) } })).status,
    ).toBe(400);
  });

  it("counts unread per viewer, shows the last message and marks read forward only (T-367)", async () => {
    const commenter = commenters[4]!;
    const connectionId = await openChannel(commenter);
    type Item = {
      connectionId: string;
      unreadCount: number;
      lastMessage: { preview: string; sentAt: string; isMine: boolean } | null;
    };
    const find = async (actor: Actor) => {
      const page = await json<{ data: Item[] }>(await call("list", actor, { query: "?box=OPEN" }));
      return page.data.find((item) => item.connectionId === connectionId)!;
    };
    expect(await find(poster)).toMatchObject({ unreadCount: 0, lastMessage: null });

    const ids: string[] = [];
    for (const text of ["Một", "Hai", "Ba\n\nbốn"]) {
      now = new Date(now.getTime() + 1000);
      const sent = await call("send", commenter, { connectionId, body: { text } });
      ids.push((await json<{ messageId: string }>(sent)).messageId);
    }
    const created = published.filter(
      (m) => m.type === "channel_message_created" && m.payload.channelId === connectionId,
    );
    expect(created.at(-1)).toMatchObject({ recipientIds: [poster.id] });

    expect(await find(poster)).toMatchObject({
      unreadCount: 3,
      lastMessage: { preview: "Ba bốn", isMine: false },
    });
    expect(await find(commenter)).toMatchObject({
      unreadCount: 0,
      lastMessage: { preview: "Ba bốn", isMine: true },
    });

    // Tin bị ẩn do kiểm duyệt không được đếm, cũng không làm tin cuối.
    await db.prisma.feedConnectionMessage.update({
      where: { id: ids[2]! },
      data: { isHidden: true },
    });
    expect(await find(poster)).toMatchObject({ unreadCount: 2, lastMessage: { preview: "Hai" } });

    const readFirst = await call("markRead", poster, {
      connectionId,
      body: { messageId: ids[0] },
    });
    expect(readFirst.status).toBe(204);
    expect((await find(poster)).unreadCount).toBe(1);
    expect(published.at(-1)).toMatchObject({
      type: "channel_read",
      payload: { channelType: "FEED", channelId: connectionId, userId: poster.id },
    });

    expect((await call("markRead", poster, { connectionId, body: {} })).status).toBe(204);
    expect((await find(poster)).unreadCount).toBe(0);
    // Mốc chỉ tiến: đánh dấu lại tin cũ không làm tin mới thành chưa đọc, và không phát sự kiện.
    const before = published.length;
    expect(
      (await call("markRead", poster, { connectionId, body: { messageId: ids[0] } })).status,
    ).toBe(204);
    expect((await find(poster)).unreadCount).toBe(0);
    expect(published.length).toBe(before);

    expect(
      (
        await call("markRead", poster, {
          connectionId,
          body: { messageId: "01920000-0000-7000-8000-0000000000ff" },
        })
      ).status,
    ).toBe(404);
    expect((await call("markRead", stranger, { connectionId, body: {} })).status).toBe(404);
  });

  it("counts unread for a whole page in a fixed number of queries (T-367)", async () => {
    let queries = 0;
    const counted = db.prisma.$extends({
      query: {
        $allOperations: async ({ args, query }) => {
          queries += 1;
          const result: unknown = await query(args);
          return result;
        },
      },
    }) as unknown as typeof db.prisma;
    const countedRoutes = connectionRoutes(
      () => counted,
      deps,
      () => now,
    );
    async function listQueries() {
      queries = 0;
      const headers = new Headers({ cookie: "ud_session=" + poster.token });
      const res = await countedRoutes.list(
        new Request("http://localhost/api/v1/connections?box=OPEN&size=50", { headers }),
        { params: Promise.resolve({}) },
      );
      expect(res.status).toBe(200);
      return queries;
    }
    const small = await listQueries();
    await openChannel(commenters[5]!);
    await openChannel(commenters[6]!);
    expect(await listQueries()).toBe(small);
  });

  it("keeps the committed result when publishing to Realtime fails", async () => {
    const connectionId = await openChannel(commenters[3]!);
    isPublishBroken = true;
    try {
      const sent = await call("send", poster, { connectionId, body: { text: "Redis đang lỗi" } });
      expect(sent.status).toBe(201);
      const leaving = await call("leave", poster, { connectionId });
      expect(leaving.status).toBe(200);
    } finally {
      isPublishBroken = false;
    }
    expect(await db.prisma.feedConnectionMessage.count({ where: { connectionId } })).toBe(1);
    const row = await db.prisma.feedConnection.findUniqueOrThrow({ where: { id: connectionId } });
    expect(row.status).toBe("CLOSED");
  });

  it("blocks restricted accounts from requesting, accepting and sending", async () => {
    const connectionId = await openChannel(commenters[2]!);
    const { comments } = await seedPost([commenters[2]!]);
    await db.prisma.user.update({
      where: { id: poster.id },
      data: {
        accountStatus: "ANON_RESTRICTED",
        anonRestrictedUntil: new Date(now.getTime() + HOUR),
      },
    });
    expect((await call("send", poster, { connectionId, body: { text: "Xin chào" } })).status).toBe(
      403,
    );
    expect((await requestFrom(poster, comments[commenters[2]!.id]!)).status).toBe(403);
    expect((await call("list", poster)).status).toBe(200);
    await db.prisma.user.update({
      where: { id: poster.id },
      data: { accountStatus: "ACTIVE", anonRestrictedUntil: null },
    });
    expect((await call("send", poster, { connectionId, body: { text: "Xin chào" } })).status).toBe(
      201,
    );
  });

  it("serializes the hourly requester limit across different posts", async () => {
    const posts = [];
    for (let i = 0; i < 21; i += 1) {
      const { comments } = await seedPost([stranger]);
      posts.push(comments[stranger.id]!);
    }
    for (const id of posts.slice(0, 19)) expect((await requestFrom(stranger, id)).status).toBe(201);
    const pair = await Promise.all(posts.slice(19).map((id) => requestFrom(stranger, id)));
    expect(pair.map((reply) => reply.status).sort()).toEqual([201, 429]);
  });

  it("refuses a pair that has blocked each other", async () => {
    const { comments } = await seedPost([commenters[6]!]);
    await db.prisma.aliasBlock.create({
      data: {
        blockerId: poster.id,
        blockedUserId: commenters[6]!.id,
        contextType: "FEED_POST",
        contextId: "00000000-0000-7000-8000-000000000001",
        alias: "x",
      },
    });
    const res = await requestFrom(commenters[6]!, comments[commenters[6]!.id]!);
    expect(res.status).toBe(409);
    expect((await json<{ errorCode: string }>(res)).errorCode).toBe("ALIAS_BLOCKED");
  });
});

describe("closing and pausing channels", () => {
  const block = (blockerId: string, blockedUserId: string) =>
    db.prisma.aliasBlock.create({
      data: {
        blockerId,
        blockedUserId,
        contextType: "FEED_POST",
        contextId: "00000000-0000-7000-8000-000000000002",
        alias: "x",
      },
    });
  async function openAndPending(open: Actor, pending: Actor) {
    const { postId, comments } = await seedPost([open, pending]);
    const opened = await json<{ connectionId: string }>(
      await requestFrom(open, comments[open.id]!),
    );
    expect((await call("accept", poster, { connectionId: opened.connectionId })).status).toBe(200);
    const requested = await json<{ connectionId: string }>(
      await requestFrom(pending, comments[pending.id]!),
    );
    return { postId, openId: opened.connectionId, pendingId: requested.connectionId };
  }

  it.each(["OPEN", "REVEALED"])(
    "closes %s channels and cancels pending requests when the post is deleted",
    async (status) => {
      const { postId, openId, pendingId } = await openAndPending(commenters[0]!, commenters[1]!);
      if (status === "REVEALED") {
        await db.prisma.feedConnection.update({
          where: { id: openId },
          data: { status, revealedAt: now, revealByPoster: true, revealByCommenter: true },
        });
      }
      const feed = feedRoutes(
        () => db.prisma,
        () => now,
        feedConnectionHooks({
          publish: (message) => {
            published.push(message);
            return Promise.resolve();
          },
          idempotency: () => {
            throw new Error("Không dùng khi xóa bài");
          },
          logger: { error: () => undefined },
        }),
      );
      published.length = 0;
      const headers = new Headers({
        cookie: "ud_session=" + poster.token,
        "x-csrf-token": deriveCsrfToken(poster.token),
      });
      const removed = await feed.remove(
        new Request("http://localhost/api/v1/feed/posts/" + postId, { method: "DELETE", headers }),
        { params: Promise.resolve({ postId }) },
      );
      expect(removed.status).toBe(204);
      const rows = await db.prisma.feedConnection.findMany({ where: { postId } });
      expect(rows.map((r) => r.status)).toEqual(["CLOSED", "CLOSED"]);
      // WS-16: Realtime báo kênh đóng cho người đang mở kênh, không chỉ chờ lần gửi sau trả 409.
      expect(published).toHaveLength(2);
      for (const channelId of [openId, pendingId]) {
        expect(published.find((m) => m.payload.channelId === channelId)).toMatchObject({
          type: "channel_status_changed",
          payload: { status: "CLOSED" },
        });
      }
      const sent = await call("send", commenters[0]!, {
        connectionId: openId,
        body: { text: "Còn không?" },
      });
      expect(sent.status).toBe(409);
      expect((await json<{ errorCode: string }>(sent)).errorCode).toBe("CONNECTION_NOT_OPEN");
      expect((await call("accept", poster, { connectionId: pendingId })).status).toBe(409);
      const incoming = await json<{ data: { connectionId: string }[] }>(
        await call("list", poster, { query: "?box=INCOMING" }),
      );
      expect(incoming.data.map((c) => c.connectionId)).not.toContain(pendingId);
    },
  );

  it("closes the pair's channels and cancels requests when one side blocks the other", async () => {
    const { openId, pendingId } = await openAndPending(commenters[2]!, commenters[3]!);
    await block(poster.id, commenters[3]!.id);
    const accepted = await call("accept", poster, { connectionId: pendingId });
    expect(accepted.status).toBe(409);
    expect((await json<{ errorCode: string }>(accepted)).errorCode).toBe("ALIAS_BLOCKED");
    await block(commenters[2]!.id, poster.id);
    const closed = await db.prisma.$transaction((tx) =>
      closeFeedConnectionsForBlock(tx, commenters[2]!.id, poster.id),
    );
    expect(closed.map((c) => c.id)).toContain(openId);
    expect(
      await db.prisma.feedConnection.count({
        where: {
          status: { in: ["REQUESTED", "OPEN", "REVEALED"] },
          OR: [{ posterId: commenters[2]!.id }, { commenterId: commenters[2]!.id }],
        },
      }),
    ).toBe(0);
    await db.prisma.$transaction((tx) =>
      closeFeedConnectionsForBlock(tx, poster.id, commenters[3]!.id),
    );
    const rows = await db.prisma.feedConnection.findMany({
      where: { id: { in: [openId, pendingId] } },
    });
    expect(rows.find((row) => row.id === openId)).toMatchObject({
      status: "CLOSED",
      closedById: commenters[2]!.id,
    });
    expect(rows.find((row) => row.id === pendingId)).toMatchObject({
      status: "CLOSED",
      closedById: poster.id,
    });
    await db.prisma.aliasBlock.deleteMany({});
  });

  it("pauses requests, accepts and messages while the post is hidden by reports", async () => {
    const { postId, openId, pendingId } = await openAndPending(commenters[4]!, commenters[5]!);
    await db.prisma.feedPost.update({ where: { id: postId }, data: { status: "AUTO_HIDDEN" } });
    const sent = await call("send", poster, { connectionId: openId, body: { text: "Chào" } });
    expect(sent.status).toBe(409);
    expect((await json<{ errorCode: string }>(sent)).errorCode).toBe("CONNECTION_NOT_OPEN");
    expect((await call("accept", poster, { connectionId: pendingId })).status).toBe(409);
    const hiddenComment = await db.prisma.feedComment.findFirstOrThrow({
      where: { postId, authorId: commenters[4]!.id },
    });
    expect((await requestFrom(poster, hiddenComment.id)).status).toBe(404);
    // Tạm ngừng, không đóng: kênh và yêu cầu còn nguyên để tiếp tục khi kiểm duyệt bác báo cáo.
    const statuses = await db.prisma.feedConnection.findMany({
      where: { postId },
    });
    expect(statuses).toHaveLength(2);
    expect(statuses.find((row) => row.id === openId)?.status).toBe("OPEN");
    expect(statuses.find((row) => row.id === pendingId)?.status).toBe("REQUESTED");
    await db.prisma.feedPost.update({ where: { id: postId }, data: { status: "VISIBLE" } });
    expect(
      (await call("send", poster, { connectionId: openId, body: { text: "Chào lại" } })).status,
    ).toBe(201);
  });

  it("limits one message per second per account, shared with Socket.IO", async () => {
    const { openId } = await openAndPending(commenters[0]!, commenters[1]!);
    const send = () => call("send", poster, { connectionId: openId, body: { text: "Nhanh" } });
    expect((await send()).status).toBe(201);
    const limited = await send();
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("1");
    now = new Date(now.getTime() + 1000);
    expect((await send()).status).toBe(201);
    now = new Date(now.getTime() + 1000);
    // WS-14 vừa giữ cùng khóa của tài khoản này: HTTP phải chờ.
    slots.set("rate_limit:feed_channel_message:user:" + poster.id, {
      expiresAt: now.getTime() + 1000,
      token: "1",
    });
    expect((await send()).status).toBe(429);
  });

  it("enforces CHAT_HISTORY consent, blocks CLOSED decline-oracle/re-requests, enqueues accept notify, and rejects NUL/zero-width text", async () => {
    const { comments } = await seedPost([commenters[0]!, commenters[1]!]);
    // Từ chối yêu cầu (leave khi REQUESTED) phải giữ cửa sổ 72h+24h như hết hạn im lặng (QT6).
    const declined = await json<{ connectionId: string }>(
      await requestFrom(commenters[0]!, comments[commenters[0]!.id]!),
    );
    expect((await call("leave", poster, { connectionId: declined.connectionId })).status).toBe(200);
    expect(
      (await call("messages", commenters[0]!, { connectionId: declined.connectionId })).status,
    ).toBe(404);
    const spamRetry = await requestFrom(commenters[0]!, comments[commenters[0]!.id]!);
    expect(spamRetry.status).toBe(409);
    expect(await json(spamRetry)).toMatchObject({ errorCode: "CONNECTION_REQUEST_EXISTS" });

    // Chấp nhận yêu cầu sinh Outbox NOTIFY cho bên gửi.
    const created = await json<{ connectionId: string }>(
      await requestFrom(commenters[1]!, comments[commenters[1]!.id]!),
    );
    const acceptRes = await call("accept", poster, { connectionId: created.connectionId });
    expect(acceptRes.status).toBe(200);
    const acceptNotify = await db.prisma.outboxEvent.findFirstOrThrow({
      where: {
        aggregateId: created.connectionId,
        eventType: "NOTIFY",
        idempotencyKey: `notify:feed-accepted:${created.connectionId}`,
      },
    });
    expect(acceptNotify.payload).toMatchObject({
      type: "FEED_CONNECTION_ACCEPTED",
      recipientIds: [commenters[1]!.id],
    });

    // Ký tự NUL và chuỗi chỉ có ký tự định dạng vô hình bị chặn 400.
    expect(
      (
        await call("send", poster, {
          connectionId: created.connectionId,
          body: { text: "a\u0000b" },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call("send", poster, {
          connectionId: created.connectionId,
          body: { text: "\u200B\uFEFF" },
        })
      ).status,
    ).toBe(400);

    // QT12: rút CHAT_HISTORY chặn gửi tin (CONSENT_REQUIRED) nhưng vẫn đọc lịch sử.
    await db.prisma.consentRecord.updateMany({
      where: { userId: commenters[1]!.id, purpose: "CHAT_HISTORY" },
      data: { withdrawnAt: now },
    });
    const noConsent = await call("send", commenters[1]!, {
      connectionId: created.connectionId,
      body: { text: "Sau khi rút" },
    });
    expect(noConsent.status).toBe(403);
    expect(await json(noConsent)).toMatchObject({ errorCode: "CONSENT_REQUIRED" });
    expect(
      (await call("messages", commenters[1]!, { connectionId: created.connectionId })).status,
    ).toBe(200);
    await db.prisma.consentRecord.updateMany({
      where: { userId: commenters[1]!.id, purpose: "CHAT_HISTORY" },
      data: { withdrawnAt: null },
    });
  });

  it.each(["poster", "commenter"])(
    "QT6: %s can leave a revealed channel exactly once",
    async (side) => {
      const peer = commenters[1]!;
      now = new Date(now.getTime() + 1);
      const { comments } = await seedPost([peer]);
      const { connectionId } = await json<{ connectionId: string }>(
        await requestFrom(peer, comments[peer.id]!),
      );
      expect((await call("accept", poster, { connectionId })).status).toBe(200);
      await db.prisma.feedConnection.update({
        where: { id: connectionId },
        data: {
          status: "REVEALED",
          revealedAt: now,
          revealByPoster: true,
          revealByCommenter: true,
        },
      });
      published.length = 0;
      const actor = side === "poster" ? poster : peer;
      const other = side === "poster" ? peer : poster;
      const left = await call("leave", actor, { connectionId });
      expect(left.status).toBe(200);
      expect(await json(left)).toEqual({ connectionId, status: "CLOSED" });
      const contacts = async () =>
        json<{ data: { userId: string }[]; meta: { total: number } }>(
          await call("contacts", poster, { query: "?source=FEED&size=1", allowIdentity: true }),
        );
      const saved = await contacts();
      expect(saved.data[0]?.userId).toBe(peer.id);
      await db.prisma.user.update({ where: { id: peer.id }, data: { anonymizedAt: now } });
      try {
        const filtered = await contacts();
        expect(filtered.meta.total).toBe(saved.meta.total - 1);
        expect(filtered.data).toHaveLength(Math.min(1, filtered.meta.total));
      } finally {
        await db.prisma.user.update({ where: { id: peer.id }, data: { anonymizedAt: null } });
      }
      expect((await call("leave", other, { connectionId })).status).toBe(200);
      expect(published).toMatchObject([
        {
          type: "channel_status_changed",
          payload: { channelId: connectionId, status: "CLOSED" },
        },
      ]);
      expect(
        await db.prisma.feedConnection.findUniqueOrThrow({ where: { id: connectionId } }),
      ).toMatchObject({
        status: "CLOSED",
        closedById: actor.id,
        revealedAt: now,
        revealByPoster: true,
        revealByCommenter: true,
      });
      const sent = await call("send", other, { connectionId, body: { text: "Sau khi rời" } });
      expect(sent.status).toBe(409);
      expect(await json(sent)).toMatchObject({ errorCode: "CONNECTION_NOT_OPEN" });
    },
  );
});

it("E2E-08/09: posts, comments, reacts, connects, exchanges a message and expires at 72 hours", async () => {
  const feed = feedRoutes(
    () => db.prisma,
    () => now,
  );
  const university = await db.prisma.university.findUniqueOrThrow({ where: { code: "DUT" } });
  const author = await login("flowauthor", university.id);
  const peer = await login("flowpeer", university.id);
  async function publish(
    op: "create" | "reply" | "rate",
    actor: Actor,
    body?: object,
    postId = "",
  ) {
    const req = new Request("http://localhost/api/v1/feed/posts", {
      method: op === "rate" ? "PUT" : "POST",
      headers: {
        "content-type": "application/json",
        cookie: "ud_session=" + actor.token,
        "x-csrf-token": deriveCsrfToken(actor.token),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return feed[op](req, { params: Promise.resolve({ postId, type: "CREATIVE" }) });
  }
  const post = await publish("create", author, { content: "Ứng dụng chia sẻ giáo trình" });
  expect(post.status).toBe(201);
  const { postId } = await json<{ postId: string }>(post);
  const comment = await publish(
    "reply",
    peer,
    { content: "Nên hỗ trợ đọc ngoại tuyến", tag: "TECH_CONTRIBUTION" },
    postId,
  );
  expect(comment.status).toBe(201);
  const { commentId, alias } = await json<{ commentId: string; alias: string }>(comment);
  expect((await publish("rate", peer, undefined, postId)).status).toBe(204);
  const request = await requestFrom(peer, commentId);
  expect(request.status).toBe(201);
  const { connectionId } = await json<{ connectionId: string }>(request);
  const notification = await db.prisma.outboxEvent.findFirstOrThrow({
    where: { aggregateId: connectionId, eventType: "NOTIFY" },
  });
  expect(notification.payload).toMatchObject({
    type: "FEED_CONNECTION_REQUESTED",
    recipientIds: [author.id],
  });
  expect(JSON.stringify(notification.payload)).not.toContain(peer.id);
  const accepted = await call("accept", author, { connectionId });
  expect(accepted.status).toBe(200);
  expect(await json(accepted)).toMatchObject({ status: "OPEN", peerAlias: alias });
  const send = () => call("send", peer, { connectionId, body: { text: "Cùng thử nhé" } });
  expect((await send()).status).toBe(201);
  const messages = await call("messages", author, { connectionId });
  expect(await messages.text()).toContain("Cùng thử nhé");
  const start = now;
  try {
    now = new Date(start.getTime() + 72 * HOUR);
    const expired = await send();
    expect(expired.status).toBe(409);
    expect(await json(expired)).toMatchObject({ errorCode: "CONNECTION_NOT_OPEN" });
  } finally {
    now = start;
  }
  expect(await db.prisma.feedConnectionMessage.count({ where: { connectionId } })).toBe(1);
});

it("never exposes user identifiers in any response", () => {
  const everyone = [poster, stranger, ...commenters];
  const forbidden = everyone.flatMap((u) => [u.id, u.email, u.studentCode, u.fullName]);
  expect(bodies.length).toBeGreaterThan(30);
  for (const body of bodies) {
    for (const value of forbidden) expect(body).not.toContain(value);
    expect(body).not.toMatch(
      /"(authorId|userId|email|studentCode|fullName|posterId|commenterId|requesterId|senderId|closedById)"/,
    );
  }
});
