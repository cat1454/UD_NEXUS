import { describe, expect, it } from "vitest";

import {
  NOTIFICATION_EVENT_GROUPS,
  STUDENT_EVENT_GROUPS,
  resolveEnabledChannels,
  visibleEventGroups,
} from "./channels";

describe("resolveEnabledChannels", () => {
  it("dùng mặc định IN_APP và EMAIL khi chưa lưu lựa chọn", () => {
    expect(resolveEnabledChannels([])).toEqual(["IN_APP", "EMAIL"]);
  });

  it("chỉ còn IN_APP khi người dùng tắt EMAIL", () => {
    expect(resolveEnabledChannels([{ channel: "EMAIL", enabled: false }])).toEqual(["IN_APP"]);
  });

  it("giữ IN_APP dù dòng lưu ghi tắt", () => {
    const saved = [
      { channel: "IN_APP", enabled: false },
      { channel: "EMAIL", enabled: false },
    ];
    expect(resolveEnabledChannels(saved)).toEqual(["IN_APP"]);
  });

  it("bật Web Push và Zalo chỉ khi người dùng chọn", () => {
    const saved = [
      { channel: "WEB_PUSH", enabled: true },
      { channel: "ZALO", enabled: true },
    ];
    expect(resolveEnabledChannels(saved)).toEqual(["IN_APP", "EMAIL", "WEB_PUSH", "ZALO"]);
  });

  it("bỏ qua kênh không có trong danh mục", () => {
    expect(resolveEnabledChannels([{ channel: "SMS", enabled: true }])).toEqual([
      "IN_APP",
      "EMAIL",
    ]);
  });
});

describe("visibleEventGroups", () => {
  it("sinh viên chỉ có 4 nhóm trọng yếu", () => {
    expect(visibleEventGroups("STUDENT")).toEqual(STUDENT_EVENT_GROUPS);
    expect(visibleEventGroups("STUDENT")).toHaveLength(4);
    expect(visibleEventGroups("STUDENT")).not.toContain("ROLE_EVENTS");
  });

  it("vai trò khác thấy đủ nhóm", () => {
    expect(visibleEventGroups("STAFF")).toEqual(NOTIFICATION_EVENT_GROUPS);
    expect(visibleEventGroups("ADMIN")).toEqual(NOTIFICATION_EVENT_GROUPS);
  });
});
