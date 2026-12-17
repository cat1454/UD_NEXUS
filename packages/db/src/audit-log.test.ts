import { describe, expect, it } from "vitest";
import { canonicalAuditJson, hashAuditRow, toAuditCorrelationId } from "./audit-log";

describe("toAuditCorrelationId", () => {
  it("keeps UUID correlation ids and drops other safe tokens for the UUID column", () => {
    expect(toAuditCorrelationId("0193B000-0000-7000-8000-000000000001")).toBe(
      "0193B000-0000-7000-8000-000000000001",
    );
    expect(toAuditCorrelationId("req-12345678")).toBeNull();
    expect(toAuditCorrelationId("")).toBeNull();
    expect(toAuditCorrelationId(null)).toBeNull();
    expect(toAuditCorrelationId(undefined)).toBeNull();
  });
});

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
