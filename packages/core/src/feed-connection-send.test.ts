import { describe, expect, it } from "vitest";

import { feedChannelJoinDecision, isFeedReminderDue } from "./feed-connection";
import {
  sendFeedChannelMessage,
  type FeedChannelFacts,
  type FeedChannelStore,
  type FeedStoredMessage,
} from "./feed-connection-send";

const HOUR = 3_600_000;
const NOW = new Date("2026-12-16T00:00:00Z");
const ID = "01920000-0000-7000-8000-0000000000aa";
const CLIENT = "01920000-0000-7000-8000-0000000000bb";

function facts(overrides: Partial<FeedChannelFacts> = {}): FeedChannelFacts {
  return {
    id: ID,
    status: "OPEN",
    requestExpiresAt: new Date(NOW.getTime() + HOUR),
    expiresAt: new Date(NOW.getTime() + 10 * HOUR),
    revealDeadline: new Date(NOW.getTime() + 34 * HOUR),
    isBlocked: false,
    isPostVisible: true,
    sender: { accountStatus: "ACTIVE", anonRestrictedUntil: null, hasChatConsent: true },
    senderAlias: "Bí danh",
    ...overrides,
  };
}

function setup(f: FeedChannelFacts | null) {
  const messages = new Map<string, FeedStoredMessage>();
  let inTransaction = false;
  let redisCalledInsideTx = false;
  const store: FeedChannelStore = {
    findAccess: () => Promise.resolve(f),
    findMessage: (_channelId, _userId, id) => Promise.resolve(messages.get(id) ?? null),
    transaction: async (_channelId, _userId, run) => {
      inTransaction = true;
      try {
        return await run({
          facts: f,
          findMessage: (id) => Promise.resolve(messages.get(id) ?? null),
          createMessage: (data) => {
            const existing = messages.get(data.id);
            if (existing) return Promise.resolve({ message: existing, isNew: false });
            const message = {
              id: data.id,
              body: data.body,
              createdAt: data.createdAt,
            };
            messages.set(message.id, message);
            return Promise.resolve({ message, isNew: true });
          },
        });
      } finally {
        inTransaction = false;
      }
    },
  };
  const keys = new Map<string, string>();
  const slots = new Map<string, string>();
  const slotKeys: string[] = [];
  const idempotency = {
    get: (key: string) => {
      if (inTransaction) redisCalledInsideTx = true;
      return Promise.resolve(keys.get(key) ?? null);
    },
    claimId: (key: string, proposedId: string) => {
      if (inTransaction) redisCalledInsideTx = true;
      const existing = keys.get(key);
      if (existing !== undefined) return Promise.resolve(existing);
      keys.set(key, proposedId);
      return Promise.resolve(proposedId);
    },
    claimSendSlot: (key: string, _windowMs: number, token?: string) => {
      if (inTransaction) redisCalledInsideTx = true;
      const current = slots.get(key);
      if (current === undefined) {
        slots.set(key, token ?? "1");
        slotKeys.push(key);
        return Promise.resolve(true);
      }
      return Promise.resolve(token !== undefined && current === token);
    },
  };
  return {
    store,
    idempotency,
    messages,
    slots: slotKeys,
    wasRedisCalledInsideTx: () => redisCalledInsideTx,
  };
}
const request = { channelId: ID, userId: "u", clientMsgId: CLIENT, text: "Xin chào", now: NOW };

