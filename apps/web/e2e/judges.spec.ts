import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

const COMP_ID = "01950000-0000-7000-8000-000000000901";
const ROUND_ID = "01950000-0000-7000-8000-000000000911";
const JUDGE_1 = "01950000-0000-7000-8000-000000000921";
const JUDGE_2 = "01950000-0000-7000-8000-000000000922";
const JUDGE_3 = "01950000-0000-7000-8000-000000000923";
const SUB_1 = "01950000-0000-7000-8000-000000000931";
const SUB_2 = "01950000-0000-7000-8000-000000000932";
const TEAM_1 = "01950000-0000-7000-8000-000000000941";
const TOKEN_VALID = "a".repeat(48);

async function expectNoHorizontalOverflow(page: Page) {
  const result = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    result.scrollWidth,
    `tràn ngang: scrollWidth=${result.scrollWidth} > clientWidth=${result.clientWidth}`,
  ).toBeLessThanOrEqual(result.clientWidth);
}

function sampleCompetition() {
  return {
    id: COMP_ID,
    slug: "udn-hackathon-2026",
    title: "UDN Hackathon 2026",
    template: "HACKATHON_48H",
    status: "JUDGING",
    field: "Công nghệ số",
    registrationDeadline: "2026-12-01T12:00:00.000Z",
    teamSizeMin: 2,
    teamSizeMax: 5,
    minUniversities: 2,
    dropPrompt: "Đề bài",
    dropQuestions: [],
    rulesFileUploaded: true,
    rounds: [
      {
        id: ROUND_ID,
        seq: 1,
        name: "Chung kết",
        status: "JUDGING",
        opensAt: "2026-12-05T00:00:00.000Z",
        deadlineAt: "2026-12-15T00:00:00.000Z",
        judgingDeadlineAt: "2026-12-25T12:00:00.000Z",
        mentoringEnabled: false,
        mentorSessionsPerTeam: null,
      },
    ],
    rubric: [],
    dropSchedule: [],
  };
}

function sampleJudges() {
  return [
    {
      invitationId: "01950000-0000-7000-8000-000000000951",
      judgeId: JUDGE_1,
      name: "PGS.TS Nguyễn An",
      invitationStatus: "ACCEPTED",
      coiDeclared: true,
      conflictTeamIds: [],
      conflictFaculties: [],
      facultyReviews: [],
      assignmentCount: 2,
      openAssignmentCount: 2,
    },
    {
      invitationId: "01950000-0000-7000-8000-000000000952",
      judgeId: JUDGE_2,
      name: "TS. Trần Minh",
      invitationStatus: "ACCEPTED",
      coiDeclared: true,
      conflictTeamIds: [],
      conflictFaculties: ["CNTT"],
      facultyReviews: [
        {
          teamId: TEAM_1,
          status: "PENDING_REVIEW",
          reviewedAt: null,
          reviewedById: null,
          reason: null,
          evidence: null,
          reviewedMemberCount: null,
        },
      ],
      assignmentCount: 1,
      openAssignmentCount: 1,
    },
    {
      invitationId: "01950000-0000-7000-8000-000000000953",
      judgeId: JUDGE_3,
      name: "ThS. Lê Thảo",
      invitationStatus: "ACCEPTED",
      coiDeclared: false,
      conflictTeamIds: [],
      conflictFaculties: [],
      facultyReviews: [],
      assignmentCount: 0,
      openAssignmentCount: 0,
    },
    {
      invitationId: "01950000-0000-7000-8000-000000000954",
      judgeId: null,
      name: null,
      invitationStatus: "PENDING",
      coiDeclared: false,
      conflictTeamIds: [],
      conflictFaculties: [],
      facultyReviews: [],
      assignmentCount: 0,
      openAssignmentCount: 0,
    },
  ];
}

function sampleAssignments() {
  return {
    data: [
      {
        assignmentId: "01950000-0000-7000-8000-000000000961",
        teamId: TEAM_1,
        submissionId: SUB_1,
        teamName: "Đội Bách Khoa — VKU",
        judgeId: JUDGE_1,
        judgeName: "PGS.TS Nguyễn An",
        status: "ASSIGNED",
        dueAt: "2026-12-18T12:00:00.000Z",
        scoreId: null,
        scoreStatus: null,
      },
      {
        assignmentId: "01950000-0000-7000-8000-000000000962",
        teamId: "team2",
        submissionId: SUB_2,
        teamName: "Đội Kinh tế — Sư phạm",
        judgeId: JUDGE_1,
        judgeName: "PGS.TS Nguyễn An",
        status: "LOCKED",
        dueAt: "2026-12-25T12:00:00.000Z",
        scoreId: "01950000-0000-7000-8000-000000000971",
        scoreStatus: "LOCKED",
      },
      {
        assignmentId: "01950000-0000-7000-8000-000000000963",
        teamId: "team2",
        submissionId: SUB_2,
        teamName: "Đội Kinh tế — Sư phạm",
        judgeId: JUDGE_2,
        judgeName: "TS. Trần Minh",
        status: "IN_PROGRESS",
        dueAt: "2026-12-25T12:00:00.000Z",
        scoreId: null,
        scoreStatus: "DRAFT",
      },
    ],
    meta: { page: 1, size: 50, total: 3, totalPages: 1 },
  };
}

