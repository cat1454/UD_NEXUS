// Kiểm thử hồi quy (regression) cho vòng đời lưu tạm đường dẫn mời một lần:
// reload cùng tab, đổi tài khoản, đăng xuất/401, chuyển đội, tạo lại mã ở tab khác, hết hạn và dữ liệu lỗi.
import { describe, expect, it } from "vitest";

import {
  clearAllOneTimeInviteLinks,
  clearOneTimeInviteLink,
  purgeForeignInviteLinks,
  readOneTimeInviteLink,
  rememberOneTimeInviteLink,
} from "./invite-link-storage";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

const LEADER_A = "0194b4d2-8a4f-7b20-9a10-000000000101";
const USER_B = "0194b4d2-8a4f-7b20-9a10-000000000102";
const TEAM_1 = "0194b4d2-8a4f-7b20-9a10-000000000301";
const TEAM_2 = "0194b4d2-8a4f-7b20-9a10-000000000302";
const FUTURE_EXPIRY = "2027-01-20T00:00:00.000Z";
const NOW_BEFORE = Date.parse("2027-01-15T00:00:00.000Z");
const NOW_AFTER = Date.parse("2027-01-21T00:00:00.000Z");

describe("invite-link-storage lifecycle regression tests", () => {
  it("reload cùng tab với đúng tài khoản, mã mời và hạn dùng: đọc lại được đường dẫn", () => {
    const storage = createMemoryStorage();
    rememberOneTimeInviteLink(
      {
        teamId: TEAM_1,
        userId: LEADER_A,
        inviteCode: "K7X-P3M",
        inviteLink: "http://localhost:3000/teams/join?token=raw-1",
        expiresAt: FUTURE_EXPIRY,
      },
      storage,
    );

    const link = readOneTimeInviteLink(
      {
        teamId: TEAM_1,
        userId: LEADER_A,
        expectedInviteCode: "K7X-P3M",
        expectedExpiresAt: FUTURE_EXPIRY,
        nowMs: NOW_BEFORE,
      },
      storage,
    );
    expect(link).toBe("http://localhost:3000/teams/join?token=raw-1");
  });

  it("mở tab mới (sessionStorage rỗng): trả null, không lộ hoặc tự dựng đường dẫn", () => {
    const freshTabStorage = createMemoryStorage();
    expect(
      readOneTimeInviteLink(
        {
          teamId: TEAM_1,
          userId: LEADER_A,
          expectedInviteCode: "K7X-P3M",
          nowMs: NOW_BEFORE,
        },
        freshTabStorage,
      ),
    ).toBeNull();
  });

  it("đổi tài khoản trên cùng tab: từ chối đọc và tự xóa đường dẫn thuộc tài khoản cũ", () => {
    const storage = createMemoryStorage();
    rememberOneTimeInviteLink(
      {
        teamId: TEAM_1,
        userId: LEADER_A,
        inviteCode: "K7X-P3M",
        inviteLink: "http://localhost:3000/teams/join?token=leader-a-secret",
        expiresAt: FUTURE_EXPIRY,
      },
      storage,
    );

    // Tài khoản B đọc cùng teamId -> bị chặn và xóa khỏi storage
    const leaked = readOneTimeInviteLink(
      {
        teamId: TEAM_1,
        userId: USER_B,
        expectedInviteCode: "K7X-P3M",
        nowMs: NOW_BEFORE,
      },
      storage,
    );
    expect(leaked).toBeNull();
    expect(storage.length).toBe(0);
  });

  it("purgeForeignInviteLinks xóa toàn bộ đường dẫn của tài khoản cũ nhưng giữ khóa unrelated", () => {
    const storage = createMemoryStorage();
    storage.setItem("other_app_key", "keep");
    rememberOneTimeInviteLink(
      {
        teamId: TEAM_1,
        userId: LEADER_A,
        inviteCode: "K7X-P3M",
        inviteLink: "http://localhost:3000/teams/join?token=a1",
        expiresAt: FUTURE_EXPIRY,
      },
      storage,
    );
    rememberOneTimeInviteLink(
      {
        teamId: TEAM_2,
        userId: LEADER_A,
        inviteCode: "9BQ-5QA",
        inviteLink: "http://localhost:3000/teams/join?token=a2",
        expiresAt: FUTURE_EXPIRY,
      },
      storage,
    );

    purgeForeignInviteLinks(USER_B, storage);
    expect(storage.getItem("other_app_key")).toBe("keep");
    expect(storage.length).toBe(1);
  });

  it("đăng xuất / phiên hết hạn (clearAllOneTimeInviteLinks): xóa sạch mọi đường dẫn mời", () => {
    const storage = createMemoryStorage();
    storage.setItem("other_key", "stay");
    rememberOneTimeInviteLink(
      {
        teamId: TEAM_1,
        userId: LEADER_A,
        inviteCode: "K7X-P3M",
        inviteLink: "http://localhost:3000/teams/join?token=a1",
        expiresAt: FUTURE_EXPIRY,
      },
      storage,
    );
    rememberOneTimeInviteLink(
      {
        teamId: TEAM_2,
        userId: LEADER_A,
        inviteCode: "9BQ-5QA",
        inviteLink: "http://localhost:3000/teams/join?token=a2",
        expiresAt: FUTURE_EXPIRY,
      },
      storage,
    );

    clearAllOneTimeInviteLinks(storage);
    expect(storage.getItem("other_key")).toBe("stay");
    expect(storage.length).toBe(1);
  });

  it("tạo lại mã mời ở tab/thiết bị khác (API-22 trả mã mới): loại bỏ ngay đường dẫn cũ", () => {
    const storage = createMemoryStorage();
    rememberOneTimeInviteLink(
      {
        teamId: TEAM_1,
        userId: LEADER_A,
        inviteCode: "OLD-111",
        inviteLink: "http://localhost:3000/teams/join?token=dead-token",
        expiresAt: FUTURE_EXPIRY,
      },
      storage,
    );

    const result = readOneTimeInviteLink(
      {
        teamId: TEAM_1,
        userId: LEADER_A,
        expectedInviteCode: "NEW-222",
        expectedExpiresAt: FUTURE_EXPIRY,
        nowMs: NOW_BEFORE,
      },
      storage,
    );
    expect(result).toBeNull();
    expect(storage.length).toBe(0);
  });

  it("tạo lại mã mời trong cùng tab: ghi đè mã mới và không giữ token cũ", () => {
    const storage = createMemoryStorage();
    rememberOneTimeInviteLink(
      {
        teamId: TEAM_1,
        userId: LEADER_A,
        inviteCode: "OLD-111",
        inviteLink: "http://localhost:3000/teams/join?token=old",
        expiresAt: FUTURE_EXPIRY,
      },
      storage,
    );
    rememberOneTimeInviteLink(
      {
        teamId: TEAM_1,
        userId: LEADER_A,
        inviteCode: "NEW-222",
        inviteLink: "http://localhost:3000/teams/join?token=new",
        expiresAt: "2027-01-25T00:00:00.000Z",
      },
      storage,
    );

    expect(
      readOneTimeInviteLink(
        {
          teamId: TEAM_1,
          userId: LEADER_A,
          expectedInviteCode: "NEW-222",
          expectedExpiresAt: "2027-01-25T00:00:00.000Z",
          nowMs: NOW_BEFORE,
        },
        storage,
      ),
    ).toBe("http://localhost:3000/teams/join?token=new");
  });

  it("chuyển đội: cô lập theo teamId, không dùng nhầm đường dẫn giữa 2 đội của cùng Trưởng nhóm", () => {
    const storage = createMemoryStorage();
    rememberOneTimeInviteLink(
      {
        teamId: TEAM_1,
        userId: LEADER_A,
        inviteCode: "AAA-111",
        inviteLink: "http://localhost:3000/teams/join?token=team1",
        expiresAt: FUTURE_EXPIRY,
      },
      storage,
    );

    expect(
      readOneTimeInviteLink(
        {
          teamId: TEAM_2,
          userId: LEADER_A,
          expectedInviteCode: "BBB-222",
          nowMs: NOW_BEFORE,
        },
        storage,
      ),
    ).toBeNull();
    clearOneTimeInviteLink(TEAM_1, storage);
    expect(storage.length).toBe(0);
  });

  it("hết hạn hoặc dữ liệu JSON hỏng: tự dọn khóa và trả null", () => {
    const storage = createMemoryStorage();
    rememberOneTimeInviteLink(
      {
        teamId: TEAM_1,
        userId: LEADER_A,
        inviteCode: "K7X-P3M",
        inviteLink: "http://localhost:3000/teams/join?token=expired",
        expiresAt: FUTURE_EXPIRY,
      },
      storage,
    );

    expect(
      readOneTimeInviteLink(
        {
          teamId: TEAM_1,
          userId: LEADER_A,
          expectedInviteCode: "K7X-P3M",
          nowMs: NOW_AFTER,
        },
        storage,
      ),
    ).toBeNull();
    expect(storage.length).toBe(0);

    storage.setItem(`ud_nexus:team_invite_link:v1:${TEAM_1}`, "{broken-json");
    expect(
      readOneTimeInviteLink(
        {
          teamId: TEAM_1,
          userId: LEADER_A,
          expectedInviteCode: "K7X-P3M",
          nowMs: NOW_BEFORE,
        },
        storage,
      ),
    ).toBeNull();
    expect(storage.length).toBe(0);
  });
});