describe("sendFeedChannelMessage", () => {
  it("stores a message and replays the same clientMsgId without a second row", async () => {
    const { store, idempotency, messages, wasRedisCalledInsideTx } = setup(facts());
    const first = await sendFeedChannelMessage(store, idempotency, request);
    const second = await sendFeedChannelMessage(store, idempotency, request);
    expect([first.isReplay, second.isReplay]).toEqual([false, true]);
    expect(second.messageId).toBe(first.messageId);
    expect(messages.size).toBe(1);
    expect(wasRedisCalledInsideTx()).toBe(false);
  });
  it.each([
    ["non-party", null, "NOT_FOUND"],
    [
      "restricted",
      facts({
        sender: {
          accountStatus: "ANON_RESTRICTED",
          anonRestrictedUntil: null,
          hasChatConsent: true,
        },
      }),
      "ANON_RESTRICTED",
    ],
    [
      "missing CHAT_HISTORY consent",
      facts({
        sender: { accountStatus: "ACTIVE", anonRestrictedUntil: null, hasChatConsent: false },
      }),
      "CONSENT_REQUIRED",
    ],
    ["blocked", facts({ isBlocked: true }), "ALIAS_BLOCKED"],
    ["closed", facts({ status: "CLOSED" }), "CONNECTION_NOT_OPEN"],
    ["pending", facts({ status: "REQUESTED", expiresAt: null }), "CONNECTION_NOT_OPEN"],
    ["expired", facts({ expiresAt: NOW }), "CONNECTION_NOT_OPEN"],
    ["post hidden", facts({ isPostVisible: false }), "CONNECTION_NOT_OPEN"],
  ])("refuses %s", async (_name, f, code) => {
    const { store, idempotency, messages } = setup(f);
    await expect(sendFeedChannelMessage(store, idempotency, request)).rejects.toMatchObject({
      errorCode: code,
    });
    expect(messages.size).toBe(0);
  });
  it("filters personal info", async () => {
    const { store, idempotency } = setup(facts());
    await expect(
      sendFeedChannelMessage(store, idempotency, { ...request, text: "0905123456" }),
    ).rejects.toMatchObject({ errorCode: "CONTENT_FILTERED" });
  });
  it("limits one message per second per account with a transport-independent key", async () => {
    const { store, idempotency, messages, slots } = setup(facts());
    await sendFeedChannelMessage(store, idempotency, { ...request, clientMsgId: undefined });
    await expect(
      sendFeedChannelMessage(store, idempotency, { ...request, clientMsgId: undefined }),
    ).rejects.toMatchObject({ errorCode: "RATE_LIMITED", details: { retryAfterSeconds: 1 } });
    expect(messages.size).toBe(1);
    expect(slots).toEqual(["rate_limit:feed_channel_message:user:u"]);
  });
  it("lets a replay through the limit and does not spend a slot on refused text", async () => {
    const { store, idempotency, slots } = setup(facts());
    await expect(
      sendFeedChannelMessage(store, idempotency, { ...request, text: "0905123456" }),
    ).rejects.toMatchObject({ errorCode: "CONTENT_FILTERED" });
    expect(slots).toEqual([]);
    await sendFeedChannelMessage(store, idempotency, request);
    expect((await sendFeedChannelMessage(store, idempotency, request)).isReplay).toBe(true);
  });
});

describe("feed channel join and reminder", () => {
  const row = (status: string, expiresInHours: number | null) => ({
    id: ID,
    status,
    requestExpiresAt: new Date(NOW.getTime() + HOUR),
    expiresAt: expiresInHours === null ? null : new Date(NOW.getTime() + expiresInHours * HOUR),
    revealDeadline:
      expiresInHours === null ? null : new Date(NOW.getTime() + (expiresInHours + 24) * HOUR),
  });
  it("joins read-only during the 24-hour window and never when blocked or closed", () => {
    expect(feedChannelJoinDecision(row("OPEN", 5), { isBlocked: false }, NOW)?.isReadOnly).toBe(
      false,
    );
    expect(feedChannelJoinDecision(row("OPEN", -1), { isBlocked: false }, NOW)).toMatchObject({
      isReadOnly: true,
      status: { status: "EXPIRED" },
    });
    expect(feedChannelJoinDecision(row("OPEN", -24), { isBlocked: false }, NOW)).toBeNull();
    expect(feedChannelJoinDecision(row("OPEN", 5), { isBlocked: true }, NOW)).toBeNull();
    expect(feedChannelJoinDecision(row("CLOSED", 5), { isBlocked: false }, NOW)).toBeNull();
    expect(feedChannelJoinDecision(row("REQUESTED", null), { isBlocked: false }, NOW)).toBeNull();
  });
  it("joins read-only while the post is hidden by reports", () => {
    expect(
      feedChannelJoinDecision(row("OPEN", 5), { isBlocked: false, isPostVisible: false }, NOW)
        ?.isReadOnly,
    ).toBe(true);
  });
  it("is due for a reminder only for OPEN channels within 12 hours", () => {
    expect(isFeedReminderDue(row("OPEN", 12), NOW)).toBe(true);
    expect(isFeedReminderDue(row("OPEN", 12.5), NOW)).toBe(false);
    expect(isFeedReminderDue(row("OPEN", 0), NOW)).toBe(false);
    expect(isFeedReminderDue(row("CLOSED", 5), NOW)).toBe(false);
  });
});