async function mockJudgingApis(page: Page) {
  const judges = sampleJudges();
  const assignments = sampleAssignments();
  await page.route("**/api/v1/organizer/competitions/*/teams?*", async (route) => {
    const pageNo = Number(new URL(route.request().url()).searchParams.get("page"));
    const first = pageNo === 1;
    const teams = first
      ? [
          { teamId: TEAM_1, name: "Đội Bách Khoa — VKU", submissionId: SUB_1 },
          { teamId: "team2", name: "Đội Kinh tế — Sư phạm", submissionId: SUB_2 },
        ]
      : [{ teamId: "team3", name: "Đội chưa phân công", submissionId: "sub3" }];
    await route.fulfill({
      json: {
        data: teams.map((t) => ({
          ...t,
          submissionStatus: "SUBMITTED",
          judging: {
            memberIds: ["member1"],
            eligibility: {
              [JUDGE_1]: first ? "ELIGIBLE" : "COI_CONFLICT",
              [JUDGE_2]: first ? "ELIGIBLE" : "FACULTY_REVIEW_PENDING",
            },
          },
        })),
        meta: { page: pageNo, size: 2, total: 3, totalPages: 2 },
      },
    });
  });
  await page.route("**/teams/team3/faculty-review", async (route) => {
    expect(
      (route.request().postDataJSON() as { reviewedMemberIds: string[] }).reviewedMemberIds,
    ).toEqual(["member1"]);
    await route.fulfill({
      status: 409,
      json: {
        errorCode: "CONFLICT",
        message: "Roster changed",
        hint: "Reload",
        correlationId: "test",
      },
    });
  });

  await page.route("**/api/v1/auth/session", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        user: {
          id: "01950000-0000-7000-8000-000000000999",
          email: "btc@dut.udn.vn",
          fullName: "Ban tổ chức Mẫu",
          universityId: null,
          schoolEmail: null,
        },
        roles: { system: "STAFF", organizerUnits: [] },
        verificationStatus: "DOMAIN_VERIFIED",
        accountStatus: "ACTIVE",
        sessionScope: "FULL",
        csrfToken: "csrf-e2e",
        expiresAt: "2026-12-20T00:00:00.000Z",
        idleTimeoutMinutes: 60,
        consentRequired: false,
      }),
    });
  });

  await page.route(`**/api/v1/organizer/competitions/${COMP_ID}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(sampleCompetition()),
    });
  });

  await page.route(`**/api/v1/organizer/competitions/${COMP_ID}/judges`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(judges),
    });
  });

  await page.route(
    `**/api/v1/organizer/competitions/${COMP_ID}/judge-invitations`,
    async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          invitations: [
            {
              invitationId: "01950000-0000-7000-8000-000000000988",
              kind: "JUDGE",
              competitionId: COMP_ID,
              status: "PENDING",
              deliveryStatus: "PENDING",
              expiresAt: "2026-12-26T05:00:00.000Z",
            },
          ],
        }),
      });
    },
  );

  await page.route(`**/api/v1/organizer/rounds/${ROUND_ID}/judge-assignments*`, async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { date: "Sat, 19 Dec 2026 05:00:00 GMT" },
        body: JSON.stringify(assignments),
      });
      return;
    }
    await route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({
        statusCode: 409,
        errorCode: "COI_CONFLICT",
        message: "Giám khảo có xung đột lợi ích với đội thi này.",
        hint: "Chọn giám khảo khác không có xung đột.",
        timestamp: "2026-12-19T05:00:00.000Z",
        path: `/api/v1/organizer/rounds/${ROUND_ID}/judge-assignments`,
        correlationId: "corr-coi-e2e",
      }),
    });
  });

  await page.route("**/api/v1/organizer/judge-assignments/*/replace", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        assignmentId: "01950000-0000-7000-8000-000000000961",
        status: "REPLACED",
        replacedById: "01950000-0000-7000-8000-000000000991",
        replacement: {
          assignmentId: "01950000-0000-7000-8000-000000000991",
          judgeId: JUDGE_2,
          status: "ASSIGNED",
        },
      }),
    });
  });

  await page.route("**/api/v1/organizer/scores/*/unlock", async (route) => {
    await route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({
        statusCode: 409,
        errorCode: "RESULTS_ALREADY_PUBLISHED",
        message: "Kết quả vòng thi đã công bố.",
        hint: "Không thể mở khóa bảng điểm sau khi đã công bố.",
        timestamp: "2026-12-19T05:00:00.000Z",
        path: "/api/v1/organizer/scores/01950000-0000-7000-8000-000000000971/unlock",
        correlationId: "corr-unlock-e2e",
      }),
    });
  });
}

test.describe("SC-28 Hội đồng chấm", () => {
  test("Rà soát theo membership và yêu cầu tải lại khi đội thay đổi", async ({ page }) => {
    await mockJudgingApis(page);
    await page.goto("/design-system/judges");
    await page.getByRole("tab", { name: "Phân công chấm" }).click();
    await page.locator("summary").filter({ hasText: "Rà soát theo khoa" }).click();
    await page.getByLabel("Kết luận").selectOption("CLEARED");
    await page.getByLabel("Lý do", { exact: true }).fill("Đã đối chiếu");
    await page.getByLabel("Căn cứ").fill("Xác nhận của khoa");
    await page.getByText("Lưu rà soát").click();
    await expect(page.getByText(/Danh sách hoặc khai báo đã đổi/)).toBeVisible();
  });

  test("hiển thị đầy đủ hội đồng, ma trận, luồng mời/COI/thay thế/mở khóa và đạt WCAG 2.2 AA", async ({
    page,
  }, info) => {
    await mockJudgingApis(page);
    await page.goto("/design-system/judges");

    await expect(page.getByRole("heading", { level: 1, name: "Hội đồng chấm" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page, info);
    await page.getByRole("tab", { name: "Phân công chấm" }).click();
    await expect(page.getByText("Cảnh báo: thiếu giám khảo (cần tối thiểu 2)")).toHaveCount(2);
    await expect(page.getByText("0 giám khảo phụ trách")).toBeVisible();
    await expect(
      page.getByRole("checkbox", { name: /Nguyễn An cho bài Đội chưa phân công/ }),
    ).toBeDisabled();
    await expectNoHorizontalOverflow(page);

    await expectNoWcagViolations(page, info);

    await page.screenshot({
      path: `test-results/sc28-${info.project.name}.png`,
      fullPage: true,
    });

    await page.getByRole("button", { name: "Mời giám khảo" }).click();
    await page
      .getByLabel(/Danh sách email giám khảo/)
      .fill("giamkhao@dut.udn.vn, expert@gmail.com");
    await page.getByRole("button", { name: "Gửi lời mời giám khảo" }).click();
    await expect(page.getByText("Đã tạo 1 lời mời giám khảo")).toBeVisible();
    await page.getByRole("tab", { name: "Phân công chấm" }).click();

    await page
      .getByRole("checkbox", { name: "Chọn TS. Trần Minh cho bài Đội Bách Khoa — VKU" })
      .check();
    await page.getByRole("button", { name: "Thêm phân công (1)" }).first().click();
    await expect(page.getByText("Phát hiện xung đột lợi ích")).toBeVisible();

    await page.getByRole("button", { name: "Mở khóa" }).click();
    await page.getByLabel(/Lý do mở khóa/).fill("Kiểm tra điểm");
    await page.getByRole("button", { name: "Mở khóa bảng điểm" }).click();
    await expect(page.getByText("Kết quả vòng thi đã công bố")).toBeVisible();
    await page.getByRole("button", { name: "Hủy" }).click();

    // Còn hạn hay quá hạn đều thay được khi điểm chưa khóa, nên mỗi nút phải nêu tên giám khảo.
    await expect(page.getByRole("button", { name: /^Thay thế/ })).toHaveCount(2);
    await page.getByRole("button", { name: /^Thay thế PGS\.TS Nguyễn An/ }).click();
    await page.getByLabel(/Giám khảo thay thế/).selectOption(JUDGE_2);
    await page.getByLabel(/Lý do thay thế/).fill("Quá hạn chấm vòng chung kết");
    await page.getByRole("button", { name: "Xác nhận thay giám khảo" }).click();
    await expect(page.getByText(/Đã thay thế giám khảo PGS\.TS Nguyễn An/)).toBeVisible();

    await page.getByRole("tab", { name: "Hội đồng chấm" }).click();
    await page.getByRole("button", { name: "Xem chi tiết theo đội" }).click();
    await expect(
      page.getByText(/Để ghi kết quả rà soát, mở mục “Rà soát theo khoa”/),
    ).toBeVisible();
    await page.getByRole("button", { name: "Đóng chi tiết" }).click();

    await page.getByRole("button", { name: "Thu hồi lời mời" }).first().click();
    await page.getByRole("button", { name: "Thu hồi lời mời" }).last().click();
    await expect(page.getByText("Bắt buộc nhập lý do trước khi thực hiện.")).toBeVisible();
    await page.getByRole("button", { name: "Hủy" }).click();
  });

  test("kiểm tra không tràn ngang ở khung tablet 768 px", async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await mockJudgingApis(page);
    await page.goto("/design-system/judges");
    await expect(page.getByRole("heading", { level: 1, name: "Hội đồng chấm" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});

test.describe("SC-41 Nhận lời mời", () => {
  test("khách xem trước lời mời an toàn, thấy nút đăng nhập giữ returnTo và đạt WCAG 2.2 AA", async ({
    page,
  }, info) => {
    await page.route(`**/api/v1/invitations/${TOKEN_VALID}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          kind: "JUDGE",
          targetName: "UDN Hackathon 2026",
          expiresAt: "2026-12-26T05:00:00.000Z",
        }),
      });
    });
    await page.route("**/api/v1/auth/session", async (route) => {
      await route.fulfill({ status: 401, contentType: "application/json", body: "{}" });
    });

    await page.goto(`/invitations/${TOKEN_VALID}`);
    await expect(page.getByRole("heading", { level: 1, name: "UDN Hackathon 2026" })).toBeVisible();
    const loginLink = page.getByRole("link", { name: "Đăng nhập để chấp nhận" });
    await expect(loginLink).toHaveAttribute(
      "href",
      `/login?returnTo=${encodeURIComponent(`/invitations/${TOKEN_VALID}`)}`,
    );
    await expectNoHorizontalOverflow(page);
    await expectNoWcagViolations(page, info);
  });

  test("lời mời không hợp lệ hướng dẫn xin lời mời mới", async ({ page }) => {
    await page.route("**/api/v1/invitations/invalid-token", async (route) => {
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({
          statusCode: 404,
          errorCode: "INVITATION_INVALID",
          message: "Lời mời không hợp lệ.",
          hint: "Xin lời mời mới từ BTC.",
          timestamp: "2026-12-19T05:00:00.000Z",
          path: "/api/v1/invitations/invalid-token",
          correlationId: "corr-inv",
        }),
      });
    });
    await page.route("**/api/v1/auth/session", async (route) => {
      await route.fulfill({ status: 401, contentType: "application/json", body: "{}" });
    });

    await page.goto("/invitations/invalid-token");
    await expect(
      page.getByRole("heading", { level: 1, name: "Lời mời này không còn hiệu lực" }),
    ).toBeVisible();
  });

  test("người dùng đã đăng nhập chủ động chấp nhận lời mời giám khảo và thấy hướng dẫn khai báo COI", async ({
    page,
  }) => {
    await page.route(`**/api/v1/invitations/${TOKEN_VALID}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          kind: "JUDGE",
          targetName: "UDN Hackathon 2026",
          expiresAt: "2026-12-26T05:00:00.000Z",
        }),
      });
    });
    await page.route("**/api/v1/auth/session", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: {
            id: "01950000-0000-7000-8000-000000000999",
            email: "expert@gmail.com",
            fullName: "Chuyên gia Ngoài trường",
            universityId: null,
            schoolEmail: null,
          },
          roles: { system: "STAFF", organizerUnits: [] },
          verificationStatus: "UNVERIFIED",
          accountStatus: "ACTIVE",
          sessionScope: "FULL",
          csrfToken: "csrf-accept",
          expiresAt: "2026-12-20T00:00:00.000Z",
          idleTimeoutMinutes: 60,
          consentRequired: false,
        }),
      });
    });
    await page.route(`**/api/v1/invitations/${TOKEN_VALID}/accept`, async (route) => {
      expect(route.request().headers()["x-csrf-token"]).toBe("csrf-accept");
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ accepted: true }),
      });
    });

    await page.goto(`/invitations/${TOKEN_VALID}`);
    await page.getByRole("button", { name: "Chấp nhận lời mời" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Đã chấp nhận lời mời" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Đi tới khai báo xung đột lợi ích" }),
    ).toHaveAttribute("href", "/judge/conflicts");
  });
});
