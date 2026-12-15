// Cờ trực tuyến khi một tab vào phòng đúng lúc tab cũ đang được dọn: cần ép đúng thứ tự xen kẽ nên
// dùng namespace và presence giả.
import { randomUUID } from "node:crypto";

import { DROP_EVENTS } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

import { createDropHandlers, type DropNamespace, type DropNamespaceDeps } from "./namespace";

function createFakes() {
  const userId = randomUUID();
  const participantId = randomUUID();
  const room = { roomId: randomUUID(), participantId };
  const channel: { data: { userId: string } }[] = [];
  const online = new Set<string>([participantId]);
  const hooks = {
    beforeRemove: () => undefined as void,
    beforeMarkDisconnected: () => undefined as void,
  };
  const emitted: string[] = [];
  const marks = { isDisconnected: false };

  const nsp = {
    in: () => ({ fetchSockets: () => Promise.resolve([...channel]) }),
    to: () => ({ emit: (event: string) => emitted.push(event) }),
  } as unknown as DropNamespace;
  const deps = {
    presence: {
      touch: (ids: readonly string[]) => {
        ids.forEach((id) => online.add(id));
        return Promise.resolve();
      },
      remove: (id: string) => {
        hooks.beforeRemove();
        online.delete(id);
        return Promise.resolve();
      },
      online: () => Promise.resolve(new Set(online)),
    },
    store: {
      findSnapshot: () => Promise.resolve(null),
      markDisconnected: () => {
        hooks.beforeMarkDisconnected();
        marks.isDisconnected = true;
        return Promise.resolve("Cú Công nghệ");
      },
      markReconnected: () => {
        marks.isDisconnected = false;
        return Promise.resolve("Cú Công nghệ");
      },
    },
    now: () => new Date(),
    logger: { error: () => undefined },
  } as unknown as DropNamespaceDeps;

  let disconnect = (): void => undefined;
  const socket = {
    data: { userId, dropRoom: room },
    on: (event: string, listener: () => void) => {
      if (event === "disconnect") disconnect = listener;
    },
  };
  const handlers = createDropHandlers(nsp, deps);
  handlers.onConnection(socket as unknown as Parameters<typeof handlers.onConnection>[0]);
  return {
    userId,
    participantId,
    channel,
    online,
    hooks,
    emitted,
    marks,
    disconnect: () => disconnect(),
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("cờ trực tuyến khi ngắt kết nối", () => {
  it("gỡ cờ khi người đó không còn socket nào trong phòng", async () => {
    const { participantId, online, emitted, marks, disconnect } = createFakes();

    disconnect();
    await settle();

    expect(online.has(participantId)).toBe(false);
    expect(marks.isDisconnected).toBe(true);
    expect(emitted).toEqual([DROP_EVENTS.participantLeft]);
  });

  it("giữ cờ khi tab khác vào phòng ngay giữa lúc đang dọn", async () => {
    const { userId, participantId, channel, online, hooks, disconnect } = createFakes();
    // Tab mới vào kênh và đánh dấu trực tuyến sau lần kiểm socket, trước lệnh xóa cờ.
    hooks.beforeRemove = () => {
      channel.push({ data: { userId } });
      online.add(participantId);
    };

    disconnect();
    await settle();

    expect(online.has(participantId)).toBe(true);
  });

  it("tab khác vào phòng ngay trước lúc ghi mốc giữ chỗ thì gỡ mốc, không báo rời phòng (N03)", async () => {
    const { userId, channel, hooks, emitted, marks, disconnect } = createFakes();
    hooks.beforeMarkDisconnected = () => channel.push({ data: { userId } });

    disconnect();
    await settle();

    expect(marks.isDisconnected).toBe(false);
    expect(emitted).toEqual([]);
  });
});
