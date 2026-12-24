// Kiểm thử nghiệm thu đầu-cuối (E2E) chuỗi đề tài NCKH SC-42..SC-46 trên PostgreSQL thật (T-165):
// - Luồng từ chối/hết hạn lời mời, đơn vị chủ trì trả hồ sơ quay lại GVHD (QT14) và nghiệm thu Không đạt (FAIL)
// - Mobile-first 375 px cho SC-42 và cảnh báo 403 có hướng dẫn cho sinh viên chưa định danh trường trên SC-43
// - Ma trận sai quyền (404) và sai trạng thái / xung đột 409 (onStale) trên SC-42..SC-46.
import { randomUUID } from "node:crypto";

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { createObjectStorage, ObjectStorageError } from "@ud-nexus/object-storage";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

const UNIT_RETURN_REASON =
  "Bổ sung phương án an toàn điện và chống nước IP67 cho tủ cảm biến lắp ngoài trời.";
const FAIL_COMMENT =
  "Số liệu thực địa mới thu thập 5 ngày, sai số 14% chưa đạt mục tiêu dưới 8% trong thuyết minh.";

const main = (page: Page) => page.getByRole("main");
const button = (page: Page, name: string) => main(page).getByRole("button", { name, exact: true });
const dialogButton = (page: Page, name: string) =>
  page.getByRole("dialog").getByRole("button", { name });

async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "trang không cuộn ngang").toBeLessThanOrEqual(0);
}

async function expectAccessible(page: Page, info: TestInfo) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoWcagViolations(page, info);
}

async function captureEvidence(page: Page, info: TestInfo, fileName: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const png = await page.screenshot({ path: info.outputPath(fileName), fullPage: true });
  await info.attach(fileName, { body: png, contentType: "image/png" });
}

function buildMinimalValidPdf(tag: string): Buffer {
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>\nendobj\n",
  ];
  let pdf = `%PDF-1.4\n%\xE2\xE3\xCF\xD3\n% ${tag}\n`;
  const offsets: number[] = [];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

function hasConfiguredObjectStorage(): boolean {
  return Boolean(
    process.env.S3_ACCESS_KEY_ID?.trim() &&
    process.env.S3_SECRET_ACCESS_KEY?.trim() &&
    process.env.S3_BUCKET?.trim(),
  );
}

async function cleanupNamespaceData(db: PrismaClient, namespace: string) {
  const ns = namespace.toLowerCase();
  const [users, universities] = await Promise.all([
    db.user.findMany({
      where: { email: { startsWith: `user.${ns}.` } },
      select: { id: true },
    }),
    db.university.findMany({
      where: { code: { startsWith: `U${ns.toUpperCase()}_` } },
      select: { id: true },
    }),
  ]);
  const userIds = users.map((u) => u.id);
  const uniIds = universities.map((u) => u.id);
  if (userIds.length === 0 && uniIds.length === 0) return;

  const units = await db.organizerUnit.findMany({
    where: {
      OR: [
        ...(uniIds.length > 0 ? [{ universityId: { in: uniIds } }] : []),
        ...(userIds.length > 0 ? [{ contactUserId: { in: userIds } }] : []),
      ],
    },
    select: { id: true },
  });
  const unitIds = units.map((u) => u.id);

  const projects = await db.researchProject.findMany({
    where: {
      OR: [
        ...(userIds.length > 0
          ? [{ leadId: { in: userIds } }, { advisorId: { in: userIds } }]
          : []),
        ...(unitIds.length > 0 ? [{ unitId: { in: unitIds } }] : []),
      ],
    },
    select: { id: true },
  });
  const projectIds = projects.map((p) => p.id);

  if (projectIds.length > 0) {
    const reports = await db.researchReport.findMany({
      where: { projectId: { in: projectIds } },
      select: { objectKey: true },
    });
    if (reports.length > 0 && hasConfiguredObjectStorage()) {
      const storage = createObjectStorage();
      await Promise.all(
        reports.map((report) =>
          storage.delete(report.objectKey).catch((error: unknown) => {
            if (error instanceof ObjectStorageError && error.status === 404) return;
            throw error;
          }),
        ),
      );
    }
    await db.researchAcceptance.deleteMany({
      where: { report: { projectId: { in: projectIds } } },
    });
    await db.researchReport.deleteMany({ where: { projectId: { in: projectIds } } });
    await db.researchDecision.deleteMany({ where: { projectId: { in: projectIds } } });
    await db.researchMember.deleteMany({ where: { projectId: { in: projectIds } } });
    await db.researchCompetitionLink.deleteMany({ where: { projectId: { in: projectIds } } });
    await db.outboxEvent.deleteMany({
      where: { aggregateType: "RESEARCH_PROJECT", aggregateId: { in: projectIds } },
    });
    await db.researchProject.deleteMany({ where: { id: { in: projectIds } } });
  }

  if (unitIds.length > 0 || userIds.length > 0) {
    await db.organizerMember.deleteMany({
      where: {
        OR: [
          ...(unitIds.length > 0 ? [{ organizerUnitId: { in: unitIds } }] : []),
          ...(userIds.length > 0 ? [{ userId: { in: userIds } }] : []),
        ],
      },
    });
  }
  if (unitIds.length > 0) {
    await db.organizerUnit.deleteMany({ where: { id: { in: unitIds } } });
  }

  if (userIds.length > 0) {
    await db.notification.deleteMany({ where: { userId: { in: userIds } } });
    await db.notificationPreference.deleteMany({ where: { userId: { in: userIds } } });
    await db.pushSubscription.deleteMany({ where: { userId: { in: userIds } } });
    await db.consentRecord.deleteMany({ where: { userId: { in: userIds } } });
    await db.authSession.deleteMany({ where: { userId: { in: userIds } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
  }

  if (uniIds.length > 0) {
    await db.emailDomain.deleteMany({ where: { universityId: { in: uniIds } } });
    await db.university.deleteMany({ where: { id: { in: uniIds } } });
  }
}

async function cleanupE2e(contexts: BrowserContext[], db: PrismaClient, namespace: string) {
  try {
    await Promise.allSettled(contexts.map((context) => context.close()));
    await cleanupNamespaceData(db, namespace);
  } finally {
    await db.$disconnect();
  }
}

async function openAsUser(
  db: PrismaClient,
  browser: Browser,
  baseURL: string,
  contexts: BrowserContext[],
  user: { id: string; systemRole: string },
  info: TestInfo,
): Promise<Page> {
  const { token } = await createSession(db, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "Playwright T-165",
    now: new Date(),
  });
  const context = await browser.newContext({
    baseURL,
    ...info.project.use,
  });
  contexts.push(context);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL }]);
  return context.newPage();
}

