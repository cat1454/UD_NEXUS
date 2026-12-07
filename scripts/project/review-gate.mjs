// Quy tắc review của nhóm UD_NEXUS, dùng cho check `pr-cross-review` trong .github/workflows/pr-gate.yml.
// - Mọi PR gắn Tuyền và Ngọc review; PR của thành viên gắn thêm Trưởng nhóm.
// - PR của thành viên: approve của Trưởng nhóm trên commit mới nhất là đủ, ghi đè yêu cầu sửa của Tuyền/Ngọc.
// - PR của Trưởng nhóm: không chặn bởi review, chỉ cần các check CI khác đạt.

export const LEAD = "cat1454";
export const CROSS_REVIEWERS = Object.freeze(["lacachua", "hmngoc476"]);
export const ALLOWED_REVIEWERS = Object.freeze(new Set([LEAD, ...CROSS_REVIEWERS]));

const MAX_DESCRIPTION = 140;
const IGNORED_STATES = new Set(["COMMENTED", "PENDING"]);

const mention = (logins) => logins.map((u) => `@${u}`).join(", ");
const clip = (text) => text.slice(0, MAX_DESCRIPTION);

export function reviewersToRequest(author) {
  const wanted = author === LEAD ? [...CROSS_REVIEWERS] : [...CROSS_REVIEWERS, LEAD];
  return wanted.filter((login) => login !== author);
}

// Trạng thái review cuối của từng người (bỏ tác giả, bỏ COMMENTED/PENDING để không ghi đè approve hay yêu cầu sửa).
function latestReviews(reviews, author) {
  const latest = new Map();
  for (const rv of reviews) {
    const login = rv.user?.login;
    if (!login || login === author || IGNORED_STATES.has(rv.state)) continue;
    latest.set(login, { state: rv.state, commitId: rv.commit_id });
  }
  return latest;
}

function splitByReviewer(latest) {
  const ignoredReviewers = [];
  const changesRequested = [];
  for (const [login, info] of latest) {
    if (!ALLOWED_REVIEWERS.has(login)) ignoredReviewers.push(login);
    else if (info.state === "CHANGES_REQUESTED" && login !== LEAD) changesRequested.push(login);
  }
  return { ignoredReviewers, changesRequested };
}

function memberPrResult(lead, headSha, changesRequested) {
  if (lead?.state === "APPROVED" && lead.commitId === headSha) {
    const override = changesRequested.length > 0 ? `, ghi đè yêu cầu sửa của ${mention(changesRequested)}` : "";
    return { state: "success", description: `Trưởng nhóm @${LEAD} đã approve${override}` };
  }
  if (lead?.state === "CHANGES_REQUESTED") {
    return { state: "failure", description: `Trưởng nhóm @${LEAD} yêu cầu sửa` };
  }
  if (changesRequested.length > 0) {
    return {
      state: "failure",
      description: `Yêu cầu sửa từ ${mention(changesRequested)}; sửa xong hoặc chờ @${LEAD} approve`,
    };
  }
  if (lead?.state === "APPROVED") {
    return { state: "pending", description: `Có commit mới sau approve của @${LEAD}, cần approve lại` };
  }
  return { state: "pending", description: `Chờ approve chốt của @${LEAD}` };
}

export function evaluateReviewGate({ author, headSha, reviews }) {
  const latest = latestReviews(reviews, author);
  const { ignoredReviewers, changesRequested } = splitByReviewer(latest);
  const result =
    author === LEAD
      ? {
          state: "success",
          description: `PR của Trưởng nhóm: chỉ cần CI đạt; đã gắn ${mention(reviewersToRequest(author))} review`,
        }
      : memberPrResult(latest.get(LEAD), headSha, changesRequested);
  return { ...result, description: clip(result.description), ignoredReviewers };
}
