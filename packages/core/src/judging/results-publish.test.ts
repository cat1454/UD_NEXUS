import { describe, expect, it } from "vitest";

import { ApiError } from "../api/errors";

import { decideDuePublish, decidePublishRequest } from "./results-publish";

const NOW = new Date("2027-01-10T10:00:00.000Z");
const FUTURE = new Date("2027-01-10T12:00:00.000Z");
const PAST = new Date("2027-01-10T08:00:00.000Z");
const base = { resultsPublishedAt: null, stagedCount: 3, publishAt: null, now: NOW };

describe("decidePublishRequest", () => {
  it("công bố ngay khi không có publishAt", () => {
    expect(decidePublishRequest(base)).toEqual({ kind: "PUBLISH_NOW" });
  });

  it("hẹn giờ khi publishAt ở tương lai", () => {
    expect(decidePublishRequest({ ...base, publishAt: FUTURE })).toEqual({
      kind: "SCHEDULE",
      publishAt: FUTURE,
    });
  });

  it("từ chối vòng đã công bố bằng RESULTS_ALREADY_PUBLISHED", () => {
    expect(() => decidePublishRequest({ ...base, resultsPublishedAt: PAST })).toThrowError(
      expect.objectContaining({ errorCode: "RESULTS_ALREADY_PUBLISHED" }),
    );
  });

  it("từ chối khi chưa có dự thảo bằng CONFLICT", () => {
    expect(() => decidePublishRequest({ ...base, stagedCount: 0 })).toThrowError(
      expect.objectContaining({ errorCode: "CONFLICT" }),
    );
  });

  it("đã công bố được xét trước khi thiếu dự thảo", () => {
    expect(() =>
      decidePublishRequest({ ...base, resultsPublishedAt: PAST, stagedCount: 0 }),
    ).toThrowError(expect.objectContaining({ errorCode: "RESULTS_ALREADY_PUBLISHED" }));
  });

  it.each([PAST, NOW, new Date("invalid")])(
    "từ chối giờ hẹn không ở tương lai (%s)",
    (publishAt) => {
      expect(() => decidePublishRequest({ ...base, publishAt })).toThrow(ApiError);
      expect(() => decidePublishRequest({ ...base, publishAt })).toThrowError(
        expect.objectContaining({ errorCode: "VALIDATION_ERROR" }),
      );
    },
  );
});

describe("decideDuePublish", () => {
  const due = { resultsPublishedAt: null, resultsPublishAt: PAST, stagedCount: 2, now: NOW };

  it("công bố khi đã tới giờ", () => {
    expect(decideDuePublish(due)).toEqual({ kind: "PUBLISH" });
    expect(decideDuePublish({ ...due, resultsPublishAt: NOW })).toEqual({ kind: "PUBLISH" });
  });

  it("bỏ qua khi đã công bố", () => {
    expect(decideDuePublish({ ...due, resultsPublishedAt: PAST })).toEqual({
      kind: "ALREADY_PUBLISHED",
    });
  });

  it("bỏ qua khi hẹn đã bị hủy", () => {
    expect(decideDuePublish({ ...due, resultsPublishAt: null })).toEqual({ kind: "NOT_SCHEDULED" });
  });

  it("báo chưa tới giờ khi giờ đã dời muộn hơn", () => {
    expect(decideDuePublish({ ...due, resultsPublishAt: FUTURE })).toEqual({
      kind: "NOT_DUE",
      runAt: FUTURE,
    });
  });

  it("không công bố khi không còn dự thảo", () => {
    expect(decideDuePublish({ ...due, stagedCount: 0 })).toEqual({ kind: "NOTHING_STAGED" });
  });
});