test("T-165: từ chối/hết hạn lời mời, đơn vị trả hồ sơ quay lại GVHD và nghiệm thu Không đạt", async ({
  browser,
  baseURL,
}, info) => {
  test.skip(
    info.project.name !== "chromium-desktop",
    "Luồng nhiều vai trò chạy trên khung desktop",
  );
  test.setTimeout(120_000);

  const db = createPrismaClient(process.env.DATABASE_URL!);
  const contexts: BrowserContext[] = [];
  const runId = randomUUID().slice(0, 8);
  const namespace = `ra${runId}`;
  const f = createTestFactories(db, { namespace });

  try {
    const [uniDut, uniDue] = [await f.university(), await f.university()];
    const leadUser = await f.user({
      universityId: uniDut.id,
      verificationStatus: "DOMAIN_VERIFIED",
      fullName: `Hoàng Gia Bảo ${runId}`,
    });
    const declinerUser = await f.user({
      universityId: uniDue.id,
      verificationStatus: "DOMAIN_VERIFIED",
      isReadyForTeam: true,
      fullName: `Đỗ Khánh Linh ${runId}`,
    });
    const expirerUser = await f.user({
      universityId: uniDut.id,
      verificationStatus: "DOMAIN_VERIFIED",
      isReadyForTeam: true,
      fullName: `Vũ Quốc Tuấn ${runId}`,
    });
    const advisorUser = await f.user({
      systemRole: "STAFF",
      fullName: `TS. Nguyễn Hải Đăng ${runId}`,
    });
    const officerUser = await f.user({
      systemRole: "STAFF",
      fullName: `ThS. Phan Thanh Tùng ${runId}`,
    });
    const unit = await f.organizerUnit({
      universityId: uniDut.id,
      name: `Khoa Điện tử Viễn thông ${runId}`,
      status: "APPROVED",
    });
    await db.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: officerUser.id, role: "LEAD" },
    });

    const open = (user: { id: string; systemRole: string }) =>
      openAsUser(db, browser, baseURL!, contexts, user, info);

    const title = `Trạm cảnh báo sạt lở liên trường ${runId}`;
    const lead = await open(leadUser);

    // 1. Chủ nhiệm tạo bản nháp trên SC-43 và mời 2 sinh viên
    await lead.goto("/research/new");
    await main(lead).getByRole("textbox", { name: "Tên đề tài" }).fill(title);
    await main(lead)
      .getByRole("textbox", { name: "Tóm tắt" })
      .fill("Giám sát độ ẩm đất và độ nghiêng sườn dốc theo thời gian thực.");
    await button(lead, "Tạo bản nháp").click();

    await expect(main(lead).getByRole("heading", { level: 1, name: title })).toBeVisible();
    const projectId = new URL(lead.url()).pathname.split("/").at(-1)!;

    const membersRegion = main(lead).getByRole("region", { name: "Cộng sự" });
    const inviteSearch = main(lead).getByRole("searchbox", { name: "Tìm sinh viên để mời" });

    await inviteSearch.fill(runId);
    await button(lead, `Mời ${declinerUser.fullName}`).click();
    await expect(main(lead).getByText(`Đã mời ${declinerUser.fullName}.`)).toBeVisible();
    // Chờ reload() cập nhật danh sách cộng sự và remount LookupSearch (key={project.members.length}) về ô trống.
    await expect(membersRegion).toContainText(declinerUser.fullName);
    await expect(inviteSearch).toHaveValue("");

    await inviteSearch.fill(runId);
    await button(lead, `Mời ${expirerUser.fullName}`).click();
    await expect(main(lead).getByText(`Đã mời ${expirerUser.fullName}.`)).toBeVisible();
    await expect(membersRegion).toContainText(expirerUser.fullName);
    await expect(inviteSearch).toHaveValue("");

    // 2. SV1 bấm Từ chối trên SC-42; SV2 để nguyên PENDING
    const decliner = await open(declinerUser);
    await decliner.goto("/research");
    await expect(main(decliner).getByRole("region", { name: "Lời mời của tôi" })).toContainText(
      title,
    );
    await button(decliner, `Từ chối lời mời ${title}`).click();
    await expect(main(decliner).getByText(title)).toHaveCount(0);
    expect((await decliner.goto(`/research/${projectId}`))?.status()).toBe(404);

    const expirer = await open(expirerUser);
    await expirer.goto("/research");
    await expect(main(expirer).getByRole("region", { name: "Lời mời của tôi" })).toContainText(
      title,
    );

    // Chủ nhiệm tải lại SC-43: thấy SV1 Đã từ chối (chưa thể mời lại trong 24h) và SV2 Đang chờ trả lời
    await lead.reload();
    await expect(membersRegion).toContainText("Đã từ chối");
    await expect(membersRegion).toContainText("Đang chờ trả lời");
    await main(lead)
      .getByRole("searchbox", { name: "Tìm sinh viên để mời" })
      .fill(declinerUser.fullName);
    await expect(membersRegion.getByText("Không có sinh viên phù hợp.")).toBeVisible();

    // Giữ SC-42 mở sẵn ở phiên SV2 trước khi chủ nhiệm gửi thuyết minh để kiểm tra xử lý 409 khi lời mời vừa hết hạn
    await expect(main(expirer).getByRole("region", { name: "Lời mời của tôi" })).toContainText(
      title,
    );

    // Chủ nhiệm hoàn thiện thuyết minh & gửi -> lời mời PENDING của SV2 tự thành hết hạn
    for (const [label, value] of [
      ["Câu hỏi nghiên cứu", "Ngưỡng độ ẩm nào kích hoạt cảnh báo sớm hiệu quả nhất?"],
      ["Mục tiêu", "Dự báo trước 30 phút với sai số dưới 8%."],
      ["Phương pháp", "Đặt cảm biến tại 2 điểm sườn đồi thử nghiệm."],
    ] as const) {
      await main(lead).getByRole("textbox", { name: label }).fill(value);
    }
    await main(lead).getByRole("searchbox", { name: "Giảng viên hướng dẫn" }).fill(runId);
    await button(lead, `Chọn ${advisorUser.fullName}`).click();
    await main(lead).getByRole("searchbox", { name: "Đơn vị chủ trì" }).fill(runId);
    await button(lead, `Chọn ${unit.name}`).click();

    await button(lead, "Gửi cho giảng viên hướng dẫn").click();
    await expect(lead.getByRole("dialog")).toContainText(
      "1 lời mời cộng sự chưa trả lời sẽ hết hiệu lực.",
    );
    await dialogButton(lead, "Gửi thuyết minh").click();
    await expect(main(lead).getByText("Chờ giảng viên xác nhận")).toBeVisible();
    await expect(membersRegion).toContainText("Lời mời hết hạn");

    // SC-42: SV2 bấm "Nhận lời" trên trang cũ (chưa reload) -> API-138 trả 409, UI tự làm mới danh sách lời mời và vẫn chặn 404
    const staleRespond = expirer.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/research-projects/${projectId}/invitations/`) &&
        res.request().method() === "PATCH",
    );
    await button(expirer, `Nhận lời mời ${title}`).click();
    expect((await staleRespond).status()).toBe(409);
    await expect(main(expirer).getByRole("alert")).toBeVisible();
    await expect(button(expirer, `Nhận lời mời ${title}`)).toHaveCount(0);
    expect((await expirer.goto(`/research/${projectId}`))?.status()).toBe(404);

    // 4. GVHD xác nhận trên SC-44 -> Cán bộ đơn vị chủ trì mở SC-45 trả về bản nháp
    const advisor = await open(advisorUser);
    await advisor.goto("/research/advisor");
    await expectAccessible(advisor, info);
    await main(advisor).getByRole("link", { name: title }).click();
    await button(advisor, "Xác nhận hướng dẫn").click();
    await expect(main(advisor).getByText("Chờ đơn vị duyệt")).toBeVisible();

    const officer = await open(officerUser);
    await officer.goto("/research/unit");
    await expect(button(officer, "Xét duyệt thuyết minh")).toHaveAttribute("aria-pressed", "true");
    await expectAccessible(officer, info);
    await main(officer).getByRole("link", { name: title }).click();

    await expect(button(officer, "Trả về bản nháp")).toBeDisabled();
    await main(officer).getByRole("textbox", { name: "Lý do trả về" }).fill(UNIT_RETURN_REASON);
    await expectAccessible(officer, info);
    await button(officer, "Trả về bản nháp").click();
    await expect(main(officer).getByText("Đã trả đề tài về bản nháp kèm lý do.")).toBeVisible();

    // 5. Chủ nhiệm thấy "Đơn vị đã trả về bản nháp", sửa và gửi lại -> quay về hàng đợi GVHD (QT14)
    await lead.reload();
    const returnRegion = main(lead).getByRole("region", { name: "Đơn vị đã trả về bản nháp" });
    await expect(returnRegion).toContainText(UNIT_RETURN_REASON);
    await expect(main(lead).getByRole("region", { name: "Lịch sử xét duyệt" })).toContainText(
      "Đơn vị chủ trì trả về bản nháp",
    );
    await expectNoOverflow(lead);
    await expectAccessible(lead, info);
    await captureEvidence(lead, info, "t-165-don-vi-tra-ho-so-1280.png");

    await main(lead)
      .getByRole("textbox", { name: "Phương pháp" })
      .fill("Đặt tủ cảm biến IP67 dùng nguồn pin mặt trời 12V cách ly tại 2 điểm đo.");
    await button(lead, "Gửi cho giảng viên hướng dẫn").click();
    await dialogButton(lead, "Gửi thuyết minh").click();
    await expect(main(lead).getByText("Chờ giảng viên xác nhận")).toBeVisible();

    // QT14: Chưa hiện ở tab chờ duyệt của Đơn vị (SC-45), mà nằm ở tab Chờ xác nhận của GVHD (SC-44)
    await officer.goto("/research/unit");
    await expect(main(officer).getByText("Không có thuyết minh chờ duyệt")).toBeVisible();
    await expect(main(officer).getByRole("link", { name: title })).toHaveCount(0);

    await advisor.goto("/research/advisor");
    await expect(button(advisor, "Chờ xác nhận")).toHaveAttribute("aria-pressed", "true");
    await main(advisor).getByRole("link", { name: title }).click();
    await button(advisor, "Xác nhận hướng dẫn").click();
    await expect(main(advisor).getByText("Chờ đơn vị duyệt")).toBeVisible();

    await officer.goto("/research/unit");
    await main(officer).getByRole("link", { name: title }).click();
    await button(officer, "Phê duyệt thực hiện").click();
    await expect(main(officer).getByText("Đang thực hiện", { exact: true })).toBeVisible();

    // 6. Chủ nhiệm nộp báo cáo thật qua API-142 & kho S3 (SC-46) -> Tải tệp thật qua API-155 -> Đơn vị ghi Không đạt (FAIL)
    const reportPdfBytes = buildMinimalValidPdf(`Bao cao T-165 ${runId}`);
    await lead.goto(`/research/${projectId}/report`);
    await main(lead).getByLabel("Tệp báo cáo tổng kết").setInputFiles({
      name: "bao-cao-tong-ket.pdf",
      mimeType: "application/pdf",
      buffer: reportPdfBytes,
    });
    await main(lead)
      .getByRole("textbox", { name: "Ghi chú" })
      .fill("Báo cáo đợt đo thử nghiệm ngắn ngày");
    const uploadResponse = lead.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/research-projects/${projectId}/report`) &&
        res.request().method() === "POST",
    );
    await button(lead, "Nộp báo cáo tổng kết").click();
    await dialogButton(lead, "Nộp báo cáo").click();
    expect((await uploadResponse).status()).toBe(201);
    await expect(main(lead).getByRole("link", { name: "Tải báo cáo tổng kết" })).toBeVisible();

    await officer.goto("/research/unit");
    await button(officer, "Nghiệm thu").click();
    await main(officer).getByRole("link", { name: title }).click();
    await main(officer).getByRole("link", { name: "Mở báo cáo tổng kết" }).click();
    await expect(officer).toHaveURL(new RegExp(`/research/${projectId}/report$`));
    await expect(main(officer).getByRole("link", { name: "Tải báo cáo tổng kết" })).toBeVisible();

    // Tải tệp báo cáo thật qua API-155 bằng phiên cán bộ đơn vị và đối chiếu header + byte nhị phân
    const downloadedReport = await officer.request.get(
      `/api/v1/research-projects/${projectId}/report`,
    );
    expect(downloadedReport.status()).toBe(200);
    expect(downloadedReport.headers()["content-type"]).toBe("application/pdf");
    expect(downloadedReport.headers()["content-disposition"]).toBe(
      'attachment; filename="bao-cao-tong-ket.pdf"',
    );
    expect(downloadedReport.headers()["x-content-type-options"]).toBe("nosniff");
    expect(Buffer.compare(await downloadedReport.body(), reportPdfBytes)).toBe(0);

    await expect(button(officer, "Ghi kết quả nghiệm thu")).toBeDisabled();
    const failRadio = main(officer).getByRole("radio", { name: "Không đạt", exact: true });
    await failRadio.check();
    await expect(failRadio).toBeChecked();
    await main(officer).getByRole("textbox", { name: "Nhận xét nghiệm thu" }).fill(FAIL_COMMENT);
    await expect(button(officer, "Ghi kết quả nghiệm thu")).toBeEnabled();
    await expectAccessible(officer, info);
    await button(officer, "Ghi kết quả nghiệm thu").click();
    await dialogButton(officer, "Ghi kết luận Không đạt").click();
    await expect(main(officer).getByText("Đã nghiệm thu: Không đạt").first()).toBeVisible();

    // Chủ nhiệm xem SC-46 & SC-43: hiện "Đã nghiệm thu: Không đạt", đạt axe và KHÔNG hiện nút tạo đội thi
    await lead.goto(`/research/${projectId}/report`);
    await expect(main(lead).getByText("Đã nghiệm thu: Không đạt").first()).toBeVisible();
    await expect(main(lead).getByText(FAIL_COMMENT)).toBeVisible();
    await expectNoOverflow(lead);
    await expectAccessible(lead, info);
    await captureEvidence(lead, info, "t-165-nghiem-thu-khong-dat-1280.png");

    await lead.goto(`/research/${projectId}`);
    await expect(main(lead).getByText("Đã nghiệm thu: Không đạt").first()).toBeVisible();
    await expect(main(lead).getByRole("region", { name: "Lịch sử xét duyệt" })).toContainText(
      "Nghiệm thu không đạt",
    );
    await expect(button(lead, "Phát triển thành dự án thi")).toHaveCount(0);
    await expectNoOverflow(lead);
    await expectAccessible(lead, info);

    // Kiểm chứng dọn sạch cả tệp trên kho S3/MinIO thật và bản ghi CSDL theo namespace trước khi kết thúc ca
    const persistedReport = await db.researchReport.findUniqueOrThrow({
      where: { projectId },
      select: { objectKey: true },
    });
    await Promise.allSettled(contexts.splice(0).map((context) => context.close()));
    await cleanupNamespaceData(db, namespace);
    expect(await db.researchProject.findUnique({ where: { id: projectId } })).toBeNull();
    if (hasConfiguredObjectStorage()) {
      await expect(createObjectStorage().get(persistedReport.objectKey)).rejects.toMatchObject({
        status: 404,
      });
    }
  } finally {
    await cleanupE2e(contexts, db, namespace);
  }
});

