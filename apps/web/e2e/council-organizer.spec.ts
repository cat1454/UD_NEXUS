// Hội đồng trong trang kết quả của BTC (T-338, SC-29): chỉ định Trưởng BGK, lập dự thảo kèm giải trình,
// trình duyệt và thu hồi. API được giả lập có trạng thái ở tầng mạng của trình duyệt, vì trang tải lại
// sau mỗi thao tác. Quy tắc phía máy chủ kiểm trong lib/judging/results.integration.test.ts.
import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

test.beforeEach(({ browserName }, info) => {
  void browserName;
  test.skip(
    info.project.name !== "chromium-desktop",
    "SC-29 là màn hình desktop-first, kiểm ở 1280 px",
  );
});

const ROUND = "11111111-1111-4111-8111-111111111111";
const CHAIR = "22222222-2222-4222-8222-222222222222";
const OTHER_JUDGE = "33333333-3333-4333-8333-333333333333";
const PAGE_URL = `/organizer/competitions/c-1/results?roundId=${ROUND}`;
const CSRF = "csrf-e2e-token";
const REASON = "Đội Mây đã thử nghiệm thực tế với người dùng.";
const RETURN_REASON = "Bổ sung căn cứ chọn Đội Mây.";

const TEAMS = [
  { teamId: "t-1", teamName: "Đội Xanh Lá", rank: 1, averageScore: 8.75, tieNeedsDecision: false },
  { teamId: "t-2", teamName: "Đội Sóng", rank: 2, averageScore: 8.4, tieNeedsDecision: false },
  { teamId: "t-3", teamName: "Đội Mây", rank: 3, averageScore: 8.2, tieNeedsDecision: false },
];

type State = "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "RETURNED";
type Outcome = "ADVANCED" | "AWARDED" | "ELIMINATED";
interface DraftBody {
  readonly results: readonly { readonly teamId: string; readonly outcome: Outcome }[];
  readonly councilReason: string | null;
  readonly councilVersion: number;
}
interface CouncilBody {
  readonly action: string;
  readonly version: number;
  readonly chairId?: string;
}

const SAVED_OUTCOMES: Readonly<Record<string, Outcome>> = {
  "t-1": "ADVANCED",
  "t-2": "ELIMINATED",
  "t-3": "ADVANCED",
};

