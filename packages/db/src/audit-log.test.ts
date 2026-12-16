import { describe, expect, it } from "vitest";
import { canonicalAuditJson, hashAuditRow } from "./audit-log";

describe("hashAuditRow", () => {
  it("hashes previous hash and canonical content deterministically", () => {
    const contentA = canonicalAuditJson({ action: "A", target: { id: "1", type: "X" } });
    const contentB = canonicalAuditJson({ target: { type: "X", id: "1" }, action: "A" });
    expect(contentA).toBe(contentB);
    expect(hashAuditRow("0".repeat(64), contentA)).toBe(hashAuditRow("0".repeat(64), contentB));
    expect(canonicalAuditJson({ id: 10n })).toBe('{"id":"10"}');
    expect(hashAuditRow("1".repeat(64), contentA)).not.toBe(hashAuditRow("0".repeat(64), contentA));
  });
});