test("T-165: cảnh báo 403 cho sinh viên chưa định danh trường và danh sách SC-42 chuẩn di động 375 px", async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(90_000);
  const db = createPrismaClient(process.env.DATABASE_URL!);
  const contexts: BrowserContext[] = [];
  const runId = randomUUID().slice(0, 8);
  const namespace = `rm${runId}`;
  const f = createTestFactories(db, { namespace });

  try {
    const uni = await f.university();
    const unverifiedStudent = await f.user({
      systemRole: "STUDENT",
      universityId: null,
      verificationStatus: "UNVERIFIED",
      studentCode: null,
      fullName: `Sinh viên Chưa Xác Minh ${runId}`,
    });
    const verifiedStudent = await f.user({
      systemRole: "STUDENT",
      universityId: uni.id,
      verificationStatus: "DOMAIN_VERIFIED",
      fullName: `Lê Minh Châu ${runId}`,
    });
    const peerLead = await f.user({
      systemRole: "STUDENT",
      universityId: uni.id,
      verificationStatus: "DOMAIN_VERIFIED",
      fullName: `Ngô Tuấn Kiệt ${runId}`,
    });
    const advisor = await f.user({ systemRole: "STAFF", fullName: `TS. Trần Quang ${runId}` });
    const officer = await f.user({ systemRole: "STAFF", fullName: `ThS. Bùi Lan ${runId}` });
    const unit = await f.organizerUnit({
      universityId: uni.id,
      name: `Khoa Hóa ${runId}`,
      status: "APPROVED",
    });

    // 1. Sinh viên chưa xác minh định danh trường gửi form trên /research/new thấy cảnh báo 403 có hướng dẫn
    const unverifiedPage = await openAsUser(
      db,
      browser,
      baseURL!,
      contexts,
      unverifiedStudent,
      info,
    );
    await unverifiedPage.goto("/research/new");
    await main(unverifiedPage)
      .getByRole("textbox", { name: "Tên đề tài" })
      .fill(`Đề tài thử nghiệm ${runId}`);
    await main(unverifiedPage)
      .getByRole("textbox", { name: "Tóm tắt" })
      .fill("Tóm tắt kiểm tra định danh sinh viên.");
    await button(unverifiedPage, "Tạo bản nháp").click();

    const alert = main(unverifiedPage).getByRole("alert");
    await expect(alert).toContainText(
      "Tài khoản email cá nhân phải khai báo Trường thành viên và Mã số sinh viên trước.",
    );
    await expect(alert).toContainText("Cập nhật trong Hồ sơ.");
    await expect(unverifiedPage).toHaveURL(/\/research\/new$/);
    await expectNoOverflow(unverifiedPage);
    // Đưa nút gửi ra khỏi mép thanh điều hướng cố định phía dưới trên khung 375x812 trước khi axe đo vùng bấm.
    await button(unverifiedPage, "Tạo bản nháp").evaluate((element) =>
      element.scrollIntoView({ block: "center" }),
    );
    await expectNoWcagViolations(unverifiedPage, info);

    // 2. SC-42 (/research) với sinh viên đã định danh: lời mời chờ, thẻ kết quả Không đạt, bộ lọc và mobile 375 px
    const closedFailProject = await db.researchProject.create({
      data: {
        leadId: verifiedStudent.id,
        advisorId: advisor.id,
        unitId: unit.id,
        title: `Phân tích vi nhựa cửa sông Hàn ${runId}`,
        summary: "Đo mật độ vi nhựa theo mùa.",
        question: "Mật độ thay đổi thế nào?",
        objective: "Bản đồ phân bố theo 4 điểm đo.",
        method: "Lọc mẫu và quang phổ.",
        status: "CLOSED",
        report: {
          create: {
            objectKey: `research/${runId}/vi-nhua.pdf`,
            submittedBy: verifiedStudent.id,
            acceptance: {
              create: {
                actorId: officer.id,
                outcome: "FAIL",
                comment: FAIL_COMMENT,
              },
            },
          },
        },
      },
    });
    const memberActiveProject = await db.researchProject.create({
      data: {
        leadId: peerLead.id,
        advisorId: advisor.id,
        unitId: unit.id,
        title: `Tối ưu pin mặt trời áp mái giảng đường ${runId}`,
        summary: "Theo dõi hiệu suất theo bụi bẩn.",
        question: "Chu kỳ vệ sinh tối ưu là bao lâu?",
        objective: "Tăng 7% sản lượng điện.",
        method: "Đo song song 2 dãy tấm pin.",
        status: "ACTIVE",
        members: { create: { userId: verifiedStudent.id, status: "ACCEPTED" } },
      },
    });
    const pendingInviteProject = await db.researchProject.create({
      data: {
        leadId: peerLead.id,
        title: `Nhận diện sâu bệnh lá lúa bằng ảnh chụp điện thoại ${runId}`,
        summary: "Mô hình thị giác máy tính gọn nhẹ.",
        members: { create: { userId: verifiedStudent.id, status: "PENDING" } },
      },
    });

    const { token } = await createSession(db, {
      userId: verifiedStudent.id,
      systemRole: verifiedStudent.systemRole,
      userAgent: "Playwright T-165 SC-42",
      now: new Date(),
    });
    await page.context().addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL! }]);

    await page.goto("/research");
    await expect(main(page).getByText(pendingInviteProject.title)).toBeVisible();
    await expect(main(page).getByRole("link", { name: closedFailProject.title })).toBeVisible();
    await expect(main(page).getByRole("link", { name: memberActiveProject.title })).toBeVisible();
    await expect(main(page).getByText("Đã nghiệm thu: Không đạt")).toBeVisible();
    await expectNoOverflow(page);
    await expectAccessible(page, info);

    if (info.project.name === "chromium-mobile") {
      await captureEvidence(page, info, "t-165-tra-cuu-mobile-375.png");
    }

    await main(page).getByRole("combobox", { name: "Vai trò của tôi" }).selectOption("MEMBER");
    await expect(main(page).getByRole("link", { name: memberActiveProject.title })).toBeVisible();
    await expect(main(page).getByRole("link", { name: closedFailProject.title })).toHaveCount(0);

    await main(page).getByRole("combobox", { name: "Vai trò của tôi" }).selectOption("");
    await main(page).getByRole("combobox", { name: "Trạng thái" }).selectOption("CLOSED");
    await expect(main(page).getByRole("link", { name: closedFailProject.title })).toBeVisible();
    await expect(main(page).getByRole("link", { name: memberActiveProject.title })).toHaveCount(0);

    // 3. SC-44 (/research/advisor), SC-45 (/research/unit) và SC-46 (/research/[id]/report) đạt WCAG & không tràn ngang trên cả 375 px, 1024 px và 1280 px
    await db.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: officer.id, role: "LEAD" },
    });
    const awaitingAdvisorForQueue = await db.researchProject.create({
      data: {
        leadId: verifiedStudent.id,
        advisorId: advisor.id,
        unitId: unit.id,
        title: `Giám sát tiếng ồn giao thông quanh trường ${runId}`,
        summary: "Đo mức ồn theo khung giờ cao điểm.",
        question: "Khung giờ nào vượt ngưỡng quy chuẩn?",
        objective: "Lập bản đồ nhiệt tiếng ồn 5 nút giao.",
        method: "Cảm biến âm thanh hiệu chuẩn chuẩn A-weighting.",
        status: "AWAITING_ADVISOR",
      },
    });
    await db.researchDecision.create({
      data: {
        projectId: memberActiveProject.id,
        actorId: advisor.id,
        stage: "ADVISOR",
        approved: true,
      },
    });
    await db.researchDecision.create({
      data: {
        projectId: closedFailProject.id,
        actorId: advisor.id,
        stage: "ADVISOR",
        approved: true,
      },
    });

    await page.goto(`/research/${closedFailProject.id}/report`);
    await expect(main(page).getByText("Đã nghiệm thu: Không đạt").first()).toBeVisible();
    await expectNoOverflow(page);
    await expectAccessible(page, info);

    const advisorQueuePage = await openAsUser(db, browser, baseURL!, contexts, advisor, info);
    await advisorQueuePage.goto("/research/advisor");
    await expect(
      main(advisorQueuePage).getByRole("link", { name: awaitingAdvisorForQueue.title }),
    ).toBeVisible();
    await expectNoOverflow(advisorQueuePage);
    await expectAccessible(advisorQueuePage, info);

    const unitQueuePage = await openAsUser(db, browser, baseURL!, contexts, officer, info);
    await unitQueuePage.goto("/research/unit");
    await button(unitQueuePage, "Tất cả").click();
    await expect(
      main(unitQueuePage).getByRole("link", { name: closedFailProject.title }),
    ).toBeVisible();
    await expectNoOverflow(unitQueuePage);
    await expectAccessible(unitQueuePage, info);
  } finally {
    await cleanupE2e(contexts, db, namespace);
  }
});