/** Máy chủ giả lập cho một vòng trung gian: mỗi thao tác thành công tăng phiên bản như API-102/172. */
async function mockCouncil(
  page: Page,
  initial: {
    state?: State;
    version?: number;
    chairId?: string | null;
    reason?: string | null;
    returnReason?: string | null;
    outcomes?: Readonly<Record<string, Outcome>>;
    final?: boolean;
  } = {},
) {
  const server = {
    state: "DRAFT" as State,
    version: 0,
    chairId: null as string | null,
    reason: null as string | null,
    returnReason: null as string | null,
    outcomes: {} as Readonly<Record<string, Outcome>>,
    final: false,
    ...initial,
  };
  const history: { action: string; at: string; reason: string | null; actorId: string }[] = [];
  const actions: CouncilBody[] = [];
  const drafts: DraftBody[] = [];
  const csrf: (string | undefined)[] = [];

  const record = (action: string, reason: string | null) => {
    server.version += 1;
    history.unshift({ action, at: "2026-12-22T02:00:00.000Z", reason, actorId: "organizer" });
  };
  const summary = () => ({
    state: server.state,
    version: server.version,
    chairId: server.chairId,
    final: server.final,
    reason: server.reason,
    returnReason: server.returnReason,
    scheduledAt: null,
    publishedAt: null,
    valid: server.state === "APPROVED",
  });
  const saved = () => TEAMS.filter((team) => server.outcomes[team.teamId] !== undefined);

  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ json: { csrfToken: CSRF, consentRequired: false } }),
  );
  await page.route(`**/api/v1/organizer/rounds/${ROUND}/rankings`, (route) =>
    route.fulfill({ json: { council: summary(), data: TEAMS, tieGroups: [] } }),
  );
  await page.route(`**/api/v1/organizer/rounds/${ROUND}/results/preview`, (route) =>
    route.fulfill({
      json: {
        stale: false,
        publicLayer: saved()
          .filter((team) => server.outcomes[team.teamId] === "ADVANCED")
          .map(({ teamId, teamName }) => ({
            teamId,
            teamName,
            outcome: "ADVANCED",
            awardTitle: null,
            publicSummary: null,
          })),
        privateLayer: saved().map(({ teamId, teamName }) => ({
          resultId: `r-${teamId}`,
          teamId,
          teamName,
          outcome: server.outcomes[teamId],
          awardTitle: null,
          councilComment: null,
        })),
      },
    }),
  );
  await page.route(`**/api/v1/organizer/rounds/${ROUND}/results`, (route) => {
    const body = route.request().postDataJSON() as DraftBody;
    drafts.push(body);
    csrf.push(route.request().headers()["x-csrf-token"]);
    server.outcomes = Object.fromEntries(body.results.map((row) => [row.teamId, row.outcome]));
    server.reason = body.councilReason;
    server.state = "DRAFT";
    server.returnReason = null;
    record("COUNCIL_DRAFT_SAVED", body.councilReason);
    return route.fulfill({ json: { data: [], councilVersion: server.version } });
  });
  await page.route(`**/api/v1/rounds/${ROUND}/council`, (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({
        json: {
          ...summary(),
          candidates: [
            { id: CHAIR, name: "Trần Minh An" },
            { id: OTHER_JUDGE, name: "Lê Thu Hà" },
          ],
          history,
          rows: saved().map(({ teamId, teamName, rank, averageScore }) => ({
            teamId,
            name: teamName,
            rank,
            score: averageScore,
            outcome: server.outcomes[teamId],
            awardTitle: null,
            tieBreakNote: null,
            publicSummary: null,
            councilComment: null,
          })),
        },
      });
    }
    const body = route.request().postDataJSON() as CouncilBody;
    actions.push(body);
    csrf.push(route.request().headers()["x-csrf-token"]);
    if (body.action === "ASSIGN") server.chairId = body.chairId ?? null;
    server.state = body.action === "SUBMIT" ? "PENDING_APPROVAL" : "DRAFT";
    record(`COUNCIL_${body.action}`, null);
    return route.fulfill({ json: { version: server.version, state: server.state } });
  });
  return { actions, drafts, csrf };
}

const main = (page: Page) => page.getByRole("main");
const panel = (page: Page) => page.getByRole("region", { name: "Duyệt kết quả" });
const button = (page: Page, name: string) => panel(page).getByRole("button", { name });

/** Thao tác thành công làm trang tải lại; đợi tải xong để không khẳng định trên trang cũ. */
async function andReload(page: Page, act: () => Promise<void>) {
  await Promise.all([page.waitForEvent("load"), act()]);
  await expect(panel(page)).toBeVisible();
}

