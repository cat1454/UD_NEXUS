import { describe, expect, it } from "vitest";

import {
  CONSENT_POLICY_VERSION,
  activeChatHistoryConsentFilter,
  activeConsentFilter,
  isConsentRequired,
  planConsentGrants,
} from "./consent";

const WITHDRAWN_AT = new Date("2026-12-01T00:00:00Z");

describe("activeConsentFilter (QT12)", () => {
  it("chỉ lấy bản đúng phiên bản điều khoản hiện hành và chưa rút", () => {
    expect(activeConsentFilter("CHAT_HISTORY")).toEqual({
      purpose: "CHAT_HISTORY",
      policyVersion: CONSENT_POLICY_VERSION,
      withdrawnAt: null,
    });
  });

  it("CHAT_HISTORY dùng chung cho Web, Realtime và Worker lọc đúng mục đích đó", () => {
    expect(activeChatHistoryConsentFilter()).toEqual(activeConsentFilter("CHAT_HISTORY"));
  });
});

describe("isConsentRequired (QT12)", () => {
  it("cần chấp thuận khi chưa có bản ghi nào", () => {
    expect(isConsentRequired([])).toBe(true);
  });

  it("không cần khi đã đồng ý CORE_PROCESSING đúng phiên bản điều khoản hiện hành", () => {
    expect(
      isConsentRequired([
        { purpose: "CORE_PROCESSING", policyVersion: CONSENT_POLICY_VERSION, withdrawnAt: null },
      ]),
    ).toBe(false);
  });

  it("cần lại khi chỉ đồng ý phiên bản cũ, đã rút lại, hoặc chỉ đồng ý mục đích khác", () => {
    expect(
      isConsentRequired([{ purpose: "CORE_PROCESSING", policyVersion: "old", withdrawnAt: null }]),
    ).toBe(true);
    expect(
      isConsentRequired([
        {
          purpose: "CORE_PROCESSING",
          policyVersion: CONSENT_POLICY_VERSION,
          withdrawnAt: WITHDRAWN_AT,
        },
      ]),
    ).toBe(true);
    expect(
      isConsentRequired([
        { purpose: "STUDENT_CODE", policyVersion: CONSENT_POLICY_VERSION, withdrawnAt: null },
      ]),
    ).toBe(true);
  });
});

describe("planConsentGrants", () => {
  it("tạo mới mục đích chưa có, cấp lại mục đích đã rút, bỏ qua mục đích đang hiệu lực", () => {
    const plan = planConsentGrants(
      [
        { id: "a", purpose: "CORE_PROCESSING", withdrawnAt: null },
        { id: "b", purpose: "CHAT_HISTORY", withdrawnAt: WITHDRAWN_AT },
      ],
      ["CORE_PROCESSING", "STUDENT_CODE", "CHAT_HISTORY"],
    );

    expect(plan).toEqual({ create: ["STUDENT_CODE"], regrantIds: ["b"] });
  });

  it("gộp mục đích gửi trùng", () => {
    expect(planConsentGrants([], ["STUDENT_CODE", "STUDENT_CODE"])).toEqual({
      create: ["STUDENT_CODE"],
      regrantIds: [],
    });
  });
});