test("T-165: chặn sai quyền (404) trên SC-42..SC-46 cho khách, tài khoản bị khóa, STAFF, người chờ mời, GVHD/đơn vị chưa tới lượt và cán bộ bị thu hồi", async ({
  browser,
  baseURL,
}, info) => {
  test.skip(info.project.name !== "chromium-desktop", "Ma trận quyền HTTP chạy một lượt");
  test.setTimeout(90_000);

  const db = createPrismaClient(process.env.DATABASE_URL!);
  const contexts: BrowserContext[] = [];
  const runId = randomUUID().slice(0, 8);
  const namespace = `rp${runId}`;
  const f = createTestFactories(db, { namespace });

  try {
    const uni = await f.university();
    const lead = await f.user({
      universityId: uni.id,
      verificationStatus: "DOMAIN_VERIFIED",
    });
    const pendingInvitee = await f.user({
      universityId: uni.id,
      verificationStatus: "DOMAIN_VERIFIED",
      isReadyForTeam: true,
    });
    const earlyAdvisor = await f.user({ systemRole: "STAFF" });
    const submittedAdvisor = await f.user({ systemRole: "STAFF" });
    const earlyUnit = await f.organizerUnit({ universityId: uni.id, status: "APPROVED" });
    const activeUnit = await f.organizerUnit({ universityId: uni.id, status: "APPROVED" });
    const earlyOfficer = await f.user({ systemRole: "STAFF" });
    const revokedOfficer = await f.user({ systemRole: "STAFF" });
    const suspendedOfficer = await f.user({ systemRole: "STAFF", accountStatus: "SUSPENDED" });

    await db.organizerMember.createMany({
      data: [
        { organizerUnitId: earlyUnit.id, userId: earlyOfficer.id, role: "LEAD" },
        {
          organizerUnitId: activeUnit.id,
          userId: revokedOfficer.id,
          role: "LEAD",
          revokedAt: new Date(),
        },
        { organizerUnitId: activeUnit.id, userId: suspendedOfficer.id, role: "LEAD" },
      ],
    });

    // Bản nháp chưa từng gửi: GVHD và người được mời PENDING chưa có quyền
    const draftProject = await db.researchProject.create({
      data: {
        leadId: lead.id,
        advisorId: earlyAdvisor.id,
        unitId: earlyUnit.id,
        title: `Đề tài bản nháp chưa gửi ${runId}`,
        summary: "Tóm tắt",
        members: { create: { userId: pendingInvitee.id, status: "PENDING" } },
      },
    });

    // Đề tài mới gửi GVHD, chưa từng được GVHD đồng ý: cán bộ đơn vị chưa tới lượt
    const awaitingAdvisorProject = await db.researchProject.create({
      data: {
        leadId: lead.id,
        advisorId: submittedAdvisor.id,
        unitId: earlyUnit.id,
        title: `Đề tài chờ GVHD ${runId}`,
        summary: "Tóm tắt",
        question: "Câu hỏi?",
        objective: "Mục tiêu",
        method: "Phương pháp",
        status: "AWAITING_ADVISOR",
      },
    });

    // Đề tài đã qua GVHD đồng ý: kiểm cán bộ bị thu hồi và tài khoản bị khóa
    const activeProject = await db.researchProject.create({
      data: {
        leadId: lead.id,
        advisorId: submittedAdvisor.id,
        unitId: activeUnit.id,
        title: `Đề tài đang thực hiện ${runId}`,
        summary: "Tóm tắt",
        question: "Câu hỏi?",
        objective: "Mục tiêu",
        method: "Phương pháp",
        status: "ACTIVE",
        decisions: {
          create: { actorId: submittedAdvisor.id, stage: "ADVISOR", approved: true },
        },
      },
    });

    const expectAllNotFound = async (page: Page, paths: readonly string[]) => {
      for (const path of paths) {
        const response = await page.goto(path);
        expect(response?.status(), `đường dẫn ${path} phải trả 404`).toBe(404);
      }
    };

    // Mọi STAFF mở được hàng đợi hướng dẫn (ADR-57), nhưng không thấy hồ sơ chưa gửi cho mình.
    const expectEmptyAdvisorQueue = async (page: Page) => {
      expect((await page.goto("/research/advisor"))?.status()).toBe(200);
      await expect(main(page).getByText("Không có đề tài chờ xác nhận")).toBeVisible();
      await expect(main(page).getByText(runId)).toHaveCount(0);
    };

    // 1. Khách chưa đăng nhập
    const guestContext = await browser.newContext({ baseURL: baseURL! });
    contexts.push(guestContext);
    const guestPage = await guestContext.newPage();
    await expectAllNotFound(guestPage, [
      "/research",
      "/research/new",
      `/research/${draftProject.id}`,
      `/research/${draftProject.id}/report`,
      "/research/advisor",
      "/research/unit",
    ]);

    // 2. Tài khoản bị khóa (SUSPENDED)
    const suspendedPage = await openAsUser(db, browser, baseURL!, contexts, suspendedOfficer, info);
    await expectAllNotFound(suspendedPage, [
      "/research",
      "/research/new",
      `/research/${activeProject.id}`,
      `/research/${activeProject.id}/report`,
      "/research/advisor",
      "/research/unit",
    ]);

    // 3. Tài khoản STAFF mở /research/new nhận 404
    const staffPage = await openAsUser(db, browser, baseURL!, contexts, submittedAdvisor, info);
    expect((await staffPage.goto("/research/new"))?.status()).toBe(404);

    // 4. Người được mời đang PENDING
    const pendingPage = await openAsUser(db, browser, baseURL!, contexts, pendingInvitee, info);
    await expectAllNotFound(pendingPage, [
      `/research/${draftProject.id}`,
      `/research/${draftProject.id}/report`,
      "/research/advisor",
      "/research/unit",
    ]);

    // 5. GVHD khi bản nháp chưa từng gửi
    const earlyAdvisorPage = await openAsUser(db, browser, baseURL!, contexts, earlyAdvisor, info);
    await expectAllNotFound(earlyAdvisorPage, [
      `/research/${draftProject.id}`,
      `/research/${draftProject.id}/report`,
      "/research/unit",
    ]);
    await expectEmptyAdvisorQueue(earlyAdvisorPage);

    // 6. Cán bộ đơn vị khi GVHD chưa từng đồng ý
    const earlyOfficerPage = await openAsUser(db, browser, baseURL!, contexts, earlyOfficer, info);
    await expectAllNotFound(earlyOfficerPage, [
      `/research/${awaitingAdvisorProject.id}`,
      `/research/${awaitingAdvisorProject.id}/report`,
      "/research/unit",
    ]);
    await expectEmptyAdvisorQueue(earlyOfficerPage);

    // 7. Cán bộ đơn vị đã bị thu hồi (revokedAt != null)
    const revokedOfficerPage = await openAsUser(
      db,
      browser,
      baseURL!,
      contexts,
      revokedOfficer,
      info,
    );
    await expectAllNotFound(revokedOfficerPage, [
      `/research/${activeProject.id}`,
      `/research/${activeProject.id}/report`,
      "/research/unit",
    ]);
    await expectEmptyAdvisorQueue(revokedOfficerPage);
  } finally {
    await cleanupE2e(contexts, db, namespace);
  }
});

