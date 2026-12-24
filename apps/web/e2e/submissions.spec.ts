import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

const PREVIEW_TEAM_ID = "01950000-0000-7000-8000-000000000101";
const PREVIEW_ROUND_ID = "01950000-0000-7000-8000-000000000201";
const PREVIEW_SUBMISSION_ID = "01950000-0000-7000-8000-000000000401";
const PREVIEW_USER_ID = "01950000-0000-7000-8000-000000000301";

async function fitsViewport(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

function sampleTeamResponse() {
  return {
    teamId: PREVIEW_TEAM_ID,
    name: "Đội Bách Khoa — VKU",
    status: "ELIGIBLE",
    source: "DIRECT",
    neededAxis: null,
    projectSummary: null,
    myRole: "LEADER",
    competition: {
      id: "01950000-0000-7000-8000-000000000010",
      slug: "smart-campus-2026",
      title: "Sáng tạo Đô thị Thông minh ĐHĐN 2026",
      status: "PUBLISHED",
      registrationDeadline: "2027-02-01T12:00:00.000Z",
      minTeamSize: 2,
      maxTeamSize: 5,
      minUniversities: 2,
    },
    eligibility: {
      eligible: true,
      status: "ELIGIBLE",
      memberCount: 2,
      universityCount: 2,
      teamSizeOk: true,
      interSchoolOk: true,
      hasOpenSlot: true,
      reasons: [],
    },
    currentRound: {
      id: PREVIEW_ROUND_ID,
      seq: 1,
      name: "Vòng Sơ loại",
      status: "OPEN",
      opensAt: "2026-12-01T00:00:00.000Z",
      submissionDeadline: "2027-02-15T16:59:59.000Z",
      hasOfficialSubmission: false,
    },
    members: [],
  };
}

function sampleSubmissionDetail(overrides?: Record<string, unknown>) {
  return {
    submissionId: PREVIEW_SUBMISSION_ID,
    status: "DRAFT",
    fields: {
      solutionTitle: "Bản hiện hành #2",
      summary: "Tóm tắt bản #2",
      problemStatement: "Mô tả vấn đề bản #2",
      proposedSolution: "Giải pháp đề xuất",
      impactAndFeasibility: "Tác động và kế hoạch",
    },
    links: [
      {
        id: "01950000-0000-7000-8000-000000000501",
        fieldKey: "slideUrl",
        url: "https://drive.google.com/file/d/demo/view",
        host: "drive.google.com",
        checkStatus: "PUBLIC_OK",
        failureReason: null,
        checkedAt: "2026-12-16T11:00:00.000Z",
      },
    ],
    files: [],
    currentVersion: 2,
    submittedVersion: null,
    submittedAt: null,
    deadlineAt: "2027-02-15T16:59:59.000Z",
    linkFixDeadline: null,
    fieldLocks: [],
    ...overrides,
  };
}

async function mockCommonAuthenticatedWorkspace(page: Page) {
  await page.route("**/api/v1/auth/session", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ csrfToken: "e2e-csrf-token" }),
    });
  });

  await page.route(`**/api/v1/teams/${PREVIEW_TEAM_ID}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(sampleTeamResponse()),
    });
  });

  await page.route(
    `**/api/v1/teams/${PREVIEW_TEAM_ID}/rounds/${PREVIEW_ROUND_ID}/submission`,
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(sampleSubmissionDetail()),
      });
    },
  );

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/field-locks`, async (route) => {
    const body = route.request().postDataJSON() as { fieldKey?: string };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        fieldKey: body.fieldKey ?? "solutionTitle",
        expiresAt: "2027-02-15T12:00:00.000Z",
      }),
    });
  });

  await page.route(
    `**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/field-locks/*`,
    async (route) => {
      await route.fulfill({ status: 204 });
    },
  );
}

test("khách truy cập SC-10 nhận 404 theo QT10 và đạt WCAG 2.2 AA", async ({ page }, info) => {
  const response = await page.goto(
    "/teams/01950000-0000-7000-8000-000000000101/submissions/01950000-0000-7000-8000-000000000201",
  );
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Không tìm thấy nội dung" })).toBeVisible();
  await fitsViewport(page);
  await expectNoWcagViolations(page, info);
});

test("đường dẫn teamId hoặc roundId không đúng UUID trả 404 sạch", async ({ page }) => {
  const response = await page.goto("/teams/khong-hop-le/submissions/vong-1");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Không tìm thấy nội dung" })).toBeVisible();
  await fitsViewport(page);
});

