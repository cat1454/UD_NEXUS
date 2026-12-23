import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { expect, it } from "vitest";

import { consentStatuses, type MyConsent } from "./privacy-model";

const record = (change: Partial<MyConsent>): MyConsent => ({
  purpose: "CHAT_HISTORY",
  termsVersion: CONSENT_POLICY_VERSION,
  grantedAt: "2026-12-20T03:00:00.000Z",
  withdrawnAt: null,
  ...change,
});

it("phân biệt đang đồng ý, đã thu hồi và chưa đồng ý theo điều khoản hiện hành", () => {
  const statuses = consentStatuses([
    record({ purpose: "CORE_PROCESSING" }),
    record({ withdrawnAt: "2026-12-21T03:00:00.000Z" }),
    record({ purpose: "STUDENT_CODE", termsVersion: "2025.01" }),
  ]);
  expect(statuses).toEqual({
    CORE_PROCESSING: { kind: "ACTIVE", at: "2026-12-20T03:00:00.000Z" },
    CHAT_HISTORY: { kind: "WITHDRAWN", at: "2026-12-21T03:00:00.000Z" },
    STUDENT_CODE: { kind: "NONE" },
  });
});
