import { describe, expect, it } from "vitest";

import {
  channelMessageIdempotencyKey,
  connectionChannelRoom,
  connectionsBridgeMessage,
  joinChannelSchema,
  parseConnectionsBridgeMessage,
  sendChannelMessageSchema,
} from "./channel";

const ID = "01920000-0000-7000-8000-00000000000A";
const MSG = "01920000-0000-7000-8000-00000000000B";

describe("connections contract", () => {
  it("normalises ids and rejects unknown channel types and extra fields", () => {
    expect(joinChannelSchema.parse({ channelType: "FEED", channelId: ID }).channelId).toBe(
      ID.toLowerCase(),
    );
    expect(joinChannelSchema.safeParse({ channelType: "OTHER", channelId: ID }).success).toBe(
      false,
    );
    expect(
      sendChannelMessageSchema.safeParse({
        channelType: "FEED",
        channelId: ID,
        clientMsgId: MSG,
        text: "a",
        userId: ID,
      }).success,
    ).toBe(false);
  });
  it("trims text and rejects blank or oversized text", () => {
    const base = { channelType: "SAVED", channelId: ID, clientMsgId: MSG } as const;
    expect(sendChannelMessageSchema.parse({ ...base, text: "  hi  " }).text).toBe("hi");
    expect(sendChannelMessageSchema.safeParse({ ...base, text: "  " }).success).toBe(false);
    expect(sendChannelMessageSchema.safeParse({ ...base, text: "x".repeat(1001) }).success).toBe(
      false,
    );
  });
  it("builds case-insensitive room and idempotency keys", () => {
    expect(connectionChannelRoom("FEED", ID)).toBe(connectionChannelRoom("FEED", ID.toLowerCase()));
    expect(connectionChannelRoom("FEED", ID)).not.toBe(connectionChannelRoom("SAVED", ID));
    expect(channelMessageIdempotencyKey("u", "FEED", ID, MSG)).toBe(
      channelMessageIdempotencyKey("u", "FEED", ID.toLowerCase(), MSG.toLowerCase()),
    );
  });
  it("round-trips bridge messages and ignores malformed ones", () => {
    const message = {
      type: "channel_status_changed",
      payload: {
        channelType: "FEED",
        channelId: ID.toLowerCase(),
        status: "OPEN",
        expiresAt: null,
        choiceDeadlineAt: null,
        revealed: false,
      },
    } as const;
    expect(parseConnectionsBridgeMessage(connectionsBridgeMessage(message))).toEqual(message);
    expect(parseConnectionsBridgeMessage("{")).toBeNull();
    expect(parseConnectionsBridgeMessage('{"type":"x"}')).toBeNull();
  });
});
