import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewersToRequest, evaluateReviewGate, LEAD, CROSS_REVIEWERS } from "./review-gate.mjs";

const HEAD = "head-sha";
const OLD = "old-sha";
const review = (login, state, commitId = HEAD) => ({ user: { login }, state, commit_id: commitId });

test("gắn cả Tuyền và Ngọc cho PR của Trưởng nhóm", () => {
  assert.deepEqual(reviewersToRequest(LEAD), [...CROSS_REVIEWERS]);
});

test("gắn Tuyền, Ngọc và Trưởng nhóm cho PR của thành viên, trừ chính tác giả", () => {
  assert.deepEqual(reviewersToRequest("ntthuw"), ["lacachua", "hmngoc476", LEAD]);
  assert.deepEqual(reviewersToRequest("lacachua"), ["hmngoc476", LEAD]);
});

test("PR của Trưởng nhóm đạt ngay, kể cả khi Tuyền yêu cầu sửa", () => {
  const result = evaluateReviewGate({
    author: LEAD,
    headSha: HEAD,
    reviews: [review("lacachua", "CHANGES_REQUESTED")],
  });
  assert.equal(result.state, "success");
  assert.match(result.description, /Trưởng nhóm/);
});

test("PR của thành viên chờ approve của Trưởng nhóm dù Tuyền và Ngọc đã approve", () => {
  const result = evaluateReviewGate({
    author: "ntthuw",
    headSha: HEAD,
    reviews: [review("lacachua", "APPROVED"), review("hmngoc476", "APPROVED")],
  });
  assert.equal(result.state, "pending");
  assert.match(result.description, /@cat1454/);
});

test("approve của Trưởng nhóm trên commit mới nhất là đủ để merge", () => {
  const result = evaluateReviewGate({ author: "ntthuw", headSha: HEAD, reviews: [review(LEAD, "APPROVED")] });
  assert.equal(result.state, "success");
});

test("approve của Trưởng nhóm ghi đè yêu cầu sửa của Tuyền hoặc Ngọc", () => {
  const result = evaluateReviewGate({
    author: "tranhuudat1809-tech",
    headSha: HEAD,
    reviews: [review("hmngoc476", "CHANGES_REQUESTED"), review(LEAD, "APPROVED")],
  });
  assert.equal(result.state, "success");
  assert.match(result.description, /ghi đè/);
  assert.match(result.description, /@hmngoc476/);
});

test("yêu cầu sửa của Tuyền hoặc Ngọc chặn khi Trưởng nhóm chưa approve", () => {
  const result = evaluateReviewGate({
    author: "ntthuw",
    headSha: HEAD,
    reviews: [review("lacachua", "CHANGES_REQUESTED")],
  });
  assert.equal(result.state, "failure");
  assert.match(result.description, /@lacachua/);
});

test("yêu cầu sửa mới nhất của Trưởng nhóm thay cho approve trước đó", () => {
  const result = evaluateReviewGate({
    author: "ntthuw",
    headSha: HEAD,
    reviews: [review(LEAD, "APPROVED", OLD), review(LEAD, "CHANGES_REQUESTED")],
  });
  assert.equal(result.state, "failure");
});

test("approve của Trưởng nhóm trên commit cũ phải approve lại", () => {
  const result = evaluateReviewGate({ author: "ntthuw", headSha: HEAD, reviews: [review(LEAD, "APPROVED", OLD)] });
  assert.equal(result.state, "pending");
  assert.match(result.description, /commit mới/);
});

test("bình luận không ghi đè approve và review của người ngoài nhóm bị bỏ qua", () => {
  const result = evaluateReviewGate({
    author: "lacachua",
    headSha: HEAD,
    reviews: [review(LEAD, "APPROVED"), review(LEAD, "COMMENTED"), review("ntthuw", "CHANGES_REQUESTED")],
  });
  assert.equal(result.state, "success");
  assert.deepEqual(result.ignoredReviewers, ["ntthuw"]);
});

test("mô tả trạng thái không vượt 140 ký tự", () => {
  const result = evaluateReviewGate({
    author: "ntthuw",
    headSha: HEAD,
    reviews: [review("lacachua", "CHANGES_REQUESTED"), review("hmngoc476", "CHANGES_REQUESTED")],
  });
  assert.ok(result.description.length <= 140);
});