test("T-165: SC-46 ẩn biểu mẫu nộp báo cáo khi sai trạng thái và UI tự tải lại khi gặp xung đột 409 (onStale)", async ({
  browser,
  baseURL,
}, info) => {
  test.setTimeout(90_000);

  const db = createPrismaClient(process.env.DATABASE_URL!);
  const contexts: BrowserContext[] = [];
  const runId = randomUUID().slice(0, 8);
  const namespace = `rs${runId}`;
  const f = createTestFactories(db, { namespace });

  try {
    const uni = await f.university();
    const leadUser = await f.user({
      universityId: uni.id,
      verificationStatus: "DOMAIN_VERIFIED",
    });
    const advisorUser = await f.user({
      systemRole: "STAFF",
      fullName: `TS. Lý Hoàng Nam ${runId}`,
    });
    const unit = await f.organizerUnit({
      universityId: uni.id,
      name: `Khoa Cơ khí ${runId}`,
      status: "APPROVED",
    });

    const project = await db.researchProject.create({
      data: {
        leadId: leadUser.id,
        advisorId: advisorUser.id,
        unitId: unit.id,
        title: `Tối ưu cánh tuabin gió trục đứng ${runId}`,
        summary: "Mô phỏng khí động học.",
        question: "Góc đặt cánh nào cho mô-men khởi động tốt nhất?",
        objective: "Giảm tốc độ gió khởi động xuống 2.2 m/s.",
        method: "Thử nghiệm hầm gió.",
        status: "DRAFT",
      },
    });

    const lead = await openAsUser(db, browser, baseURL!, contexts, leadUser, info);
    const advisor = await openAsUser(db, browser, baseURL!, contexts, advisorUser, info);

    // 1. Mở SC-46 khi đề tài còn DRAFT: không hiện ô chọn tệp hay nút nộp báo cáo
    await lead.goto(`/research/${project.id}/report`);
    await expect(
      main(lead).getByText(
        "Chủ nhiệm nộp báo cáo tổng kết khi đề tài đang thực hiện. Hiện tại: bản nháp.",
      ),
    ).toBeVisible();
    await expect(main(lead).getByLabel("Tệp báo cáo tổng kết")).toHaveCount(0);
    await expect(button(lead, "Nộp báo cáo tổng kết")).toHaveCount(0);
    await expectAccessible(lead, info);

    // 2. Chuyển sang AWAITING_ADVISOR và mở sẵn màn hình duyệt của GVHD
    await db.researchProject.update({
      where: { id: project.id },
      data: { status: "AWAITING_ADVISOR" },
    });
    await advisor.goto(`/research/${project.id}`);
    await expect(button(advisor, "Xác nhận hướng dẫn")).toBeVisible();

    // CSDL đổi trạng thái sang AWAITING_UNIT trước khi GVHD bấm nút (mô phỏng phiên khác đã xử lý)
    await db.researchDecision.create({
      data: { projectId: project.id, actorId: advisorUser.id, stage: "ADVISOR", approved: true },
    });
    await db.researchProject.update({
      where: { id: project.id },
      data: { status: "AWAITING_UNIT" },
    });

    // Mở SC-46 khi đề tài đang AWAITING_UNIT: vẫn ẩn form nộp báo cáo, giải thích rõ trạng thái
    await lead.goto(`/research/${project.id}/report`);
    await expect(
      main(lead).getByText(
        "Chủ nhiệm nộp báo cáo tổng kết khi đề tài đang thực hiện. Hiện tại: chờ đơn vị duyệt.",
      ),
    ).toBeVisible();
    await expect(main(lead).getByLabel("Tệp báo cáo tổng kết")).toHaveCount(0);
    await expect(button(lead, "Nộp báo cáo tổng kết")).toHaveCount(0);
    await expectAccessible(lead, info);

    // 3. GVHD bấm "Xác nhận hướng dẫn" trên màn hình cũ -> API trả 409 -> onStale tự tải lại trạng thái mới
    const conflictResponse = advisor.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/research-projects/${project.id}/advisor-decision`) &&
        res.request().method() === "POST",
    );
    await button(advisor, "Xác nhận hướng dẫn").click();
    expect((await conflictResponse).status()).toBe(409);

    await expect(main(advisor).getByText("Chờ đơn vị duyệt")).toBeVisible();
    await expect(main(advisor).getByRole("region", { name: "Đang chờ xét duyệt" })).toContainText(
      unit.name,
    );
    await expect(button(advisor, "Xác nhận hướng dẫn")).toHaveCount(0);
    await expectAccessible(advisor, info);
  } finally {
    await cleanupE2e(contexts, db, namespace);
  }
});