test("thành viên đăng nhập khôi phục phiên bản: giữ phản hồi API-33 khóa nhập liệu để không mất nội dung", async ({
  page,
}, info) => {
  await mockCommonAuthenticatedWorkspace(page);

  let versionListCalls = 0;
  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/versions*`, async (route) => {
    versionListCalls += 1;
    const items =
      versionListCalls === 1
        ? [
            {
              version: 2,
              createdBy: { id: PREVIEW_USER_ID, fullName: "Nguyễn Văn A" },
              createdAt: "2026-12-16T11:30:00.000Z",
              source: "MANUAL",
            },
            {
              version: 1,
              createdBy: { id: PREVIEW_USER_ID, fullName: "Nguyễn Văn A" },
              createdAt: "2026-12-16T11:00:00.000Z",
              source: "AUTOSAVE",
            },
          ]
        : [
            {
              version: 3,
              createdBy: { id: PREVIEW_USER_ID, fullName: "Nguyễn Văn A" },
              createdAt: "2026-12-16T12:00:00.000Z",
              source: "MANUAL",
            },
            {
              version: 2,
              createdBy: { id: PREVIEW_USER_ID, fullName: "Nguyễn Văn A" },
              createdAt: "2026-12-16T11:30:00.000Z",
              source: "MANUAL",
            },
            {
              version: 1,
              createdBy: { id: PREVIEW_USER_ID, fullName: "Nguyễn Văn A" },
              createdAt: "2026-12-16T11:00:00.000Z",
              source: "AUTOSAVE",
            },
          ];
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: items,
        meta: { page: 1, size: 15, total: items.length, totalPages: 1 },
      }),
    });
  });

  let releaseRestore!: () => void;
  const restoreGate = new Promise<void>((resolve) => {
    releaseRestore = resolve;
  });
  let restoreStarted!: () => void;
  const restoreStartedPromise = new Promise<void>((resolve) => {
    restoreStarted = resolve;
  });

  await page.route(
    `**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/versions/1/restore`,
    async (route) => {
      restoreStarted();
      await restoreGate;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          version: 3,
          restoredFromVersion: 1,
          status: "DRAFT",
          fields: {
            solutionTitle: "Nội dung đã khôi phục từ bản #1",
            summary: "Tóm tắt bản #1",
            problemStatement: "Vấn đề bản #1",
            proposedSolution: "Giải pháp bản #1",
            impactAndFeasibility: "Tác động bản #1",
          },
          links: [],
        }),
      });
    },
  );

  await page.goto("/design-system/submissions");
  await expect(page.getByRole("heading", { name: "Soạn hồ sơ dự thi" })).toBeVisible();

  await page.getByRole("tab", { name: /Lịch sử/ }).click();
  await page
    .locator('[data-testid="version-row-1"]')
    .getByRole("button", { name: "Khôi phục" })
    .click();
  await page.getByRole("button", { name: "Khôi phục bản #1" }).click();

  // Chờ API-33 đang bay và đang bị giữ lại
  await restoreStartedPromise;
  await expect(page.getByTestId("restoring-banner")).toBeVisible();

  // Trong lúc đang khôi phục: ô nhập phải ở chế độ readOnly và không nhận nội dung gõ mới
  const titleInput = page.locator("#submission-field-solutionTitle");
  await expect(titleInput).toHaveAttribute("readonly", "");
  await expect(page.getByRole("button", { name: "Lưu bản thủ công" })).toBeDisabled();

  // Thả phản hồi 200 từ API-33 -> áp dụng bản khôi phục #3 và mở lại quyền sửa
  releaseRestore();
  await expect(titleInput).toHaveValue("Nội dung đã khôi phục từ bản #1");
  await expect(page.getByTestId("version-restore-feedback")).toContainText("phiên bản #3");
  await expect(titleInput).not.toHaveAttribute("readonly", "");
  await page.evaluate(() => window.scrollTo(0, 0));
  await fitsViewport(page);
  await expectNoWcagViolations(page, info);
});

test("xử lý 409 VERSION_LIMIT_REACHED ở API-29 và API-33: giữ nguyên bản cục bộ, không báo đã lưu bản khôi phục", async ({
  page,
}) => {
  await mockCommonAuthenticatedWorkspace(page);

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/versions*`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            version: 2,
            createdBy: { id: PREVIEW_USER_ID, fullName: "Nguyễn Văn A" },
            createdAt: "2026-12-16T11:30:00.000Z",
            source: "MANUAL",
          },
          {
            version: 1,
            createdBy: { id: PREVIEW_USER_ID, fullName: "Nguyễn Văn A" },
            createdAt: "2026-12-16T11:00:00.000Z",
            source: "MANUAL",
          },
        ],
        meta: { page: 1, size: 15, total: 2, totalPages: 1 },
      }),
    });
  });

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/draft`, async (route) => {
    await route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({
        statusCode: 409,
        errorCode: "VERSION_LIMIT_REACHED",
        message: "Hồ sơ đã đạt giới hạn phiên bản.",
        hint: "Sao chép nội dung ra nơi khác để không bị mất.",
      }),
    });
  });

  await page.route(
    `**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/versions/1/restore`,
    async (route) => {
      await route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({
          statusCode: 409,
          errorCode: "VERSION_LIMIT_REACHED",
          message: "Hồ sơ đã đạt giới hạn phiên bản.",
          hint: "Sao chép nội dung ra nơi khác để không bị mất.",
        }),
      });
    },
  );

  await page.goto("/design-system/submissions");
  await expect(page.getByRole("heading", { name: "Soạn hồ sơ dự thi" })).toBeVisible();

  const titleInput = page.locator("#submission-field-solutionTitle");

  // Khi không có thay đổi chưa lưu, API-33 chạm trần 200 MANUAL hiển thị cảnh báo rõ và giữ nguyên ô nhập
  await page.getByRole("tab", { name: /Lịch sử/ }).click();
  await page
    .locator('[data-testid="version-row-1"]')
    .getByRole("button", { name: "Khôi phục" })
    .click();
  await page.getByRole("button", { name: "Khôi phục bản #1" }).click();
  await expect(page.getByTestId("version-restore-feedback")).toContainText("200 bản lưu thủ công");

  // Khi gõ nội dung mới và API-29 chạm trần phiên bản, giữ nguyên ô nhập và localStorage
  await titleInput.fill("Nội dung mới cần giữ cục bộ khi chạm trần phiên bản");
  await page.getByRole("button", { name: "Lưu bản thủ công" }).click();

  await expect(page.getByTestId("version-limit-banner")).toBeVisible();
  await expect(page.getByTestId("version-conflict-banner")).toHaveCount(0);
  await expect(titleInput).toHaveValue("Nội dung mới cần giữ cục bộ khi chạm trần phiên bản");

  const storedDraft = await page.evaluate(
    ([uid, subId]) => window.localStorage.getItem(`ud_nexus:submission_draft:v1:${uid}:${subId}`),
    [PREVIEW_USER_ID, PREVIEW_SUBMISSION_ID],
  );
  expect(storedDraft).toContain("Nội dung mới cần giữ cục bộ khi chạm trần phiên bản");
  await fitsViewport(page);
});

test("không làm mất bản nháp cục bộ khi AUTOSAVE trả 409 VERSION_LIMIT_REACHED nhưng API-33 vẫn trả 200", async ({
  page,
}) => {
  await mockCommonAuthenticatedWorkspace(page);

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/versions*`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            version: 2,
            createdBy: { id: PREVIEW_USER_ID, fullName: "Nguyễn Văn A" },
            createdAt: "2026-12-16T11:30:00.000Z",
            source: "MANUAL",
          },
          {
            version: 1,
            createdBy: { id: PREVIEW_USER_ID, fullName: "Nguyễn Văn A" },
            createdAt: "2026-12-16T11:00:00.000Z",
            source: "MANUAL",
          },
        ],
        meta: { page: 1, size: 15, total: 2, totalPages: 1 },
      }),
    });
  });

  let autosaveLimitHit!: () => void;
  const autosaveLimitHitPromise = new Promise<void>((resolve) => {
    autosaveLimitHit = resolve;
  });

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/draft`, async (route) => {
    const payload = route.request().postDataJSON() as { source?: string } | null;
    if (payload?.source === "AUTOSAVE") {
      autosaveLimitHit();
    }
    await route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({
        statusCode: 409,
        errorCode: "VERSION_LIMIT_REACHED",
        message: "Hồ sơ đã đạt giới hạn 50 bản khôi phục cục bộ.",
        hint: "Giữ bản cục bộ trên trình duyệt để tránh mất nội dung.",
      }),
    });
  });

  let restoreCallCount = 0;
  await page.route(
    `**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/versions/1/restore`,
    async (route) => {
      restoreCallCount += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          version: 3,
          restoredFromVersion: 1,
          status: "DRAFT",
          fields: {
            solutionTitle: "Tiêu đề cũ ở bản #1",
            summary: "Tóm tắt bản #1",
            problemStatement: "Vấn đề bản #1",
            proposedSolution: "Giải pháp bản #1",
            impactAndFeasibility: "Tác động bản #1",
          },
          links: [],
        }),
      });
    },
  );

  await page.goto("/design-system/submissions");
  await expect(page.getByRole("heading", { name: "Soạn hồ sơ dự thi" })).toBeVisible();

  const unsavedTitle = "Tiêu đề mới chưa lưu khi AUTOSAVE chạm trần phiên bản";
  const titleInput = page.locator("#submission-field-solutionTitle");
  await titleInput.fill(unsavedTitle);

  // Chờ AUTOSAVE tự chạy và nhận 409 VERSION_LIMIT_REACHED
  await autosaveLimitHitPromise;
  await expect(page.getByTestId("version-limit-banner")).toBeVisible();

  // Chọn khôi phục bản #1 khi API-33 vẫn có thể trả 200 -> phải chặn khôi phục và giữ nguyên bản cục bộ
  await page.getByRole("tab", { name: /Lịch sử/ }).click();
  await page
    .locator('[data-testid="version-row-1"]')
    .getByRole("button", { name: "Khôi phục" })
    .click();
  await page.getByRole("button", { name: "Khôi phục bản #1" }).click();

  await expect(page.getByTestId("version-restore-feedback")).toContainText(
    "thay đổi hiện tại chưa được lưu",
  );
  expect(restoreCallCount).toBe(0);
  await expect(titleInput).toHaveValue(unsavedTitle);

  const storedBeforeReload = await page.evaluate(
    ([uid, subId]) => window.localStorage.getItem(`ud_nexus:submission_draft:v1:${uid}:${subId}`),
    [PREVIEW_USER_ID, PREVIEW_SUBMISSION_ID],
  );
  expect(storedBeforeReload).toContain(unsavedTitle);

  // Tải lại trang: bản nháp cục bộ vẫn còn nguyên, kể cả khi khôi phục bản #1 (API-33 trả 200) trước khi chọn khôi phục cục bộ
  await page.reload();
  await expect(page.getByTestId("local-recovery-banner")).toBeVisible();
  await page.getByRole("tab", { name: /Lịch sử/ }).click();
  await page
    .locator('[data-testid="version-row-1"]')
    .getByRole("button", { name: "Khôi phục" })
    .click();
  await page.getByRole("button", { name: "Khôi phục bản #1" }).click();
  await expect(page.getByTestId("version-restore-feedback")).toContainText("phiên bản #3");
  expect(restoreCallCount).toBe(1);
  await expect(page.getByTestId("local-recovery-banner")).toBeVisible();

  await page.getByRole("button", { name: "Khôi phục bản nháp này" }).click();
  await expect(titleInput).toHaveValue(unsavedTitle);
  await fitsViewport(page);
});

test("không làm mất chỉnh sửa B nhập thêm lúc AUTOSAVE(A) đang chờ rồi nhận 409 VERSION_CONFLICT và khôi phục bản #1", async ({
  page,
}) => {
  await mockCommonAuthenticatedWorkspace(page);

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/versions*`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            version: 2,
            createdBy: { id: PREVIEW_USER_ID, fullName: "Nguyễn Văn A" },
            createdAt: "2026-12-16T11:30:00.000Z",
            source: "MANUAL",
          },
          {
            version: 1,
            createdBy: { id: PREVIEW_USER_ID, fullName: "Nguyễn Văn A" },
            createdAt: "2026-12-16T11:00:00.000Z",
            source: "MANUAL",
          },
        ],
        meta: { page: 1, size: 15, total: 2, totalPages: 1 },
      }),
    });
  });

  const valueA = "Nội dung A gửi trong AUTOSAVE";
  const valueB = "Nội dung B nhập thêm khi AUTOSAVE đang chờ";

  let autosaveStarted!: () => void;
  const autosaveStartedPromise = new Promise<void>((resolve) => {
    autosaveStarted = resolve;
  });
  let releaseAutosave!: () => void;
  const autosaveGate = new Promise<void>((resolve) => {
    releaseAutosave = resolve;
  });

  let capturedAutosaveTitle: string | undefined;
  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/draft`, async (route) => {
    const payload = route.request().postDataJSON() as {
      source?: string;
      fields?: Record<string, string>;
    } | null;
    if (payload?.source === "AUTOSAVE" && capturedAutosaveTitle === undefined) {
      capturedAutosaveTitle = payload.fields?.solutionTitle;
      autosaveStarted();
      await autosaveGate;
    }
    await route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({
        statusCode: 409,
        errorCode: "VERSION_CONFLICT",
        message: "Hồ sơ đã được thành viên khác cập nhật.",
        hint: "Toàn bộ nội dung đã gửi được giữ trong bản khôi phục #4.",
        details: { currentVersion: 3, recoveryVersion: 4 },
      }),
    });
  });

  let restoreCallCount = 0;
  await page.route(
    `**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/versions/1/restore`,
    async (route) => {
      restoreCallCount += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          version: 5,
          restoredFromVersion: 1,
          status: "DRAFT",
          fields: {
            solutionTitle: "Nội dung cũ ở bản #1",
            summary: "Tóm tắt bản #1",
            problemStatement: "Vấn đề bản #1",
            proposedSolution: "Giải pháp bản #1",
            impactAndFeasibility: "Tác động bản #1",
          },
          links: [],
        }),
      });
    },
  );

  await page.goto("/design-system/submissions");
  await expect(page.getByRole("heading", { name: "Soạn hồ sơ dự thi" })).toBeVisible();

  // 1. Nhập A, chờ AUTOSAVE gửi đi và giữ phản hồi sau khi xác nhận payload chứa A
  const titleInput = page.locator("#submission-field-solutionTitle");
  await titleInput.fill(valueA);
  await autosaveStartedPromise;
  expect(capturedAutosaveTitle).toBe(valueA);

  // 2. Trong lúc AUTOSAVE(A) đang chờ, nhập thêm B rồi trả 409 VERSION_CONFLICT (currentVersion: 3, recoveryVersion: 4)
  await titleInput.fill(valueB);
  releaseAutosave();
  await expect(page.getByTestId("version-conflict-banner")).toBeVisible();
  await expect(titleInput).toHaveValue(valueB);

  // 3. Mở Lịch sử và chọn khôi phục bản #1 (API-33 cấu hình trả 200 nếu bị gọi)
  await page.getByRole("tab", { name: /Lịch sử/ }).click();
  await page
    .locator('[data-testid="version-row-1"]')
    .getByRole("button", { name: "Khôi phục" })
    .click();
  await page.getByRole("button", { name: "Khôi phục bản #1" }).click();

  // Phải chặn khôi phục để bảo toàn B (chưa có trong LOCAL_RECOVERY #4) và giữ nguyên localStorage
  await expect(page.getByTestId("version-restore-feedback")).toContainText(
    "bạn vừa sửa thêm nội dung",
  );
  expect(restoreCallCount).toBe(0);
  await expect(titleInput).toHaveValue(valueB);

  const storedBeforeReload = await page.evaluate(
    ([uid, subId]) => window.localStorage.getItem(`ud_nexus:submission_draft:v1:${uid}:${subId}`),
    [PREVIEW_USER_ID, PREVIEW_SUBMISSION_ID],
  );
  expect(storedBeforeReload).toContain(valueB);

  // 4. Tải lại trang: vẫn còn bản nháp cục bộ chứa B để khôi phục lại
  await page.reload();
  await expect(page.getByTestId("local-recovery-banner")).toBeVisible();
  await page.getByRole("button", { name: "Khôi phục bản nháp này" }).click();
  await expect(titleInput).toHaveValue(valueB);
  await fitsViewport(page);
});

test("Trưởng nhóm chạy kiểm tra tiền nộp (API-34 checkedVersion) và nộp đúng X-Submission-Version (API-35)", async ({
  page,
}, info) => {
  await mockCommonAuthenticatedWorkspace(page);

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/versions*`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            version: 2,
            createdBy: { id: PREVIEW_USER_ID, fullName: "Nguyễn Văn A" },
            createdAt: "2026-12-16T11:30:00.000Z",
            source: "MANUAL",
          },
        ],
        meta: { page: 1, size: 15, total: 1, totalPages: 1 },
      }),
    });
  });

  let currentServerVersion = 2;
  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/draft`, async (route) => {
    currentServerVersion = 3;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ version: currentServerVersion }),
    });
  });

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/preflight`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        passed: true,
        checkedVersion: currentServerVersion,
        checks: [
          {
            key: "TEAM_SIZE",
            ok: true,
            severity: "BLOCKING",
            message: "Quy mô đội thi.",
            hint: "Đạt yêu cầu.",
          },
          {
            key: "LINK_PUBLIC",
            ok: true,
            severity: "BLOCKING",
            message: "Quyền truy cập công khai của các đường dẫn.",
            hint: "Đạt yêu cầu.",
          },
        ],
        links: [
          {
            id: "01950000-0000-7000-8000-000000000501",
            checkStatus: "PUBLIC_OK",
            failureReason: null,
            hint: null,
          },
        ],
      }),
    });
  });

  let capturedSubmitHeaders: Record<string, string> = {};
  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/submit`, async (route) => {
    capturedSubmitHeaders = route.request().headers();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "SUBMITTED",
        submittedVersion: 4,
        submittedAt: "2026-12-16T12:05:00.000Z",
      }),
    });
  });

  await page.goto("/design-system/submissions");
  await expect(page.getByRole("heading", { name: "Soạn hồ sơ dự thi" })).toBeVisible();

  // Kiểm tra trước khi nộp cho bản #2
  await page.getByRole("button", { name: "Kiểm tra trước khi nộp" }).click();
  await expect(page.getByTestId("preflight-results")).toContainText("bản #2");

  // Sửa nội dung sau khi kiểm tra -> phải cảnh báo kết quả cũ và khóa nộp cho đến khi lưu & kiểm tra lại
  await page.locator("#submission-field-solutionTitle").fill("Bản chỉnh sửa #3 trước khi nộp");
  await expect(page.getByTestId("preflight-stale-notice")).toBeVisible();
  await expect(page.getByRole("button", { name: "Nộp bài chính thức" })).toBeDisabled();

  // Lưu thủ công thành #3 rồi chạy lại kiểm tra tiền nộp (#3)
  await page.getByRole("button", { name: "Lưu bản thủ công" }).click();
  await expect(page.getByTestId("autosave-status")).toContainText("#3");
  await page.getByRole("button", { name: "Kiểm tra trước khi nộp" }).click();
  await expect(page.getByTestId("preflight-results")).toContainText("bản #3");

  // Mở hộp thoại xác nhận nộp và gửi lên máy chủ kèm đúng X-Submission-Version: 3
  await page.getByRole("button", { name: "Nộp bài chính thức" }).click();
  await expect(page.getByRole("dialog")).toContainText("#3");
  await page.getByRole("button", { name: "Nộp hồ sơ chính thức" }).click();

  await expect(page.getByTestId("submit-success-banner")).toContainText("#4");
  expect(capturedSubmitHeaders["x-submission-version"]).toBe("3");
  expect(capturedSubmitHeaders["idempotency-key"]).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  );
  await fitsViewport(page);
  await expectNoWcagViolations(page, info);
});

test("quản lý tệp dự thi, bảo toàn bản nháp, checklist FILE_FORMAT và hiển thị 375px đạt WCAG 2.2 AA (T-089)", async ({
  page,
}, info) => {
  await mockCommonAuthenticatedWorkspace(page);

  let serverFiles = [
    {
      id: "01950000-0000-7000-8000-000000000901",
      originalName:
        "Bao-cao-giai-phap-do-thi-thong-minh-phien-ban-day-du-rat-dai-de-kiem-tra-layout.pdf",
      mimeType: "application/pdf",
      sizeBytes: 1_240_000,
      scanStatus: "CLEAN",
      uploadedById: PREVIEW_USER_ID,
      createdAt: "2026-12-16T10:00:00.000Z",
    },
    {
      id: "01950000-0000-7000-8000-000000000902",
      originalName: "tep-nghi-ngo.png",
      mimeType: "image/png",
      sizeBytes: 420_000,
      scanStatus: "INFECTED",
      uploadedById: PREVIEW_USER_ID,
      createdAt: "2026-12-16T10:05:00.000Z",
    },
  ];

  await page.route(
    `**/api/v1/teams/${PREVIEW_TEAM_ID}/rounds/${PREVIEW_ROUND_ID}/submission`,
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(sampleSubmissionDetail({ files: serverFiles })),
      });
    },
  );

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/versions*`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            version: 2,
            createdBy: { id: PREVIEW_USER_ID, fullName: "Nguyễn Văn A" },
            createdAt: "2026-12-16T11:30:00.000Z",
            source: "MANUAL",
          },
        ],
        meta: { page: 1, size: 15, total: 1, totalPages: 1 },
      }),
    });
  });

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/files`, async (route) => {
    if (route.request().method() === "POST") {
      serverFiles = [
        ...serverFiles,
        {
          id: "01950000-0000-7000-8000-000000000903",
          originalName: "thuyet-minh-moi.pdf",
          mimeType: "application/pdf",
          sizeBytes: 120,
          scanStatus: "CLEAN",
          uploadedById: PREVIEW_USER_ID,
          createdAt: "2026-12-16T12:00:00.000Z",
        },
      ];
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          fileId: "01950000-0000-7000-8000-000000000903",
          scanStatus: "CLEAN",
        }),
      });
      return;
    }
    await route.fallback();
  });

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/files/*`, async (route) => {
    const method = route.request().method();
    const url = route.request().url();
    if (method === "DELETE" && url.endsWith("01950000-0000-7000-8000-000000000901")) {
      await route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({
          statusCode: 409,
          errorCode: "CONFLICT",
          message: "Hồ sơ vừa đổi trạng thái nên chưa xóa được tệp.",
          hint: "Tải lại hồ sơ rồi thử lại.",
        }),
      });
      return;
    }
    if (method === "DELETE" && url.endsWith("01950000-0000-7000-8000-000000000902")) {
      serverFiles = serverFiles.filter((f) => f.id !== "01950000-0000-7000-8000-000000000902");
      await route.fulfill({ status: 204 });
      return;
    }
    await route.fallback();
  });

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/draft`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ version: 2 }),
    });
  });

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/preflight`, async (route) => {
    const hasNonClean = serverFiles.some((f) => f.scanStatus !== "CLEAN");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        passed: !hasNonClean,
        checkedVersion: 2,
        checks: [
          {
            key: "TEAM_SIZE",
            ok: true,
            severity: "BLOCKING",
            message: "Quy mô đội thi.",
            hint: "Đạt yêu cầu.",
          },
          {
            key: "FILE_FORMAT",
            ok: !hasNonClean,
            severity: "BLOCKING",
            message: "Định dạng và kết quả kiểm tra an toàn của tệp đính kèm.",
            hint: "Chờ kiểm tra xong hoặc thay tệp không an toàn bằng PDF khác.",
          },
        ],
        links: [],
      }),
    });
  });

  await page.goto("/design-system/submissions");
  await expect(page.getByTestId("submission-files-list")).toBeVisible();
  await expect(
    page.getByTestId("submission-file-status-01950000-0000-7000-8000-000000000901"),
  ).toContainText("An toàn");
  await expect(
    page.getByTestId("submission-file-status-01950000-0000-7000-8000-000000000902"),
  ).toContainText("Không an toàn");
  await expect(page.getByRole("button", { name: /Tải xuống Bao-cao-giai-phap/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Tải xuống tep-nghi-ngo\.png/ })).toHaveCount(0);

  // Sửa bản nháp cục bộ rồi upload tệp -> nội dung đang gõ phải được giữ nguyên
  await page.locator("#submission-field-solutionTitle").fill("Tiêu đề đang sửa không được mất");
  await page.locator('#section-submission-files input[type="file"]').setInputFiles({
    name: "thuyet-minh-moi.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n"),
  });
  await expect(page.getByTestId("file-upload-success")).toContainText("thuyet-minh-moi.pdf");
  await expect(
    page.getByTestId("submission-file-status-01950000-0000-7000-8000-000000000903"),
  ).toContainText("An toàn");
  await expect(page.locator("#submission-field-solutionTitle")).toHaveValue(
    "Tiêu đề đang sửa không được mất",
  );

  // Thử tải tệp sai định dạng -> báo lỗi client, giữ nguyên bản nháp
  await page.locator('#section-submission-files input[type="file"]').setInputFiles({
    name: "slide.pptx",
    mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    buffer: Buffer.from("PK"),
  });
  await expect(page.getByText("Chưa thể tải tệp lên")).toBeVisible();
  await expect(page.getByText("Xuất tài liệu sang PDF, hoặc dùng đường dẫn")).toBeVisible();
  await expect(page.locator("#submission-field-solutionTitle")).toHaveValue(
    "Tiêu đề đang sửa không được mất",
  );

  // Máy chủ từ chối xóa (409) -> tệp phải còn trong danh sách
  await page.getByRole("button", { name: /Xóa Bao-cao-giai-phap/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Xóa tệp đính kèm" }).click();
  await expect(page.getByText("Hồ sơ vừa đổi trạng thái nên chưa xóa được tệp.")).toBeVisible();
  await expect(
    page.getByTestId("submission-file-item-01950000-0000-7000-8000-000000000901"),
  ).toBeVisible();

  // Kiểm tra trước khi nộp -> chỉ liệt kê tệp INFECTED, không liệt kê tệp vừa tải đã đạt
  await page.getByRole("button", { name: "Kiểm tra trước khi nộp" }).click();
  await expect(page.getByTestId("preflight-non-clean-files")).toContainText("tep-nghi-ngo.png");
  await expect(page.getByTestId("preflight-non-clean-files")).not.toContainText(
    "thuyet-minh-moi.pdf",
  );
  await expect(page.getByRole("button", { name: "Nộp bài chính thức" })).toBeDisabled();

  // Xóa tệp INFECTED thành công -> checklist phải báo kết quả cũ (cần kiểm tra lại)
  await page.getByRole("button", { name: "Xóa tep-nghi-ngo.png" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Xóa tệp đính kèm" }).click();
  await expect(page.getByTestId("file-action-success")).toContainText("tep-nghi-ngo.png");
  await expect(page.getByTestId("preflight-stale-notice")).toContainText(
    "tệp đính kèm đã thay đổi",
  );

  // Desktop WCAG check + viewport check
  await fitsViewport(page);
  await expectNoWcagViolations(page, info);

  // Kiểm tra responsive trên màn hình di động 375px
  await page.setViewportSize({ width: 375, height: 812 });
  await fitsViewport(page);
});

test("DELETE 204 nhưng tải lại API-28 lỗi vẫn gỡ tệp, cập nhật giới hạn 5 tệp, đánh dấu checklist cũ và cho thử lại (T-089)", async ({
  page,
}, info) => {
  await mockCommonAuthenticatedWorkspace(page);

  let serverFiles = Array.from({ length: 5 }, (_, index) => ({
    id: `01950000-0000-7000-8000-00000000091${index + 1}`,
    originalName: index === 4 ? "tep-loi-can-xoa.png" : `tai-lieu-an-toan-${index + 1}.pdf`,
    mimeType: index === 4 ? "image/png" : "application/pdf",
    sizeBytes: 100_000 + index * 1000,
    scanStatus: index === 4 ? "INFECTED" : "CLEAN",
    uploadedById: PREVIEW_USER_ID,
    createdAt: "2026-12-16T10:00:00.000Z",
  }));

  let submissionGetCalls = 0;
  await page.route(
    `**/api/v1/teams/${PREVIEW_TEAM_ID}/rounds/${PREVIEW_ROUND_ID}/submission`,
    async (route) => {
      submissionGetCalls += 1;
      // Lần 1: load ban đầu (5/5 tệp). Lần 2: ngay sau DELETE 204 -> giả lập lỗi 500 tạm thời.
      // Lần 3: người dùng bấm Thử lại -> đồng bộ lại thành công (4/5 tệp).
      if (submissionGetCalls === 2) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            statusCode: 500,
            errorCode: "INTERNAL_ERROR",
            message: "Máy chủ tạm thời không tải được danh sách tệp.",
            hint: "Thử lại sau ít giây.",
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(sampleSubmissionDetail({ files: serverFiles })),
      });
    },
  );

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/versions*`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: [], meta: { page: 1, size: 15, total: 0, totalPages: 1 } }),
    });
  });

  await page.route(
    `**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/files/01950000-0000-7000-8000-000000000915`,
    async (route) => {
      if (route.request().method() === "DELETE") {
        serverFiles = serverFiles.filter((f) => f.id !== "01950000-0000-7000-8000-000000000915");
        await route.fulfill({ status: 204 });
        return;
      }
      await route.fallback();
    },
  );

  await page.route(`**/api/v1/submissions/${PREVIEW_SUBMISSION_ID}/preflight`, async (route) => {
    const hasNonClean = serverFiles.some((f) => f.scanStatus !== "CLEAN");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        passed: !hasNonClean,
        checkedVersion: 2,
        checks: [
          {
            key: "FILE_FORMAT",
            ok: !hasNonClean,
            severity: "BLOCKING",
            message: "Định dạng và kết quả kiểm tra an toàn của tệp đính kèm.",
            hint: "Chờ kiểm tra xong hoặc thay tệp không an toàn bằng PDF khác.",
          },
        ],
        links: [],
      }),
    });
  });

  await page.goto("/design-system/submissions");
  await expect(page.getByRole("heading", { name: "Tệp đính kèm (5/5)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Chọn tệp tải lên" })).toBeDisabled();

  // Chạy preflight ban đầu -> chặn nộp do tep-loi-can-xoa.png
  await page.getByRole("button", { name: "Kiểm tra trước khi nộp" }).click();
  await expect(page.getByTestId("preflight-non-clean-files")).toContainText("tep-loi-can-xoa.png");

  // Xóa tệp lỗi -> DELETE 204, API-28 refresh lỗi 500
  await page.getByRole("button", { name: "Xóa tep-loi-can-xoa.png" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Xóa tệp đính kèm" }).click();

  // Tệp đã xóa phải bị gỡ ngay khỏi danh sách, giới hạn về 4/5 (mở lại nút upload),
  // checklist báo kết quả cũ và không còn liệt kê tệp đã xóa.
  await expect(
    page.getByTestId("submission-file-item-01950000-0000-7000-8000-000000000915"),
  ).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Tệp đính kèm (4/5)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Chọn tệp tải lên" })).toBeEnabled();
  await expect(page.getByTestId("preflight-stale-notice")).toBeVisible();
  await expect(page.getByTestId("preflight-non-clean-files")).toHaveCount(0);

  // Hiện cảnh báo chưa đồng bộ lại được danh sách kèm nút Thử lại
  await expect(page.getByText("Không cập nhật được trạng thái tệp")).toBeVisible();
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByText("Không cập nhật được trạng thái tệp")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Tệp đính kèm (4/5)" })).toBeVisible();
  expect(submissionGetCalls).toBe(3);

  await fitsViewport(page);
  await expectNoWcagViolations(page, info);
});
