import { describe, expect, it } from "vitest";

import { evaluateDraftFilter } from "./registration-model";
import {
  isStatementReady,
  pickRegistrationBanner,
  registrationSteps,
  statementCounterText,
  type RegistrationBannerInput,
} from "./registration-status";

const base: RegistrationBannerInput = {
  status: "COLLECTING",
  roomId: null,
  hasRegistration: true,
  confirmedAtText: null,
  priorityNextSession: false,
  unmatched: false,
  confirmByText: "20:02",
  registrationOpen: true,
};

describe("pickRegistrationBanner", () => {
  it("chỉ chọn một dải theo ưu tiên: đã ghép > đang ghép > hoãn > xác nhận > nháp", () => {
    expect(
      pickRegistrationBanner({
        ...base,
        roomId: "room-1",
        status: "MATCHING",
        confirmedAtText: "20:01",
      })?.kind,
    ).toBe("matched");
    expect(
      pickRegistrationBanner({ ...base, status: "MATCHING", confirmedAtText: "20:01" })?.kind,
    ).toBe("matching");
    expect(
      pickRegistrationBanner({ ...base, status: "POSTPONED", priorityNextSession: true }),
    ).toMatchObject({ kind: "postponed", body: "Bạn được ưu tiên ghép ở phiên tiếp theo." });
    expect(
      pickRegistrationBanner({
        ...base,
        status: "CLOSED",
        unmatched: true,
        registrationOpen: false,
      })?.kind,
    ).toBe("unmatched");
    expect(pickRegistrationBanner({ ...base, confirmedAtText: "20:01" })).toMatchObject({
      kind: "confirmed",
      title: "Đã xác nhận lúc 20:01",
    });
    expect(pickRegistrationBanner(base)).toMatchObject({
      kind: "draft",
      body: "Bấm Xác nhận tham gia trước 20:02 để được ghép phòng.",
    });
  });

  it("gộp cờ ưu tiên vào câu và không hiện gì khi chưa đăng ký", () => {
    expect(pickRegistrationBanner({ ...base, priorityNextSession: true })?.body).toContain(
      "được ưu tiên",
    );
    expect(pickRegistrationBanner({ ...base, hasRegistration: false })).toBeNull();
  });
});

describe("registrationSteps", () => {
  it("bước hiện tại là bước đầu tiên chưa xong", () => {
    const states = (input: Parameters<typeof registrationSteps>[0]) =>
      registrationSteps(input).map((s) => s.state);
    expect(
      states({
        hasRegistration: false,
        statementStarted: false,
        statementReady: false,
        confirmed: false,
      }),
    ).toEqual(["current", "upcoming", "upcoming"]);
    expect(
      states({
        hasRegistration: false,
        statementStarted: true,
        statementReady: false,
        confirmed: false,
      }),
    ).toEqual(["done", "current", "upcoming"]);
    expect(
      states({
        hasRegistration: true,
        statementStarted: true,
        statementReady: true,
        confirmed: false,
      }),
    ).toEqual(["done", "done", "current"]);
    expect(
      states({
        hasRegistration: true,
        statementStarted: true,
        statementReady: true,
        confirmed: true,
      }),
    ).toEqual(["done", "done", "done"]);
  });
});

describe("bộ đếm nhận định", () => {
  it("nêu cả mức tối thiểu và tối đa", () => {
    expect(statementCounterText(128)).toBe("128/250 · tối thiểu 40");
  });

  it("chỉ coi là sẵn sàng khi đủ 40 ký tự và qua bộ lọc", () => {
    const prompt = "Làm sao giảm rác thải nhựa ở chợ truyền thống Đà Nẵng?";
    expect(isStatementReady(evaluateDraftFilter("", prompt, null))).toBe(false);
    expect(
      isStatementReady(
        evaluateDraftFilter(
          "Người bán dùng túi nilon vì rẻ và nhanh, cần mẫu túi thuê lại có cọc ở sạp.",
          prompt,
          null,
        ),
      ),
    ).toBe(true);
  });
});
