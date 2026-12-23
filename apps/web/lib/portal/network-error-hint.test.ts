import { afterEach, describe, expect, it, vi } from "vitest";

import { getOrganizerCompetition } from "@/lib/judging/api-client";
import { fetchMyProfile } from "@/lib/me/profile-api-client";
import { fetchSession } from "@/lib/teams/api-client";

// Thông báo nổi không có nút Thử lại, nên câu nhắc dùng chung không được bảo người dùng bấm nút đó.
describe("câu nhắc khi mất mạng của các lớp gọi API", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["hồ sơ", () => fetchMyProfile()],
    ["đội", () => fetchSession()],
    ["chấm thi", () => getOrganizerCompetition("0195b8a0-0000-7000-8000-000000000001")],
  ])("%s: không nhắc tới nút Thử lại", async (_name, call) => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(call()).rejects.toMatchObject({
      errorCode: "NETWORK_ERROR",
      hint: "Kiểm tra kết nối mạng rồi thử lại.",
    });
  });
});
