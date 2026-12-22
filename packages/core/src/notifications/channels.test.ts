import { describe, expect, it } from "vitest";

import {
  NOTIFICATION_EVENT_GROUPS,
  STUDENT_EVENT_GROUPS,
  deliveryChannels,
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

  it("vai trò khác hoặc sinh viên có vai trò phạm vi (BTC CLB, Giám khảo, Cố vấn) thấy đủ nhóm", () => {
    expect(visibleEventGroups("STAFF")).toEqual(NOTIFICATION_EVENT_GROUPS);
    expect(visibleEventGroups("ADMIN")).toEqual(NOTIFICATION_EVENT_GROUPS);
    expect(visibleEventGroups("STUDENT", true)).toEqual(NOTIFICATION_EVENT_GROUPS);
  });
});

describe("deliveryChannels", () => {
  it.each(STUDENT_EVENT_GROUPS)("sinh viên nhận %s theo tùy chọn đã lưu", (group) => {
    expect(deliveryChannels("STUDENT", group, [])).toEqual(["IN_APP", "EMAIL"]);
    expect(deliveryChannels("STUDENT", group, [{ channel: "EMAIL", enabled: false }])).toEqual([
      "IN_APP",
    ]);
  });

  it("sinh viên chỉ nhận ROLE_EVENTS trong ứng dụng, kể cả khi có dòng lưu bật email", () => {
    const saved = [{ channel: "EMAIL", enabled: true }];
    expect(deliveryChannels("STUDENT", "ROLE_EVENTS", saved)).toEqual(["IN_APP"]);
  });

  it("vai trò khác hoặc sinh viên có vai trò phạm vi nhận ROLE_EVENTS qua email theo mặc định", () => {
    expect(deliveryChannels("STAFF", "ROLE_EVENTS", [])).toEqual(["IN_APP", "EMAIL"]);
    expect(deliveryChannels("STUDENT", "ROLE_EVENTS", [], true)).toEqual(["IN_APP", "EMAIL"]);
    expect(
      deliveryChannels("STUDENT", "ROLE_EVENTS", [{ channel: "EMAIL", enabled: false }], true),
    ).toEqual(["IN_APP"]);
  });

  it("bỏ kênh Worker chưa gửi được", () => {
    const saved = [{ channel: "ZALO", enabled: true }];
    expect(deliveryChannels("STAFF", "DEADLINE", saved)).toEqual(["IN_APP", "EMAIL"]);
  });

  it("sinh viên nhận Web Push cho 4 nhóm trọng yếu khi đã bật, không nhận cho ROLE_EVENTS (N12)", () => {
    const saved = [{ channel: "WEB_PUSH", enabled: true }];
    for (const group of STUDENT_EVENT_GROUPS) {
      expect(deliveryChannels("STUDENT", group, saved)).toEqual(["IN_APP", "EMAIL", "WEB_PUSH"]);
    }
    expect(deliveryChannels("STUDENT", "ROLE_EVENTS", saved)).toEqual(["IN_APP"]);
  });
});