test("BTC chỉ định Trưởng BGK, lập dự thảo có giải trình, gửi duyệt rồi thu hồi", async ({
  page,
}, info) => {
  const api = await mockCouncil(page);
  await page.goto(PAGE_URL);

  // Chưa có Trưởng BGK và dự thảo thì chưa trình được.
  await expect(button(page, "Gửi duyệt")).toBeDisabled();
  await panel(page).getByLabel("Trưởng Ban giám khảo").selectOption(CHAIR);
  await andReload(page, () => button(page, "Chỉ định Trưởng Ban giám khảo").click());
  expect(api.actions).toEqual([{ action: "ASSIGN", version: 0, chairId: CHAIR }]);
  await expect(panel(page).getByLabel("Trưởng Ban giám khảo")).toHaveValue(CHAIR);
  await expect(button(page, "Gửi duyệt")).toBeDisabled();

  // Chọn đội hạng 3 thay đội hạng 2: phải giải trình trước khi lưu.
  await main(page).getByLabel("Kết quả của Đội Xanh Lá").selectOption("ADVANCED");
  await main(page).getByLabel("Kết quả của Đội Sóng").selectOption("ELIMINATED");
  await main(page).getByLabel("Kết quả của Đội Mây").selectOption("ADVANCED");
  await expect(main(page).getByText("Các đội liên quan: Đội Sóng, Đội Mây")).toBeVisible();
  await expect(panel(page).getByText("Lưu dự thảo trước khi gửi duyệt.")).toBeVisible();
  await main(page).getByRole("button", { name: "Lưu Dự thảo" }).click();
  await expect(main(page).getByText("Nhập giải trình xét chọn.")).toBeVisible();
  expect(api.drafts).toEqual([]);

  const reason = main(page).getByLabel(/Giải trình nội bộ khi chọn khác thứ hạng/);
  await reason.fill(REASON);
  await andReload(page, () => main(page).getByRole("button", { name: "Lưu Dự thảo" }).click());
  expect(api.drafts).toHaveLength(1);
  expect(api.drafts[0]).toMatchObject({
    councilReason: REASON,
    councilVersion: 1,
    results: [
      { teamId: "t-1", outcome: "ADVANCED" },
      { teamId: "t-2", outcome: "ELIMINATED" },
      { teamId: "t-3", outcome: "ADVANCED" },
    ],
  });
  await expect(reason).toHaveValue(REASON);
  await expectNoWcagViolations(page, info);

  await andReload(page, () => button(page, "Gửi duyệt").click());
  expect(api.actions.at(-1)).toEqual({ action: "SUBMIT", version: 2 });
  await expect(
    panel(page).getByText("Chờ Trưởng Ban giám khảo duyệt", { exact: true }),
  ).toBeVisible();
  // Đang chờ duyệt: khóa sửa và chưa công bố được.
  await expect(main(page).getByLabel("Kết quả của Đội Mây")).toBeDisabled();
  await expect(reason).toBeDisabled();
  await expect(main(page).getByRole("button", { name: "Lưu Dự thảo" })).toHaveCount(0);
  await expect(
    main(page).getByText("Cần Trưởng Ban giám khảo xác nhận dự thảo hiện tại.").first(),
  ).toBeVisible();

  // Thu hồi phải hỏi lại; Giữ nguyên thì không gửi gì.
  await button(page, "Thu hồi để chỉnh sửa").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Giữ nguyên" }).click();
  await expect(dialog).toBeHidden();
  expect(api.actions).toHaveLength(2);
  await button(page, "Thu hồi để chỉnh sửa").click();
  await andReload(page, () => dialog.getByRole("button", { name: "Thu hồi dự thảo" }).click());
  expect(api.actions.at(-1)).toEqual({ action: "WITHDRAW", version: 3 });
  await expect(main(page).getByLabel("Kết quả của Đội Mây")).toBeEnabled();
  await expect(reason).toHaveValue(REASON);
  await expect(button(page, "Gửi duyệt")).toBeEnabled();

  await panel(page).getByText("Lịch sử xét duyệt").click();
  await expect(panel(page).getByRole("group").getByRole("listitem")).toContainText([
    "Thu hồi dự thảo",
    "Gửi duyệt",
    "Lưu dự thảo",
    "Chỉ định Trưởng Ban giám khảo",
  ]);
  expect(api.csrf).toEqual([CSRF, CSRF, CSRF, CSRF]);
});

test("dự thảo bị trả lại: thấy lý do, phải lưu lại mới trình được", async ({ page }) => {
  const api = await mockCouncil(page, {
    state: "RETURNED",
    version: 4,
    chairId: CHAIR,
    reason: REASON,
    returnReason: RETURN_REASON,
    outcomes: SAVED_OUTCOMES,
  });
  await page.goto(PAGE_URL);
  await expect(panel(page).getByText(RETURN_REASON)).toBeVisible();
  await expect(button(page, "Gửi duyệt")).toHaveCount(0);

  await main(page)
    .getByLabel(/Giải trình nội bộ khi chọn khác thứ hạng/)
    .fill(`${REASON} Có biên bản kèm theo.`);
  await andReload(page, () => main(page).getByRole("button", { name: "Lưu Dự thảo" }).click());
  expect(api.drafts[0]).toMatchObject({
    councilReason: `${REASON} Có biên bản kèm theo.`,
    councilVersion: 4,
  });
  await expect(panel(page).getByText(RETURN_REASON)).toHaveCount(0);
  await expect(button(page, "Gửi duyệt")).toBeEnabled();
});

