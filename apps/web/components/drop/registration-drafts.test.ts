import { describe, expect, it } from "vitest";

import { withDraft, type RegistrationDraft } from "./registration-drafts";

const draft = (statement: string): RegistrationDraft => ({
  team: "",
  axis: "TECH_DATA",
  second: "",
  statement,
});

describe("withDraft", () => {
  it("giữ nhận định của phiên A khi viết ở phiên B", () => {
    const afterA = withDraft({}, "a", draft("Nhận định A"));
    const afterB = withDraft(afterA, "b", draft("Nhận định B"));
    expect(afterB.a?.statement).toBe("Nhận định A");
    expect(afterB.b?.statement).toBe("Nhận định B");
  });

  it("lưu xong thì chỉ xóa bản của phiên đó", () => {
    const drafts = { a: draft("A"), b: draft("B") };
    expect(withDraft(drafts, "a", null)).toEqual({ b: draft("B") });
    expect(withDraft(drafts, "c", null)).toBe(drafts);
  });
});
