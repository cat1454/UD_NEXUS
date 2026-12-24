import { describe, expect, it } from "vitest";

import { transitionSubmission, type SubmissionTransitionInput } from "./state-machine";

const submissionStatuses = ["DRAFT", "SUBMITTED", "LINK_FIX_REQUIRED", "UNDER_REVIEW"] as const;
const submissionEdges = [
  ["DRAFT", "SUBMITTED", "submit"],
  ["SUBMITTED", "SUBMITTED", "resubmit"],
  ["SUBMITTED", "LINK_FIX_REQUIRED", "requestLinkFix"],
  ["LINK_FIX_REQUIRED", "SUBMITTED", "fixLink"],
  ["SUBMITTED", "UNDER_REVIEW", "beginReview"],
  ["LINK_FIX_REQUIRED", "UNDER_REVIEW", "beginReview"],
] as const;
const submissionActions = [
  "submit",
  "resubmit",
  "requestLinkFix",
  "fixLink",
  "beginReview",
] as const;

describe("Submission FSM — Tab 1 §1.4.4", () => {
  for (const from of submissionStatuses) {
    for (const to of submissionStatuses) {
      const edge = submissionEdges.find(([source, target]) => source === from && target === to);
      it(`${from} → ${to}: ${edge ? "allowed" : "forbidden"}`, () => {
        if (edge) {
          expect(
            transitionSubmission({
              currentStatus: from,
              targetStatus: to,
              action: edge[2],
              requirementsMet: true,
              deadlineOpen: true,
              linkFixWindowOpen: true,
            }),
          ).toBe(to);
        } else {
          for (const action of submissionActions) {
            expect(() =>
              transitionSubmission({
                currentStatus: from,
                targetStatus: to,
                action,
                requirementsMet: true,
                deadlineOpen: true,
                linkFixWindowOpen: true,
              }),
            ).toThrowError(
              expect.objectContaining({
                errorCode: "CONFLICT",
                statusCode: 409,
                hint: "Tải lại dữ liệu.",
              }),
            );
          }
        }
      });
    }
  }

  it.each(submissionEdges)("rejects missing business guard for %s → %s", (from, to, action) => {
    expect(() =>
      transitionSubmission({
        currentStatus: from,
        targetStatus: to,
        action,
        requirementsMet: false,
        deadlineOpen: true,
        linkFixWindowOpen: true,
      }),
    ).toThrowError(expect.objectContaining({ errorCode: "CONFLICT", statusCode: 409 }));
  });

  it.each(submissionEdges)(
    "rejects wrong action for valid pair %s → %s",
    (from, to, expectedAction) => {
      for (const action of submissionActions) {
        if (action === expectedAction) continue;
        expect(() =>
          transitionSubmission({
            currentStatus: from,
            targetStatus: to,
            action,
            requirementsMet: true,
            deadlineOpen: true,
            linkFixWindowOpen: true,
          }),
        ).toThrowError(expect.objectContaining({ errorCode: "CONFLICT" }));
      }
    },
  );

  it.each(["submit", "resubmit"] as const)("reports deadline passed for %s", (action) => {
    const currentStatus = action === "submit" ? "DRAFT" : "SUBMITTED";
    expect(() =>
      transitionSubmission({
        currentStatus,
        targetStatus: "SUBMITTED",
        action,
        requirementsMet: true,
        deadlineOpen: false,
      }),
    ).toThrowError(
      expect.objectContaining({
        errorCode: "DEADLINE_PASSED",
        statusCode: 409,
        hint: "Liên hệ Ban tổ chức nếu cần xem xét gia hạn.",
      }),
    );
  });

  it.each(["submit", "resubmit"] as const)(
    "does not claim the deadline passed when %s has no deadline fact",
    (action) => {
      const currentStatus = action === "submit" ? "DRAFT" : "SUBMITTED";
      expect(() =>
        transitionSubmission({
          currentStatus,
          targetStatus: "SUBMITTED",
          action,
          requirementsMet: true,
        }),
      ).toThrowError(expect.objectContaining({ errorCode: "CONFLICT" }));
    },
  );

  it("requires caller-confirmed 24h link-fix window", () => {
    expect(() =>
      transitionSubmission({
        currentStatus: "LINK_FIX_REQUIRED",
        targetStatus: "SUBMITTED",
        action: "fixLink",
        requirementsMet: true,
        linkFixWindowOpen: false,
      }),
    ).toThrowError(expect.objectContaining({ errorCode: "LINK_FIX_WINDOW_CLOSED" }));
  });

  it("does not claim the link-fix window expired when its fact is missing", () => {
    expect(() =>
      transitionSubmission({
        currentStatus: "LINK_FIX_REQUIRED",
        targetStatus: "SUBMITTED",
        action: "fixLink",
        requirementsMet: true,
      }),
    ).toThrowError(expect.objectContaining({ errorCode: "CONFLICT" }));
  });

  it("rejects malformed runtime action", () => {
    const malformed = {
      currentStatus: "DRAFT",
      targetStatus: "SUBMITTED",
      action: "skipReview",
      requirementsMet: true,
    };
    expect(() =>
      transitionSubmission(malformed as unknown as SubmissionTransitionInput),
    ).toThrowError(
      expect.objectContaining({
        errorCode: "VALIDATION_ERROR",
        statusCode: 400,
        hint: "Kiểm tra trạng thái, hành động và điều kiện chuyển đổi.",
      }),
    );
  });
});
