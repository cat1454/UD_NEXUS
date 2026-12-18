import { describe, expect, it } from "vitest";

import {
  editorBridgeMessage,
  editorLockHeartbeatSchema,
  parseEditorBridgeMessage,
} from "./editor-events";

const SUBMISSION_ID = "0192f3a0-7b1c-7d2e-8f3a-4b5c6d7e8f90";

describe("editor-events (T-056)", () => {
  it("bản tin cầu Web → Realtime đi và về nguyên vẹn", () => {
    const message = {
      type: "field_lock_changed",
      submissionId: SUBMISSION_ID,
      fieldKey: "summary",
      lockedBy: null,
      lockedByUserId: null,
      expiresAt: null,
    } as const;

    expect(parseEditorBridgeMessage(editorBridgeMessage(message))).toEqual(message);
  });

  it("từ chối JSON hỏng, loại lạ và fieldKey có ký tự ngoài mẫu", () => {
    expect(parseEditorBridgeMessage("{không phải json")).toBeNull();
    expect(parseEditorBridgeMessage('{"type":"khac"}')).toBeNull();
    expect(
      parseEditorBridgeMessage(
        JSON.stringify({
          type: "draft_updated",
          submissionId: SUBMISSION_ID,
          fieldKeys: ["a b\n"],
          version: 1,
          updatedBy: "A",
        }),
      ),
    ).toBeNull();
  });

  it("heartbeat chuẩn hóa submissionId về chữ thường và kiểm fieldKey", () => {
    const ok = editorLockHeartbeatSchema.safeParse({
      submissionId: SUBMISSION_ID.toUpperCase(),
      fieldKey: "summary",
    });
    expect(ok.success && ok.data.submissionId).toBe(SUBMISSION_ID);
    expect(
      editorLockHeartbeatSchema.safeParse({ submissionId: SUBMISSION_ID, fieldKey: "" }).success,
    ).toBe(false);
  });
});
