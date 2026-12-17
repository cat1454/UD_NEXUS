import { describe, expect, it } from "vitest";
import {
  canSendChannelMessage,
  channelWindow,
  connectionPeer,
  connectionRequestExpiresAt,
  effectiveConnectionStatus,
  feedMessagePurgeAfter,
} from "./feed-connection";

const t0 = new Date("2026-12-16T00:00:00Z");
const at = (hours: number) => new Date(t0.getTime() + hours * 3_600_000);

describe("feed connection policy", () => {
  it("expires a request exactly 72 hours after creation", () => {
    const row = {
      status: "REQUESTED",
      requestExpiresAt: connectionRequestExpiresAt(t0),
      expiresAt: null,
      revealDeadline: null,
    };
    expect(effectiveConnectionStatus(row, at(71.99))).toBe("REQUESTED");
    expect(effectiveConnectionStatus(row, at(72))).toBe("REQUEST_EXPIRED");
  });
  it("opens a 72-hour channel with a 24-hour reveal window afterwards", () => {
    const { expiresAt, revealDeadline } = channelWindow(t0);
    expect(expiresAt).toEqual(at(72));
    expect(revealDeadline).toEqual(at(96));
    const row = { status: "OPEN", requestExpiresAt: t0, expiresAt, revealDeadline };
    expect(canSendChannelMessage(row, at(71))).toBe(true);
    expect(canSendChannelMessage(row, at(72))).toBe(false);
    expect(effectiveConnectionStatus(row, at(72))).toBe("EXPIRED");
    expect(effectiveConnectionStatus(row, at(96))).toBe("CLOSED");
    expect(effectiveConnectionStatus({ ...row, status: "EXPIRED" }, at(96))).toBe("CLOSED");
    expect(effectiveConnectionStatus({ ...row, status: "REVEALED" }, at(96))).toBe("REVEALED");
  });
  it("never sends into closed or requested channels", () => {
    const base = { requestExpiresAt: t0, expiresAt: at(72), revealDeadline: at(96) };
    for (const status of ["CLOSED", "REQUESTED", "EXPIRED", "REQUEST_EXPIRED"])
      expect(canSendChannelMessage({ ...base, status }, t0)).toBe(false);
  });
  it("keeps revealed status after expiry", () => {
    const row = {
      status: "REVEALED",
      requestExpiresAt: t0,
      expiresAt: at(72),
      revealDeadline: at(96),
    };
    expect(effectiveConnectionStatus(row, at(80))).toBe("REVEALED");
  });
  it("purges messages after 90 days", () => {
    expect(feedMessagePurgeAfter(t0).toISOString()).toBe("2027-03-16T00:00:00.000Z");
  });
  it("identifies only the two parties", () => {
    const row = { posterId: "a", commenterId: "b" };
    expect([connectionPeer(row, "a"), connectionPeer(row, "b"), connectionPeer(row, "c")]).toEqual([
      "POSTER",
      "COMMENTER",
      null,
    ]);
  });
});
