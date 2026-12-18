import { EDITOR_BRIDGE_CHANNEL, parseEditorBridgeMessage } from "@ud-nexus/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const publish = vi.fn<(channel: string, message: string) => Promise<number>>();

vi.mock("@/lib/redis", () => ({ getRedis: () => ({ publish }) }));
vi.mock("@/lib/db", () => ({ getPrisma: vi.fn() }));

const { defaultSubmissionDeps } = await import("./deps");

const SUBMISSION_ID = "0192f3a0-7b1c-7d2e-8f3a-4b5c6d7e8f90";

describe("defaultSubmissionDeps: cầu Web → Realtime (T-056)", () => {
  beforeEach(() => {
    publish.mockReset();
    publish.mockResolvedValue(1);
  });

  it("phát field_lock_changed (WS-20) lên kênh editor", async () => {
    await defaultSubmissionDeps.onFieldLockChanged?.({
      submissionId: SUBMISSION_ID,
      fieldKey: "summary",
      lockedBy: "Trưởng nhóm",
      lockedByUserId: "u-1",
      expiresAt: "2027-01-10T10:01:00.000Z",
    });

    const [channel, raw] = publish.mock.calls[0] ?? [];
    expect(channel).toBe(EDITOR_BRIDGE_CHANNEL);
    expect(parseEditorBridgeMessage(raw ?? "")).toMatchObject({
      type: "field_lock_changed",
      fieldKey: "summary",
      lockedBy: "Trưởng nhóm",
    });
  });

  it("phát draft_updated (WS-21) kèm các trường đã đổi và tên người sửa", async () => {
    await defaultSubmissionDeps.onDraftUpdated?.({
      submissionId: SUBMISSION_ID,
      version: 4,
      modifiedFieldKeys: ["summary", "problem"],
      updatedByUserId: "u-1",
      updatedBy: "Trưởng nhóm",
    });

    expect(parseEditorBridgeMessage(publish.mock.calls[0]?.[1] ?? "")).toMatchObject({
      type: "draft_updated",
      fieldKeys: ["summary", "problem"],
      version: 4,
      updatedBy: "Trưởng nhóm",
    });
  });

  it("Redis lỗi thì ném ra để handler ghi log, không nuốt lỗi", async () => {
    publish.mockRejectedValue(new Error("Redis down"));

    await expect(
      defaultSubmissionDeps.onDraftUpdated?.({
        submissionId: SUBMISSION_ID,
        version: 1,
        modifiedFieldKeys: ["a"],
        updatedByUserId: "u-1",
        updatedBy: "A",
      }),
    ).rejects.toThrow("Redis down");
  });
});
