import { describe, expect, it } from "vitest";

import { ClientApiError } from "./api-client";
import { applicationNextStep, applicationProblem, blockingStatus } from "./application-model";

const TARGET = { recruitmentId: "tin-2", teamId: "doi-1" };

describe("trạng thái gửi đơn trên thẻ đội (T-426)", () => {
  it("đơn đang chờ chặn theo đội, kể cả đơn gửi cho tin cũ", () => {
    expect(
      blockingStatus([{ recruitmentId: "tin-1", teamId: "doi-1", status: "PENDING" }], TARGET),
    ).toBe("PENDING");
  });

  it("đơn bị từ chối chỉ chặn đúng tin đó, đơn đã rút hoặc đã hủy thì gửi lại được", () => {
    const rejected = { teamId: "doi-1", status: "REJECTED" } as const;
    expect(blockingStatus([{ ...rejected, recruitmentId: "tin-2" }], TARGET)).toBe("REJECTED");
    expect(blockingStatus([{ ...rejected, recruitmentId: "tin-1" }], TARGET)).toBeNull();
    expect(
      blockingStatus(
        [
          { ...TARGET, status: "WITHDRAWN" },
          { ...TARGET, status: "CANCELLED" },
        ],
        TARGET,
      ),
    ).toBeNull();
  });
});

describe("thông báo cho người nộp (T-426)", () => {
  it("giữ hướng dẫn của API và ưu tiên lỗi của ô nhập", () => {
    const base = {
      statusCode: 409,
      errorCode: "TEAM_FULL" as const,
      message: "Đội đã đủ.",
      hint: "Mở chỗ.",
    };
    expect(applicationProblem(new ClientApiError(base), "x")).toEqual({
      message: "Đội đã đủ.",
      hint: "Mở chỗ.",
      errorCode: "TEAM_FULL",
    });
    const details = { fields: [{ message: "Nội dung chứa email." }] };
    expect(applicationProblem(new ClientApiError({ ...base, details }), "x")).toEqual({
      message: "Nội dung chứa email.",
    });
    expect(applicationProblem(new Error("mạng"), "Chưa gửi được đơn.").message).toBe(
      "Chưa gửi được đơn.",
    );
  });

  it("đơn tự hủy nêu lý do", () => {
    expect(applicationNextStep("CANCELLED")).toContain("đã vào một đội khác");
    expect(applicationNextStep("PENDING")).toBeNull();
  });
});
