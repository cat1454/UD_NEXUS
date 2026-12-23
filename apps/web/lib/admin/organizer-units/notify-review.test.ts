import { existsSync } from "node:fs";
import path from "node:path";

import type { Prisma } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

const enqueueEvent = vi.hoisted(() => vi.fn());
vi.mock("@ud-nexus/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  enqueueEvent,
}));

import { notifyOrganizerUnitReview } from "./deps";

const ID = "018f0000-0000-7000-8000-000000000001";

describe("thông báo thẩm định đơn vị", () => {
  it.each([
    ["APPROVE", "đã được duyệt"],
    ["REJECT", "đã bị từ chối"],
    ["NEEDS_INFO", "cần bổ sung thông tin"],
  ] as const)("%s dùng câu tiếng Việt và mở trang có thật", async (decision, text) => {
    enqueueEvent.mockClear();
    await notifyOrganizerUnitReview({} as Prisma.TransactionClient, {
      unitId: ID,
      auditId: 1n,
      decision,
      recipientIds: [ID],
      correlationId: ID,
    });

    const [, event] = enqueueEvent.mock.calls[0] as [
      unknown,
      { payload: { body: string; linkPath: string } },
    ];
    expect(event.payload.body).toContain(text);
    expect(event.payload.body).not.toMatch(/APPROVED|REJECTED|NEEDS_INFO/);
    const page = path.join(
      import.meta.dirname,
      "../../../app/(portal)",
      event.payload.linkPath,
      "page.tsx",
    );
    expect(existsSync(page)).toBe(true);
  });
});