test("đổi Trưởng BGK sau khi đã duyệt: hỏi lại, lỗi 409 hiện hướng dẫn và giữ lựa chọn", async ({
  page,
}) => {
  const hint = "Chọn giám khảo độc lập, đủ điều kiện với mọi đội và khác người lập dự thảo.";
  await mockCouncil(page, {
    state: "APPROVED",
    version: 6,
    chairId: CHAIR,
    reason: REASON,
    outcomes: SAVED_OUTCOMES,
  });
  const sent: unknown[] = [];
  await page.route(`**/api/v1/rounds/${ROUND}/council`, (route) => {
    if (route.request().method() === "GET") return route.fallback();
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      status: 409,
      json: {
        errorCode: "CONFLICT",
        message: "Dữ liệu đã thay đổi.",
        hint,
        correlationId: "c-338",
      },
    });
  });
  await page.goto(PAGE_URL);
  await panel(page).getByLabel("Trưởng Ban giám khảo").selectOption(OTHER_JUDGE);
  await button(page, "Chỉ định Trưởng Ban giám khảo").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Bước duyệt hiện tại sẽ bị hủy.");
  expect(sent).toEqual([]);
  await dialog.getByRole("button", { name: "Đổi Trưởng Ban giám khảo" }).click();
  const alert = panel(page).getByRole("alert");
  await expect(alert).toContainText(hint);
  await expect(alert).not.toContainText("c-338");
  expect(sent).toEqual([{ action: "ASSIGN", version: 6, chairId: OTHER_JUDGE }]);
  await expect(panel(page).getByLabel("Trưởng Ban giám khảo")).toHaveValue(OTHER_JUDGE);
});

test("vòng cuối: trao giải Nhất, Nhì khác thứ hạng phải giải trình, đúng thứ hạng thì không", async ({
  page,
}, info) => {
  const api = await mockCouncil(page, { final: true });
  await page.goto(PAGE_URL);
  const awards = [
    { name: "Đội Xanh Lá", award: "Giải Nhì" },
    { name: "Đội Sóng", award: "Giải Nhất" },
  ];
  for (const { name, award } of awards) {
    await main(page).getByLabel(`Kết quả của ${name}`).selectOption("AWARDED");
    await main(page).getByLabel(`Giải của ${name}`, { exact: true }).selectOption(award);
  }
  await main(page).getByLabel("Kết quả của Đội Mây").selectOption("ELIMINATED");
  await expect(main(page).getByText("Các đội liên quan: Đội Xanh Lá, Đội Sóng")).toBeVisible();
  await main(page).getByRole("button", { name: "Lưu Dự thảo" }).click();
  await expect(main(page).getByText("Nhập giải trình xét chọn.")).toBeVisible();
  expect(api.drafts).toEqual([]);
  await expectNoWcagViolations(page, info);
  // Khung cao để thanh đầu trang cố định không che bảng trong ảnh minh chứng.
  await page.setViewportSize({ width: 1280, height: 1800 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("giai-trinh-muc-giai.png") });

  // Đổi về đúng thứ hạng thì ô giải trình tự ẩn và lưu được ngay.
  await main(page).getByLabel("Giải của Đội Xanh Lá", { exact: true }).selectOption("Giải Nhất");
  await main(page).getByLabel("Giải của Đội Sóng", { exact: true }).selectOption("Giải Nhì");
  await expect(main(page).getByText("Các đội liên quan:")).toHaveCount(0);
  await andReload(page, () => main(page).getByRole("button", { name: "Lưu Dự thảo" }).click());
  expect(api.drafts).toHaveLength(1);
  expect(api.drafts[0]).toMatchObject({
    councilReason: null,
    results: [
      { teamId: "t-1", medal: "GOLD", awardTitle: null },
      { teamId: "t-2", medal: "SILVER", awardTitle: null },
      { teamId: "t-3", medal: null, awardTitle: null },
    ],
  });
});
