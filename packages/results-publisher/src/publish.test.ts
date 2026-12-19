import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it } from "vitest";

import { publishDueRound, requestResultsPublish } from "./publish";

const ROUND = "01940000-0000-7000-8000-000000000001";
const NOW = new Date("2027-01-10T10:00:00.000Z");

/** Giao dịch giả: vòng không tồn tại (SELECT ... FOR UPDATE không trả dòng). */
const missingRoundDb = {
  $transaction: (run: (tx: unknown) => Promise<unknown>) => run({ $queryRaw: () => [] }),
} as unknown as PrismaClient;

describe("vòng không tồn tại", () => {
  it("API-104 trả NOT_FOUND", async () => {
    await expect(
      requestResultsPublish(missingRoundDb, {
        roundId: ROUND,
        actorId: ROUND,
        actorRole: "LEAD",
        publishAt: null,
        now: NOW,
      }),
    ).rejects.toMatchObject({ errorCode: "NOT_FOUND" });
  });

  it("job hẹn giờ bỏ qua thay vì lỗi để BullMQ không thử lại vô ích", async () => {
    await expect(publishDueRound(missingRoundDb, { roundId: ROUND, now: NOW })).resolves.toEqual({
      status: "NOT_SCHEDULED",
    });
  });
});
