import { existsSync } from "node:fs";
import path from "node:path";

import {
  buildUnitAutoApprovedEvent,
  buildUnitReviewReminderEvent,
  buildUnitReviewedEvent,
} from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

const ID = "018f0000-0000-7000-8000-000000000001";
const PORTAL = path.join(import.meta.dirname, "../../../app/(portal)");

interface NoticePayload {
  readonly body: string;
  readonly linkPath: string;
}
const payloadOf = (event: { payload: unknown }) => event.payload as NoticePayload;
const pageExists = ({ linkPath }: NoticePayload) =>
  existsSync(path.join(PORTAL, linkPath.replace(ID, "[unitId]"), "page.tsx"));

describe("thông báo của luồng duyệt đơn vị", () => {
  it.each([
    ["APPROVE", "đã được duyệt"],
    ["REJECT", "đã bị từ chối"],
    ["NEEDS_INFO", "cần bổ sung thông tin"],
  ] as const)("%s dùng câu tiếng Việt và mở trang có thật", (decision, text) => {
    const payload = payloadOf(
      buildUnitReviewedEvent({ unitId: ID, auditId: 1n, decision, recipientIds: [ID] }),
    );
    expect(payload.body).toContain(text);
    expect(payload.body).not.toMatch(/APPROVE|REJECT|NEEDS_INFO/);
    expect(pageExists(payload)).toBe(true);
  });

  it("nhắc hạn ghi rõ giờ hết hạn, tự duyệt ghi rõ lý do, cả hai mở hàng chờ duyệt", () => {
    const notice = { unitId: ID, unitName: "CLB A", parentUnitId: ID, recipientIds: [ID] };
    const submittedAt = new Date("2026-12-01T03:00:00.000Z");
    const reminder = payloadOf(buildUnitReviewReminderEvent({ ...notice, submittedAt }));
    const approved = payloadOf(buildUnitAutoApprovedEvent({ ...notice, auditId: 1n }));
    expect(reminder.body).toContain("Sau 10:00 ngày 16/12/2026 (GMT+7)");
    expect(approved.body).toContain("CLB A được tự duyệt vì hồ sơ chờ quá 15 ngày");
    expect([reminder, approved].map(pageExists)).toEqual([true, true]);
  });
});
