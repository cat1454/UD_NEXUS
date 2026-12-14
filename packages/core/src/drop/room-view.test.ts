import { describe, expect, it } from "vitest";

import {
  buildDropRoomDetail,
  buildDropRoomState,
  dropRoomDetailSchema,
  dropRoomStateSchema,
  type DropMessageRow,
  type DropRoomMember,
  type DropRoomSnapshot,
  type DropRoomViewer,
} from "./room-view";

const NOW = new Date("2026-12-15T13:04:00.000Z");
const id = (n: number) => `0193a000-0000-7000-8000-${String(n).padStart(12, "0")}`;
/** Giá trị định danh không được xuất hiện ở bất kỳ đâu trong payload (QT5). */
const SECRETS = ["user-secret", "Nguyễn Văn A", "a@sv.udn.vn", "registration-secret"];

const member = (n: number, overrides: Partial<DropRoomMember> = {}): DropRoomMember => ({
  id: id(n),
  alias: `Bí danh ${n}`,
  side: "SOLO",
  isDecider: true,
  statement: `Nhận định ${n}`,
  filterReasons: [],
  ...overrides,
});

/** Thêm trường thừa giả lập bản ghi CSDL đầy đủ, để chắc hàm dựng không chép nguyên bản ghi. */
const withIdentity = <T extends object>(row: T): T => ({
  ...row,
  userId: "user-secret",
  fullName: "Nguyễn Văn A",
  email: "a@sv.udn.vn",
  registrationId: "registration-secret",
});

const snapshot = (
  members: DropRoomMember[],
  overrides: Partial<DropRoomSnapshot> = {},
): DropRoomSnapshot =>
  withIdentity({
    id: id(100),
    kind: "ONE_ON_ONE",
    status: "DISCUSSING",
    discussionEndsAt: new Date("2026-12-15T13:10:00.000Z"),
    choiceEndsAt: new Date("2026-12-15T13:11:30.000Z"),
    closedAt: null,
    members: members.map(withIdentity),
    pinnedMessageIds: [id(200)],
    ...overrides,
  });

const messages: DropMessageRow[] = [
  withIdentity({ id: id(200), kind: "USER", body: "chào", createdAt: NOW, alias: "Bí danh 2" }),
  { id: id(201), kind: "SYSTEM_PROMPT", body: "Câu gợi mở", createdAt: NOW, alias: null },
];

const viewer = (
  room: DropRoomSnapshot,
  viewerId: string,
  online: string[] = [],
): DropRoomViewer => ({
  snapshot: room,
  viewerId,
  onlineIds: new Set(online),
  now: NOW,
});

const expectNoIdentity = (payload: unknown) => {
  const text = JSON.stringify(payload);
  for (const secret of SECRETS) expect(text).not.toContain(secret);
  expect(text).not.toMatch(/userId|fullName|email|university|registrationId|studentCode/i);
};

describe("phòng 1-1: dữ liệu trả cho người trong phòng (API-50)", () => {
  const room = snapshot([member(2), member(1)]);

  it("có giờ máy chủ, bí danh của mình, trạng thái trực tuyến và nhận định của người kia", () => {
    const detail = buildDropRoomDetail(viewer(room, id(1), [id(1)]), messages);

    expect(dropRoomDetailSchema.strict().safeParse(detail).success).toBe(true);
    expect(detail).toMatchObject({
      status: "DISCUSSING",
      serverTime: NOW.toISOString(),
      phaseEndsAt: "2026-12-15T13:10:00.000Z",
      me: { alias: "Bí danh 1", side: "SOLO", isDecider: true },
      participants: [
        { alias: "Bí danh 1", side: "SOLO", online: true },
        { alias: "Bí danh 2", side: "SOLO", online: false },
      ],
      teamIntro: null,
      candidateStatement: "Nhận định 2",
      pinnedMessageIds: [id(200)],
    });
    expect(detail.messages.map((message) => message.alias)).toEqual(["Bí danh 2", "Hệ thống"]);
    expectNoIdentity(detail);
  });

  it("từ chối dựng dữ liệu cho người không thuộc phòng", () => {
    expect(() => buildDropRoomDetail(viewer(room, id(9)), [])).toThrow();
  });
});

describe("phòng Đội–ứng viên: mỗi bên thấy giới thiệu của bên kia (N03, SC-14)", () => {
  const room = snapshot(
    [
      member(1, { side: "TEAM", statement: "Đội cần người làm dữ liệu" }),
      member(2, { side: "TEAM", isDecider: false, statement: null }),
      member(3, { side: "CANDIDATE", statement: "Mình làm dữ liệu" }),
    ],
    { kind: "TEAM_CANDIDATE" },
  );

  it("ứng viên nhận giới thiệu đội", () => {
    expect(buildDropRoomDetail(viewer(room, id(3)), [])).toMatchObject({
      teamIntro: "Đội cần người làm dữ liệu",
      candidateStatement: null,
    });
  });

  it.each([id(1), id(2)])("thành viên đội %s nhận nhận định của ứng viên", (viewerId) => {
    expect(buildDropRoomDetail(viewer(room, viewerId), [])).toMatchObject({
      teamIntro: null,
      candidateStatement: "Mình làm dữ liệu",
    });
  });
});

describe("room_state (WS-02)", () => {
  const room = snapshot([
    member(1, { filterReasons: ["TOO_SHORT", "KHONG_CO_THAT"] }),
    member(2, { filterReasons: ["PERSONAL_INFO"] }),
  ]);

  it("filterReasons chỉ của chính người nhận, không nằm trong participants", () => {
    const state = buildDropRoomState(viewer(room, id(1)));

    expect(dropRoomStateSchema.strict().safeParse(state).success).toBe(true);
    expect(state.filterReasons).toEqual(["TOO_SHORT"]);
    expect(JSON.stringify(state.participants)).not.toContain("filterReasons");
    expect(state).not.toHaveProperty("messages");
    expectNoIdentity(state);
  });
});
