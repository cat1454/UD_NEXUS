import { CONSENT_POLICY_VERSION, REQUIRED_CONSENT_PURPOSE } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

import { requireConsent } from "./consents";

const USER_ID = "01900000-0000-7000-8000-000000000001";

function setup(withdrawnAt: Date | null, hasRecords = true) {
  const records = [
    { purpose: REQUIRED_CONSENT_PURPOSE, policyVersion: CONSENT_POLICY_VERSION, withdrawnAt },
  ];
  const findMany = vi.fn().mockResolvedValue(hasRecords ? records : []);
  return { findMany, prisma: { consentRecord: { findMany } } as unknown as PrismaClient };
}

describe("requireConsent", () => {
  it("cho qua khi chấp thuận bắt buộc còn hiệu lực và chỉ đọc của đúng người dùng", async () => {
    const { prisma, findMany } = setup(null);
    await expect(requireConsent(prisma, USER_ID)).resolves.toBeUndefined();
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: USER_ID } }));
  });

  it("chặn khi chưa chấp thuận", async () => {
    await expect(requireConsent(setup(null, false).prisma, USER_ID)).rejects.toMatchObject({
      errorCode: "CONSENT_REQUIRED",
    });
  });

  it("chặn khi chấp thuận đã rút", async () => {
    const { prisma } = setup(new Date("2026-12-01T00:00:00Z"));
    await expect(requireConsent(prisma, USER_ID)).rejects.toMatchObject({
      errorCode: "CONSENT_REQUIRED",
    });
  });
});
