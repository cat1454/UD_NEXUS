import { createTestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { it, expect, vi } from "vitest";

import { createSavedExpiryJobs } from "./saved-expiry";

it("chỉ phát một WS-16 cho kênh vừa đủ 7 ngày, không đổi kênh đã đóng", async () => {
  const db = await createTestDatabase("it_t100_worker");
  try {
    const f = createTestFactories(db.prisma);
    const start = new Date("2026-12-20T00:00:00Z");
    const expiresAt = new Date(start.getTime() + 7 * 86400000);
    async function channel(status: string) {
      const session = await f.dropSession();
      const room = await db.prisma.dropRoom.create({
        data: {
          sessionId: session.id,
          kind: "ONE_ON_ONE",
          discussionEndsAt: new Date(start.getTime() - 90000),
          choiceEndsAt: start,
        },
      });
      return db.prisma.savedConnection.create({
        data: { roomId: room.id, status, expiresAt, createdAt: start },
      });
    }
    const open = await channel("OPEN");
    const closed = await channel("CLOSED");
    let now = new Date(expiresAt.getTime() - 1);
    const events: string[] = [];
    const jobs = createSavedExpiryJobs({
      prisma: () => db.prisma,
      now: () => now,
      logger: { info: vi.fn(), error: vi.fn() },
      publish: (message) => {
        events.push(message);
        return Promise.resolve();
      },
    });
    expect(await jobs.sweep()).toBe(0);
    now = expiresAt;
    expect(await jobs.sweep()).toBe(1);
    expect(await jobs.sweep()).toBe(0);
    expect(events.map((s) => JSON.parse(s) as unknown)).toEqual([
      {
        type: "channel_status_changed",
        payload: {
          channelId: open.id,
          channelType: "SAVED",
          status: "EXPIRED",
          expiresAt: expiresAt.toISOString(),
          choiceDeadlineAt: null,
          revealed: false,
        },
      },
    ]);
    expect(await db.prisma.savedConnection.findUnique({ where: { id: closed.id } })).toMatchObject({
      status: "CLOSED",
    });
  } finally {
    await db.drop();
  }
}, 120000);
