// Kiểm thử nghiệm thu tích hợp toàn chuỗi đề tài NCKH R01–R08 trên PostgreSQL thật (T-165):
// - 16 endpoint: API-135..API-145, API-148, API-149, API-155..API-157
// - Quy tắc nghiệp vụ: QT13, QT14, QT15 (07-hop-dong-phan-quyen-nckh.md, NCKH-TC-01..NCKH-TC-12)
// - 4 trụ cột: luồng đầy đủ & trả hồ sơ kép (PASS/FAIL), sai quyền, sai trạng thái, đầu vào & song song.
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { ObjectStorageError, type ObjectStorage } from "@ud-nexus/object-storage";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { defaultResearchDeps, type ResearchDeps, type ResearchReportDeps } from "./deps";
import { createDraftRoute, updateDraftRoute } from "./handlers";
import {
  inviteResearchCollaboratorRoute,
  listMyResearchInvitationsRoute,
  listResearchCandidatesRoute,
  respondResearchInvitationRoute,
} from "./invitations";
import { listResearchAdvisorsRoute, listResearchUnitsRoute } from "./lookups";
import { downloadReportRoute, getResearchProjectRoute, listResearchProjectsRoute } from "./read";
import type { ResearchProjectDetail, ResearchProjectListItem } from "./read-endpoints";
import { recordAcceptanceRoute, submitReportRoute } from "./report";
import { unitDecisionRoute } from "./unit-decision";
import { advisorDecisionRoute, submitResearchProjectRoute } from "./workflow";

const HOUR_MS = 3_600_000;
const BASE_URL = "http://localhost/api/v1/research-projects";
const MY_INVITES_URL = "http://localhost/api/v1/me/research-invitations";
const PDF_CONTENT = "%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF";

let db: IsolatedTestDatabase;
let factory: TestFactories;
let currentNow = new Date();
const storedObjects = new Map<string, { bytes: Uint8Array; contentType: string }>();

const memoryStorage: ObjectStorage = {
  put(key, bytes, contentType) {
    storedObjects.set(key, { bytes: new Uint8Array(bytes), contentType });
    return Promise.resolve();
  },
  get(key) {
    const found = storedObjects.get(key);
    if (!found) return Promise.reject(new ObjectStorageError(404));
    return Promise.resolve(new Response(Buffer.from(found.bytes)).body!);
  },
  delete(key) {
    storedObjects.delete(key);
    return Promise.resolve();
  },
};

const deps: ResearchDeps = {
  ...defaultResearchDeps,
  prisma: () => db.prisma,
  now: () => currentNow,
  reinviteCooldownMs: 24 * HOUR_MS,
};

const reportDeps: ResearchReportDeps = {
  ...deps,
  storage: () => memoryStorage,
};

const routes = {
  createDraft: createDraftRoute(deps),
  updateDraft: updateDraftRoute(deps),
  invite: inviteResearchCollaboratorRoute(deps),
  respondInvite: respondResearchInvitationRoute(deps),
  submit: submitResearchProjectRoute(deps),
  advisorDecision: advisorDecisionRoute(deps),
  unitDecision: unitDecisionRoute(deps),
  submitReport: submitReportRoute(reportDeps),
  recordAcceptance: recordAcceptanceRoute(deps),
  listProjects: listResearchProjectsRoute(deps),
  getProject: getResearchProjectRoute(deps),
  listCandidates: listResearchCandidatesRoute(deps),
  listMyInvitations: listMyResearchInvitationsRoute(deps),
  downloadReport: downloadReportRoute(reportDeps),
  listUnits: listResearchUnitsRoute(deps),
  listAdvisors: listResearchAdvisorsRoute(deps),
};

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t165");
  factory = createTestFactories(db.prisma);
});

beforeEach(async () => {
  currentNow = new Date("2026-12-23T02:00:00.000Z");
  storedObjects.clear();
  await db.reset();
});

afterAll(async () => {
  await db?.drop();
});

type HeaderMap = Record<string, string>;
type SessionUser = { id: string; systemRole: string };

interface ErrorBody {
  statusCode: number;
  errorCode: string;
  message: string;
  hint: string;
  correlationId: string;
  details?: {
    availableAt?: string;
    fields?: { location: string; field: string; message: string }[];
  };
}

async function login(user: SessionUser): Promise<HeaderMap> {
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t165-acceptance",
    now: currentNow,
  });
  return {
    cookie: `${SESSION_COOKIE}=${token}`,
    [CSRF_HEADER]: deriveCsrfToken(token),
  };
}

function cookieOnly(headers: HeaderMap): HeaderMap {
  return { cookie: headers.cookie! };
}

function makePdfFile(name = "bao-cao-tong-ket.pdf") {
  return new File([PDF_CONTENT], name, { type: "application/pdf" });
}

const idContext = (id: string) => ({ params: Promise.resolve({ id }) });
const inviteContext = (id: string, inviteId: string) => ({
  params: Promise.resolve({ id, inviteId }),
});
const emptyContext = () => ({ params: Promise.resolve({}) });

function callCreateDraft(headers: HeaderMap, body: unknown) {
  return routes.createDraft(
    new Request(BASE_URL, { method: "POST", headers, body: JSON.stringify(body) }),
  );
}

function callUpdateDraft(headers: HeaderMap, id: string, body: unknown) {
  return routes.updateDraft(
    new Request(`${BASE_URL}/${id}`, { method: "PATCH", headers, body: JSON.stringify(body) }),
    idContext(id),
  );
}

function callInvite(headers: HeaderMap, id: string, body: unknown) {
  return routes.invite(
    new Request(`${BASE_URL}/${id}/invitations`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    idContext(id),
  );
}

function callRespondInvite(headers: HeaderMap, id: string, inviteId: string, body: unknown) {
  return routes.respondInvite(
    new Request(`${BASE_URL}/${id}/invitations/${inviteId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify(body),
    }),
    inviteContext(id, inviteId),
  );
}

function callSubmit(headers: HeaderMap, id: string) {
  return routes.submit(
    new Request(`${BASE_URL}/${id}/submit`, { method: "POST", headers }),
    idContext(id),
  );
}

function callAdvisorDecision(headers: HeaderMap, id: string, body: unknown) {
  return routes.advisorDecision(
    new Request(`${BASE_URL}/${id}/advisor-decision`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    idContext(id),
  );
}

function callUnitDecision(headers: HeaderMap, id: string, body: unknown) {
  return routes.unitDecision(
    new Request(`${BASE_URL}/${id}/unit-decision`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    idContext(id),
  );
}

function callSubmitReport(
  headers: HeaderMap,
  id: string,
  fields: readonly (readonly [string, string | File])[] = [["file", makePdfFile()]],
) {
  const form = new FormData();
  for (const [key, value] of fields) {
    form.append(key, value);
  }
  return routes.submitReport(
    new Request(`${BASE_URL}/${id}/report`, { method: "POST", headers, body: form }),
    idContext(id),
  );
}

function callRecordAcceptance(headers: HeaderMap, id: string, body: unknown) {
  return routes.recordAcceptance(
    new Request(`${BASE_URL}/${id}/acceptance`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    idContext(id),
  );
}

function callListProjects(headers: HeaderMap, query = "") {
  return routes.listProjects(new Request(`${BASE_URL}${query}`, { headers }), emptyContext());
}

function callGetProject(headers: HeaderMap, id: string) {
  return routes.getProject(new Request(`${BASE_URL}/${id}`, { headers }), idContext(id));
}

function callListCandidates(headers: HeaderMap, id: string, query = "") {
  return routes.listCandidates(
    new Request(`${BASE_URL}/${id}/candidates${query}`, { headers }),
    idContext(id),
  );
}

function callListMyInvitations(headers: HeaderMap, query = "") {
  return routes.listMyInvitations(
    new Request(`${MY_INVITES_URL}${query}`, { headers }),
    emptyContext(),
  );
}

function callDownloadReport(headers: HeaderMap, id: string) {
  return routes.downloadReport(new Request(`${BASE_URL}/${id}/report`, { headers }), idContext(id));
}

function callListUnits(headers: HeaderMap, query = "") {
  return routes.listUnits(new Request(`${BASE_URL}/units${query}`, { headers }), emptyContext());
}

function callListAdvisors(headers: HeaderMap, query = "") {
  return routes.listAdvisors(
    new Request(`${BASE_URL}/advisors${query}`, { headers }),
    emptyContext(),
  );
}

async function expectError(
  response: Response,
  status: number,
  errorCode: string,
): Promise<ErrorBody> {
  const body = (await response.json()) as ErrorBody;
  expect({ status: response.status, errorCode: body.errorCode }).toEqual({ status, errorCode });
  expect(body.statusCode).toBe(status);
  expect(body.hint).toMatch(/\S/);
  expect(body.correlationId).toBe(response.headers.get("x-correlation-id"));
  return body;
}

let studentSeq = 1;
async function createVerifiedStudent(options: {
  universityId: string;
  fullName?: string;
  isReadyForTeam?: boolean;
}) {
  const code = `10226${String(studentSeq++).padStart(4, "0")}`;
  return factory.user({
    systemRole: "STUDENT",
    universityId: options.universityId,
    verificationStatus: "DOMAIN_VERIFIED",
    studentCode: code,
    isReadyForTeam: options.isReadyForTeam ?? false,
    ...(options.fullName !== undefined ? { fullName: options.fullName } : {}),
  });
}

async function createUnitOfficer(
  organizerUnitId: string,
  role: "LEAD" | "COLLABORATOR" = "LEAD",
  revokedAt: Date | null = null,
) {
  const officer = await factory.user({ systemRole: "STAFF" });
  await db.prisma.organizerMember.create({
    data: { organizerUnitId, userId: officer.id, role, revokedAt },
  });
  return officer;
}

describe("T-165 · Luồng nghiệm thu đầy đủ, trả hồ sơ kép & kết luận PASS/FAIL (R01–R08, QT13–QT15)", () => {
  it("đi trọn 16 endpoint từ tra cứu → tạo nháp → mời liên trường → trả hồ sơ GVHD & đơn vị → nộp báo cáo → tải tệp → nghiệm thu PASS", async () => {
    const [uniDut, uniDue] = [await factory.university(), await factory.university()];
    const lead = await createVerifiedStudent({
      universityId: uniDut.id,
      fullName: "Nguyễn Minh Khoa",
    });
    const memberAccept = await createVerifiedStudent({
      universityId: uniDue.id,
      fullName: "Trần Bảo Ngọc",
      isReadyForTeam: true,
    });
    const memberDecline = await createVerifiedStudent({
      universityId: uniDue.id,
      fullName: "Lê Quốc Huy",
      isReadyForTeam: true,
    });
    const memberExpire = await createVerifiedStudent({
      universityId: uniDut.id,
      fullName: "Phạm Thảo Vy",
      isReadyForTeam: true,
    });
    const notReadyStudent = await createVerifiedStudent({
      universityId: uniDue.id,
      fullName: "Đặng Ẩn Danh",
      isReadyForTeam: false,
    });

    const advisor = await factory.user({
      systemRole: "STAFF",
      universityId: uniDut.id,
      fullName: "PGS.TS. Võ Thành Nam",
      email: "vtnam.secret@dut.udn.vn",
    });
    const suspendedStaff = await factory.user({
      systemRole: "STAFF",
      accountStatus: "SUSPENDED",
      fullName: "Giảng viên Tạm Khóa",
    });

    const approvedUnit = await factory.organizerUnit({
      universityId: uniDut.id,
      name: "Khoa Công nghệ Thông tin ĐHBK",
      status: "APPROVED",
    });
    const pendingUnit = await factory.organizerUnit({
      universityId: uniDut.id,
      name: "Câu lạc bộ Chưa Duyệt",
      status: "PENDING",
    });
    const rejectedUnit = await factory.organizerUnit({
      universityId: uniDut.id,
      name: "Trung tâm Đã Từ Chối",
      status: "REJECTED",
      reviewNote: "Không đủ hồ sơ",
    });
    const officerLead = await createUnitOfficer(approvedUnit.id, "LEAD");
    const officerCollab = await createUnitOfficer(approvedUnit.id, "COLLABORATOR");

    let [
      leadHeaders,
      acceptHeaders,
      declineHeaders,
      expireHeaders,
      advisorHeaders,
      officerLeadHeaders,
      officerCollabHeaders,
    ] = await Promise.all([
      login(lead),
      login(memberAccept),
      login(memberDecline),
      login(memberExpire),
      login(advisor),
      login(officerLead),
      login(officerCollab),
    ]);

    const setClock = async (next: Date) => {
      currentNow = next;
      [
        leadHeaders,
        acceptHeaders,
        declineHeaders,
        expireHeaders,
        advisorHeaders,
        officerLeadHeaders,
        officerCollabHeaders,
      ] = await Promise.all([
        login(lead),
        login(memberAccept),
        login(memberDecline),
        login(memberExpire),
        login(advisor),
        login(officerLead),
        login(officerCollab),
      ]);
    };

    const advanceClock = (ms: number) => setClock(new Date(currentNow.getTime() + ms));

    // 1. API-156 & API-157: chỉ trả đơn vị APPROVED và giảng viên STAFF + ACTIVE, không lộ email/PII
    const unitsRes = await callListUnits(leadHeaders, "?keyword=Khoa");
    expect(unitsRes.status).toBe(200);
    const unitsBody = (await unitsRes.json()) as { data: { unitId: string; name: string }[] };
    expect(unitsBody.data.map((u) => u.unitId)).toEqual([approvedUnit.id]);
    const allUnitsBody = (await (await callListUnits(leadHeaders)).json()) as {
      data: { unitId: string }[];
    };
    expect(allUnitsBody.data.map((u) => u.unitId)).not.toContain(pendingUnit.id);
    expect(allUnitsBody.data.map((u) => u.unitId)).not.toContain(rejectedUnit.id);

    const advisorsRes = await callListAdvisors(leadHeaders);
    expect(advisorsRes.status).toBe(200);
    const advisorsRaw = await advisorsRes.text();
    expect(advisorsRaw).not.toContain("@");
    expect(advisorsRaw).not.toContain(advisor.email);
    const advisorsBody = JSON.parse(advisorsRaw) as {
      data: { userId: string; displayName: string }[];
    };
    expect(advisorsBody.data.map((a) => a.userId)).toContain(advisor.id);
    expect(advisorsBody.data.map((a) => a.userId)).not.toContain(suspendedStaff.id);
    expect(advisorsBody.data.map((a) => a.userId)).not.toContain(lead.id);

    // 2. API-135: lập thuyết minh nháp
    const createRes = await callCreateDraft(leadHeaders, {
      title: "Hệ thống cảnh báo ngập lụt liên trường ĐHĐN",
      summary: "Kết hợp cảm biến IoT chi phí thấp và mô hình dự báo thủy văn.",
    });
    expect(createRes.status).toBe(201);
    const { id: projectId, status: initialStatus } = (await createRes.json()) as {
      id: string;
      status: string;
    };
    expect(initialStatus).toBe("DRAFT");

    // 3. API-136: điền thuyết minh nháp và chọn sẵn GVHD + Đơn vị chủ trì
    const patchRes = await callUpdateDraft(leadHeaders, projectId, {
      question: "Mạng cảm biến phân tán dự báo sớm mực nước ngập trước bao lâu?",
      objective: "Đạt cảnh báo sớm 45 phút với sai số dưới 8%.",
      method: "Đối chiếu chuỗi thời gian với 3 trạm chuẩn tại Đà Nẵng.",
      advisorId: advisor.id,
      unitId: approvedUnit.id,
    });
    expect(patchRes.status).toBe(200);

    // NCKH-TC-06: Khi bản nháp chưa từng gửi, GVHD và cán bộ đơn vị đều chưa được thấy hồ sơ
    await expectError(await callGetProject(advisorHeaders, projectId), 404, "NOT_FOUND");
    await expectError(await callGetProject(officerLeadHeaders, projectId), 404, "NOT_FOUND");
    expect(
      ((await (await callListProjects(advisorHeaders)).json()) as { data: unknown[] }).data,
    ).toEqual([]);
    expect(
      ((await (await callListProjects(officerLeadHeaders)).json()) as { data: unknown[] }).data,
    ).toEqual([]);

    // 4. API-148: tìm ứng viên cộng sự liên trường (chỉ sinh viên bật sẵn sàng ghép đội, không lộ email/MSSV)
    const candidatesRes = await callListCandidates(leadHeaders, projectId);
    expect(candidatesRes.status).toBe(200);
    const candidatesRaw = await candidatesRes.text();
    expect(candidatesRaw).not.toMatch(/@|10226/);
    const candidatesBody = JSON.parse(candidatesRaw) as { data: { userId: string }[] };
    expect(candidatesBody.data.map((c) => c.userId)).toEqual(
      expect.arrayContaining([memberAccept.id, memberDecline.id, memberExpire.id]),
    );
    expect(candidatesBody.data.map((c) => c.userId)).not.toContain(lead.id);
    expect(candidatesBody.data.map((c) => c.userId)).not.toContain(notReadyStudent.id);

    // 5. API-137, API-149, API-138: mời 3 sinh viên (1 nhận, 1 từ chối, 1 giữ PENDING)
    const inviteAccept = (await (
      await callInvite(leadHeaders, projectId, { userId: memberAccept.id })
    ).json()) as { inviteId: string; status: string };
    const inviteDecline = (await (
      await callInvite(leadHeaders, projectId, { userId: memberDecline.id })
    ).json()) as { inviteId: string; status: string };
    const inviteExpire = (await (
      await callInvite(leadHeaders, projectId, { userId: memberExpire.id })
    ).json()) as { inviteId: string; status: string };
    expect([inviteAccept.status, inviteDecline.status, inviteExpire.status]).toEqual([
      "PENDING",
      "PENDING",
      "PENDING",
    ]);

    // NCKH-TC-02: Người đang PENDING thấy lời mời ở API-149 nhưng chưa đọc được API-145
    const pendingList = (await (await callListMyInvitations(acceptHeaders)).json()) as {
      data: { inviteId: string; projectId: string; projectTitle: string; inviterName: string }[];
    };
    expect(pendingList.data).toMatchObject([
      {
        inviteId: inviteAccept.inviteId,
        projectId,
        projectTitle: "Hệ thống cảnh báo ngập lụt liên trường ĐHĐN",
        inviterName: lead.fullName,
      },
    ]);
    await expectError(await callGetProject(acceptHeaders, projectId), 404, "NOT_FOUND");

    // Member A nhận lời -> đọc được API-145
    const acceptRes = await callRespondInvite(acceptHeaders, projectId, inviteAccept.inviteId, {
      accept: true,
    });
    expect(acceptRes.status).toBe(200);
    expect(await acceptRes.json()).toEqual({ status: "ACCEPTED" });
    expect((await callGetProject(acceptHeaders, projectId)).status).toBe(200);

    // Member B từ chối -> NCKH-TC-04: lấy mốc updatedAt thực tế trong CSDL để kiểm sát biên 24 giờ
    const declineRes = await callRespondInvite(declineHeaders, projectId, inviteDecline.inviteId, {
      accept: false,
    });
    expect(declineRes.status).toBe(200);
    expect(await declineRes.json()).toEqual({ status: "DECLINED" });
    const declinedRow = await db.prisma.researchMember.findUniqueOrThrow({
      where: { id: inviteDecline.inviteId },
    });
    const declineAvailableAt = new Date(declinedRow.updatedAt.getTime() + 24 * HOUR_MS);

    await advanceClock(HOUR_MS);
    const earlyReinvite = await expectError(
      await callInvite(leadHeaders, projectId, { userId: memberDecline.id }),
      409,
      "CONFLICT",
    );
    expect(earlyReinvite.details?.availableAt).toBe(declineAvailableAt.toISOString());
    const candidatesAfter1h = (await (await callListCandidates(leadHeaders, projectId)).json()) as {
      data: { userId: string }[];
    };
    expect(candidatesAfter1h.data.map((c) => c.userId)).toEqual([]);

    // 6. API-139: gửi thuyết minh -> lời mời PENDING của Member C thành EXPIRED + ghi Outbox (NCKH-TC-05)
    const submit1 = await callSubmit(leadHeaders, projectId);
    expect(submit1.status).toBe(200);
    expect(await submit1.json()).toEqual({
      status: "AWAITING_ADVISOR",
      expiredInvitations: 1,
    });
    const expiredRow = await db.prisma.researchMember.findUniqueOrThrow({
      where: { id: inviteExpire.inviteId },
    });
    expect(expiredRow.status).toBe("EXPIRED");
    const expireAvailableAt = new Date(expiredRow.updatedAt.getTime() + 24 * HOUR_MS);
    expect(
      await db.prisma.outboxEvent.count({
        where: {
          aggregateType: "RESEARCH_PROJECT",
          aggregateId: projectId,
          payload: { path: ["type"], equals: "RESEARCH_INVITATION_EXPIRED" },
        },
      }),
    ).toBe(1);
    expect(
      ((await (await callListMyInvitations(expireHeaders)).json()) as { data: unknown[] }).data,
    ).toEqual([]);
    await expectError(
      await callRespondInvite(expireHeaders, projectId, inviteExpire.inviteId, { accept: true }),
      409,
      "CONFLICT",
    );

    // GVHD đã tới lượt xem; cán bộ đơn vị vẫn chưa tới lượt (NCKH-TC-06, NCKH-TC-08)
    expect((await callGetProject(advisorHeaders, projectId)).status).toBe(200);
    await expectError(await callGetProject(officerLeadHeaders, projectId), 404, "NOT_FOUND");
    await expectError(
      await callUnitDecision(officerLeadHeaders, projectId, { approve: true }),
      404,
      "NOT_FOUND",
    );

    // 7. API-140: GVHD trả về bản nháp kèm lý do -> mời lại được sau 24 giờ (NCKH-TC-04)
    await advanceClock(HOUR_MS);
    const advisorReturn = await callAdvisorDecision(advisorHeaders, projectId, {
      accept: false,
      reason: "  Làm rõ quy trình hiệu chuẩn cảm biến siêu âm  ",
    });
    expect(advisorReturn.status).toBe(200);
    expect(await advisorReturn.json()).toMatchObject({
      id: projectId,
      status: "DRAFT",
      decision: {
        stage: "ADVISOR",
        approved: false,
        reason: "Làm rõ quy trình hiệu chuẩn cảm biến siêu âm",
      },
    });
    // GVHD giữ quyền xem khi bị trả về DRAFT, cán bộ đơn vị vẫn 404 vì GVHD chưa từng đồng ý
    expect((await callGetProject(advisorHeaders, projectId)).status).toBe(200);
    await expectError(await callGetProject(officerLeadHeaders, projectId), 404, "NOT_FOUND");

    // Sát biên trước 24 giờ (declineAvailableAt - 1 ms): B vẫn bị chặn 409 với đúng availableAt và ẩn khỏi API-148
    await setClock(new Date(declineAvailableAt.getTime() - 1));
    const candidatesBeforeDeclineCutoff = (await (
      await callListCandidates(leadHeaders, projectId)
    ).json()) as { data: { userId: string }[] };
    expect(candidatesBeforeDeclineCutoff.data.map((c) => c.userId)).toEqual([]);
    const beforeDeclineCutoffErr = await expectError(
      await callInvite(leadHeaders, projectId, { userId: memberDecline.id }),
      409,
      "CONFLICT",
    );
    expect(beforeDeclineCutoffErr.details?.availableAt).toBe(declineAvailableAt.toISOString());

    // Đúng mốc 24 giờ của B (declineAvailableAt): B xuất hiện lại ở API-148 và mời lại được, trong khi C (hết hạn muộn hơn 1 giờ) vẫn còn trong thời gian chờ
    await setClock(declineAvailableAt);
    const candidatesAtDeclineCutoff = (await (
      await callListCandidates(leadHeaders, projectId)
    ).json()) as { data: { userId: string }[] };
    expect(candidatesAtDeclineCutoff.data.map((c) => c.userId)).toEqual([memberDecline.id]);
    const reinviteRes = await callInvite(leadHeaders, projectId, { userId: memberDecline.id });
    expect(reinviteRes.status).toBe(201);
    expect(await reinviteRes.json()).toEqual({
      inviteId: inviteDecline.inviteId,
      status: "PENDING",
    });
    expect(
      await db.prisma.researchMember.count({
        where: { projectId, userId: memberDecline.id },
      }),
    ).toBe(1);

    // Sát biên trước 24 giờ của C (expireAvailableAt - 1 ms) vs đúng mốc 24 giờ của C (expireAvailableAt)
    await setClock(new Date(expireAvailableAt.getTime() - 1));
    const candidatesBeforeExpireCutoff = (await (
      await callListCandidates(leadHeaders, projectId)
    ).json()) as { data: { userId: string }[] };
    expect(candidatesBeforeExpireCutoff.data.map((c) => c.userId)).not.toContain(memberExpire.id);
    const beforeExpireCutoffErr = await expectError(
      await callInvite(leadHeaders, projectId, { userId: memberExpire.id }),
      409,
      "CONFLICT",
    );
    expect(beforeExpireCutoffErr.details?.availableAt).toBe(expireAvailableAt.toISOString());

    await setClock(expireAvailableAt);
    const candidatesAtExpireCutoff = (await (
      await callListCandidates(leadHeaders, projectId)
    ).json()) as { data: { userId: string }[] };
    expect(candidatesAtExpireCutoff.data.map((c) => c.userId)).toContain(memberExpire.id);
    const reinviteExpiredRes = await callInvite(leadHeaders, projectId, {
      userId: memberExpire.id,
    });
    expect(reinviteExpiredRes.status).toBe(201);
    expect(await reinviteExpiredRes.json()).toEqual({
      inviteId: inviteExpire.inviteId,
      status: "PENDING",
    });
    expect(
      await db.prisma.researchMember.count({
        where: { projectId, userId: memberExpire.id },
      }),
    ).toBe(1);

    expect(
      (
        await callRespondInvite(declineHeaders, projectId, inviteDecline.inviteId, {
          accept: true,
        })
      ).status,
    ).toBe(200);

    // Chủ nhiệm sửa thuyết minh & gửi lại lần 2 -> lời mời PENDING vừa mời lại của C tiếp tục chuyển EXPIRED
    expect(
      (
        await callUpdateDraft(leadHeaders, projectId, {
          method: "Hiệu chuẩn hồi quy tuyến tính theo chuẩn trạm khí tượng thủy văn khu vực.",
        })
      ).status,
    ).toBe(200);
    expect(await (await callSubmit(leadHeaders, projectId)).json()).toEqual({
      status: "AWAITING_ADVISOR",
      expiredInvitations: 1,
    });
    expect(
      await db.prisma.outboxEvent.count({
        where: {
          aggregateType: "RESEARCH_PROJECT",
          aggregateId: projectId,
          payload: { path: ["type"], equals: "RESEARCH_INVITATION_EXPIRED" },
        },
      }),
    ).toBe(2);

    // 8. API-140: GVHD đồng ý -> AWAITING_UNIT; cán bộ đơn vị bắt đầu thấy hồ sơ
    await advanceClock(HOUR_MS);
    const advisorApprove1 = await callAdvisorDecision(advisorHeaders, projectId, { accept: true });
    expect(advisorApprove1.status).toBe(200);
    expect(await advisorApprove1.json()).toMatchObject({
      id: projectId,
      status: "AWAITING_UNIT",
      decision: { stage: "ADVISOR", approved: true, reason: null },
    });
    expect((await callGetProject(officerLeadHeaders, projectId)).status).toBe(200);

    // 9. API-141: Cán bộ COLLABORATOR của đơn vị trả về bản nháp kèm lý do (NCKH-TC-09)
    await advanceClock(HOUR_MS);
    const unitReturn = await callUnitDecision(officerCollabHeaders, projectId, {
      approve: false,
      reason: "  Bổ sung phương án an toàn điện cho trạm đặt ngoài trời  ",
    });
    expect(unitReturn.status).toBe(200);
    expect(await unitReturn.json()).toMatchObject({
      id: projectId,
      status: "DRAFT",
      decision: {
        stage: "UNIT",
        approved: false,
        reason: "Bổ sung phương án an toàn điện cho trạm đặt ngoài trời",
      },
    });
    // Cả GVHD và cán bộ đơn vị vẫn giữ quyền đọc khi hồ sơ bị trả về DRAFT (NCKH-TC-06)
    expect((await callGetProject(advisorHeaders, projectId)).status).toBe(200);
    expect((await callGetProject(officerLeadHeaders, projectId)).status).toBe(200);

    // QT14 & NCKH-TC-09: Chủ nhiệm sửa và gửi lại -> PHẢI quay về AWAITING_ADVISOR, không lên thẳng AWAITING_UNIT!
    expect(
      (
        await callUpdateDraft(leadHeaders, projectId, {
          method:
            "Hiệu chuẩn hồi quy với trạm chuẩn; tủ cảm biến đạt IP67 và nguồn pin mặt trời 12V cách ly.",
        })
      ).status,
    ).toBe(200);
    await advanceClock(HOUR_MS);
    const submit3 = await callSubmit(leadHeaders, projectId);
    expect(submit3.status).toBe(200);
    expect(await submit3.json()).toEqual({
      status: "AWAITING_ADVISOR",
      expiredInvitations: 0,
    });
    // Lúc này cán bộ đơn vị đã trong phạm vi nên gọi API-141 sớm nhận 409 CONFLICT (không phải 404)
    await expectError(
      await callUnitDecision(officerLeadHeaders, projectId, { approve: true }),
      409,
      "CONFLICT",
    );

    // GVHD xác nhận lại -> Đơn vị phê duyệt thực hiện (ACTIVE)
    await advanceClock(HOUR_MS);
    expect((await callAdvisorDecision(advisorHeaders, projectId, { accept: true })).status).toBe(
      200,
    );
    await advanceClock(HOUR_MS);
    const unitApprove = await callUnitDecision(officerLeadHeaders, projectId, { approve: true });
    expect(unitApprove.status).toBe(200);
    expect(await unitApprove.json()).toMatchObject({
      id: projectId,
      status: "ACTIVE",
      decision: { stage: "UNIT", approved: true, reason: null },
    });

    // Chưa nộp báo cáo thì API-155 trả 404
    await expectError(await callDownloadReport(leadHeaders, projectId), 404, "NOT_FOUND");

    // 10. API-142 & API-155: nộp báo cáo tổng kết và tải tệp với cả 4 vai trò hợp lệ
    await advanceClock(HOUR_MS);
    const reportRes = await callSubmitReport(leadHeaders, projectId, [
      ["file", makePdfFile("Bao-cao-ngap-lut.PDF")],
      ["note", "  Đã hoàn thành 30 ngày đo thực địa  "],
    ]);
    expect(reportRes.status).toBe(201);
    expect(await reportRes.json()).toMatchObject({
      id: projectId,
      status: "AWAITING_ACCEPTANCE",
      report: { note: "Đã hoàn thành 30 ngày đo thực địa" },
    });

    for (const viewerHeaders of [
      leadHeaders,
      acceptHeaders,
      declineHeaders,
      advisorHeaders,
      officerLeadHeaders,
      officerCollabHeaders,
    ]) {
      const downloadRes = await callDownloadReport(viewerHeaders, projectId);
      expect(downloadRes.status).toBe(200);
      expect(downloadRes.headers.get("content-type")).toBe("application/pdf");
      expect(downloadRes.headers.get("content-disposition")).toBe(
        'attachment; filename="bao-cao-tong-ket.pdf"',
      );
      expect(downloadRes.headers.get("x-content-type-options")).toBe("nosniff");
      expect(downloadRes.headers.get("cache-control")).toBe("private, no-store");
      expect(await downloadRes.text()).toBe(PDF_CONTENT);
    }

    // 11. API-143: đơn vị chủ trì ghi kết quả nghiệm thu PASS -> CLOSED
    await advanceClock(HOUR_MS);
    const acceptanceRes = await callRecordAcceptance(officerLeadHeaders, projectId, {
      outcome: "PASS",
      comment: "  Số liệu thực địa đầy đủ, sai số 4.2% đạt mục tiêu thuyết minh.  ",
    });
    expect(acceptanceRes.status).toBe(201);
    expect(await acceptanceRes.json()).toMatchObject({
      id: projectId,
      status: "CLOSED",
      acceptance: {
        outcome: "PASS",
        comment: "Số liệu thực địa đầy đủ, sai số 4.2% đạt mục tiêu thuyết minh.",
      },
    });

    // 12. API-144 & API-145: đối chiếu lịch sử đầy đủ và bộ lọc danh sách theo từng vai trò
    const fullDetail = (await (
      await callGetProject(leadHeaders, projectId)
    ).json()) as ResearchProjectDetail;
    expect(fullDetail.status).toBe("CLOSED");
    expect(fullDetail.myRoles).toEqual(["LEAD"]);
    expect(fullDetail.members.map((m) => [m.userId, m.status])).toEqual([
      [memberAccept.id, "ACCEPTED"],
      [memberDecline.id, "ACCEPTED"],
      [memberExpire.id, "EXPIRED"],
    ]);
    expect(fullDetail.decisions.map((d) => [d.stage, d.approved, d.reason])).toEqual([
      ["ADVISOR", false, "Làm rõ quy trình hiệu chuẩn cảm biến siêu âm"],
      ["ADVISOR", true, null],
      ["UNIT", false, "Bổ sung phương án an toàn điện cho trạm đặt ngoài trời"],
      ["ADVISOR", true, null],
      ["UNIT", true, null],
    ]);
    expect(fullDetail.report).toMatchObject({
      note: "Đã hoàn thành 30 ngày đo thực địa",
      submitterName: lead.fullName,
    });
    expect(fullDetail.acceptance).toMatchObject({
      outcome: "PASS",
      comment: "Số liệu thực địa đầy đủ, sai số 4.2% đạt mục tiêu thuyết minh.",
      actorName: officerLead.fullName,
    });

    // Cộng sự ACCEPTED chỉ thấy các thành viên ACCEPTED, không thấy lời mời EXPIRED/PENDING
    const memberDetail = (await (
      await callGetProject(acceptHeaders, projectId)
    ).json()) as ResearchProjectDetail;
    expect(memberDetail.myRoles).toEqual(["MEMBER"]);
    expect(memberDetail.members.map((m) => m.status)).toEqual(["ACCEPTED", "ACCEPTED"]);

    // API-144 lọc theo role & status
    const officerClosed = (await (
      await callListProjects(officerLeadHeaders, "?role=UNIT_OFFICER&status=CLOSED")
    ).json()) as { data: ResearchProjectListItem[]; meta: { total: number } };
    expect(officerClosed.meta.total).toBe(1);
    expect(officerClosed.data[0]).toMatchObject({
      id: projectId,
      status: "CLOSED",
      outcome: "PASS",
      myRoles: ["UNIT_OFFICER"],
    });
  });

  it("ghi nhận kết quả nghiệm thu FAIL chuyển đề tài sang CLOSED kèm outcome FAIL trên danh sách và chi tiết", async () => {
    const uni = await factory.university();
    const lead = await createVerifiedStudent({ universityId: uni.id });
    const advisor = await factory.user({ systemRole: "STAFF" });
    const unit = await factory.organizerUnit({ universityId: uni.id, status: "APPROVED" });
    const officer = await createUnitOfficer(unit.id, "COLLABORATOR");

    const [leadHeaders, advisorHeaders, officerHeaders] = await Promise.all([
      login(lead),
      login(advisor),
      login(officer),
    ]);

    const { id } = (await (
      await callCreateDraft(leadHeaders, {
        title: "Thử nghiệm mô hình phân loại rác nhựa ven biển",
        summary: "Thu thập ảnh thực tế tại bãi biển Đà Nẵng.",
      })
    ).json()) as { id: string };

    await callUpdateDraft(leadHeaders, id, {
      question: "Độ chính xác nhận dạng ngoài trời đạt bao nhiêu?",
      objective: "Đạt F1 >= 0.85 trên tập kiểm thử độc lập.",
      method: "Huấn luyện mô hình nhẹ và kiểm định chéo.",
      advisorId: advisor.id,
      unitId: unit.id,
    });
    expect((await callSubmit(leadHeaders, id)).status).toBe(200);
    expect((await callAdvisorDecision(advisorHeaders, id, { accept: true })).status).toBe(200);
    expect((await callUnitDecision(officerHeaders, id, { approve: true })).status).toBe(200);
    expect((await callSubmitReport(leadHeaders, id)).status).toBe(201);

    const failRes = await callRecordAcceptance(officerHeaders, id, {
      outcome: "FAIL",
      comment: "Tập dữ liệu thực nghiệm quá nhỏ (dưới 50 mẫu), chưa đạt mục tiêu F1 >= 0.85.",
    });
    expect(failRes.status).toBe(201);
    expect(await failRes.json()).toMatchObject({
      id,
      status: "CLOSED",
      acceptance: {
        outcome: "FAIL",
        comment: "Tập dữ liệu thực nghiệm quá nhỏ (dưới 50 mẫu), chưa đạt mục tiêu F1 >= 0.85.",
      },
    });

    const listBody = (await (await callListProjects(leadHeaders, "?status=CLOSED")).json()) as {
      data: ResearchProjectListItem[];
    };
    expect(listBody.data).toMatchObject([{ id, status: "CLOSED", outcome: "FAIL" }]);

    const detailBody = (await (
      await callGetProject(leadHeaders, id)
    ).json()) as ResearchProjectDetail;
    expect(detailBody.acceptance).toMatchObject({
      outcome: "FAIL",
      actorName: officer.fullName,
    });
  });
});

describe("T-165 · Ma trận Sai quyền & Thứ tự ưu tiên kiểm tra (QT13–QT15)", () => {
  it("ưu tiên 401 UNAUTHENTICATED → 403 ACCOUNT_SUSPENDED → 403 CSRF_INVALID trên toàn bộ endpoint", async () => {
    const uni = await factory.university();
    const lead = await createVerifiedStudent({ universityId: uni.id });
    const project = await db.prisma.researchProject.create({
      data: { leadId: lead.id, title: "Đề tài kiểm quyền", summary: "Tóm tắt" },
    });
    const invitee = await createVerifiedStudent({ universityId: uni.id, isReadyForTeam: true });
    const invite = await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: invitee.id, status: "PENDING" },
    });

    // 1. Chưa đăng nhập (401) trên cả 16 endpoint, kể cả khi gửi thân rỗng/sai
    const unauthResponses = await Promise.all([
      callCreateDraft({}, {}),
      callUpdateDraft({}, project.id, {}),
      callInvite({}, project.id, {}),
      callRespondInvite({}, project.id, invite.id, {}),
      callSubmit({}, project.id),
      callAdvisorDecision({}, project.id, {}),
      callUnitDecision({}, project.id, {}),
      callSubmitReport({}, project.id, [["invalid", "field"]]),
      callRecordAcceptance({}, project.id, {}),
      callListProjects({}, "?role=INVALID"),
      callGetProject({}, project.id),
      callListCandidates({}, project.id, "?page=0"),
      callListMyInvitations({}, "?page=0"),
      callDownloadReport({}, project.id),
      callListUnits({}, "?page=0"),
      callListAdvisors({}, "?page=0"),
    ]);
    for (const res of unauthResponses) {
      await expectError(res, 401, "UNAUTHENTICATED");
    }

    // 2. Thiếu X-CSRF-Token (403 CSRF_INVALID) trên mọi endpoint thay đổi dữ liệu khi tài khoản ACTIVE
    const leadHeaders = await login(lead);
    const noCsrf = cookieOnly(leadHeaders);
    const csrfResponses = await Promise.all([
      callCreateDraft(noCsrf, {}),
      callUpdateDraft(noCsrf, project.id, {}),
      callInvite(noCsrf, project.id, {}),
      callRespondInvite(noCsrf, project.id, invite.id, {}),
      callSubmit(noCsrf, project.id),
      callAdvisorDecision(noCsrf, project.id, {}),
      callUnitDecision(noCsrf, project.id, {}),
      callSubmitReport(noCsrf, project.id, [["invalid", "field"]]),
      callRecordAcceptance(noCsrf, project.id, {}),
    ]);
    for (const res of csrfResponses) {
      await expectError(res, 403, "CSRF_INVALID");
    }

    // 3. Tài khoản SUSPENDED nhận 403 ACCOUNT_SUSPENDED ưu tiên trước cả thiếu CSRF và sai body
    await db.prisma.user.update({
      where: { id: lead.id },
      data: { accountStatus: "SUSPENDED" },
    });
    const suspendedResponses = await Promise.all([
      callCreateDraft(noCsrf, {}),
      callUpdateDraft(noCsrf, project.id, {}),
      callInvite(noCsrf, project.id, {}),
      callRespondInvite(noCsrf, project.id, invite.id, {}),
      callSubmit(noCsrf, project.id),
      callAdvisorDecision(noCsrf, project.id, {}),
      callUnitDecision(noCsrf, project.id, {}),
      callSubmitReport(noCsrf, project.id, [["invalid", "field"]]),
      callRecordAcceptance(noCsrf, project.id, {}),
      callListProjects(noCsrf),
      callGetProject(noCsrf, project.id),
      callListCandidates(noCsrf, project.id),
      callListMyInvitations(noCsrf),
      callDownloadReport(noCsrf, project.id),
      callListUnits(noCsrf),
      callListAdvisors(noCsrf),
    ]);
    for (const res of suspendedResponses) {
      await expectError(res, 403, "ACCOUNT_SUSPENDED");
    }
  });

  it("NCKH-TC-01: API-135 từ chối STAFF (403 FORBIDDEN) và sinh viên chưa định danh trường (403 STUDENT_IDENTITY_REQUIRED)", async () => {
    const uni = await factory.university();
    const staffWithUni = await factory.user({
      systemRole: "STAFF",
      universityId: uni.id,
      verificationStatus: "DOMAIN_VERIFIED",
    });
    const personalEmailStudent = await factory.user({
      systemRole: "STUDENT",
      universityId: null,
      verificationStatus: "UNVERIFIED",
      studentCode: null,
    });
    const blankCodeStudent = await factory.user({
      systemRole: "STUDENT",
      universityId: uni.id,
      verificationStatus: "UNVERIFIED",
      studentCode: "   ",
    });

    await expectError(
      await callCreateDraft(await login(staffWithUni), {
        title: "Đề tài giảng viên",
        summary: "Không được làm chủ nhiệm",
      }),
      403,
      "FORBIDDEN",
    );
    for (const unverified of [personalEmailStudent, blankCodeStudent]) {
      await expectError(
        await callCreateDraft(await login(unverified), {
          title: "Đề tài chưa xác minh",
          summary: "Cần định danh trường trước",
        }),
        403,
        "STUDENT_IDENTITY_REQUIRED",
      );
    }
    expect(await db.prisma.researchProject.count()).toBe(0);
  });

  it("kiểm phạm vi 404 NOT_FOUND trước kiểm đầu vào 400 cho người ngoài, lời mời chưa nhận, cộng sự, GVHD/đơn vị chưa tới lượt và cán bộ bị thu hồi", async () => {
    const uni = await factory.university();
    const lead = await createVerifiedStudent({ universityId: uni.id });
    const acceptedMember = await createVerifiedStudent({
      universityId: uni.id,
      isReadyForTeam: true,
    });
    const pendingInvitee = await createVerifiedStudent({
      universityId: uni.id,
      isReadyForTeam: true,
    });
    const declinedInvitee = await createVerifiedStudent({
      universityId: uni.id,
      isReadyForTeam: true,
    });
    const expiredInvitee = await createVerifiedStudent({
      universityId: uni.id,
      isReadyForTeam: true,
    });
    const outsider = await createVerifiedStudent({ universityId: uni.id });

    const advisor = await factory.user({ systemRole: "STAFF" });
    const otherAdvisor = await factory.user({ systemRole: "STAFF" });
    const unit = await factory.organizerUnit({ universityId: uni.id, status: "APPROVED" });
    const otherUnit = await factory.organizerUnit({ universityId: uni.id, status: "APPROVED" });
    const activeOfficer = await createUnitOfficer(unit.id, "LEAD");
    const revokedOfficer = await createUnitOfficer(
      unit.id,
      "LEAD",
      new Date("2026-12-01T00:00:00Z"),
    );
    const otherUnitOfficer = await createUnitOfficer(otherUnit.id, "LEAD");

    // Chủ nhiệm và cộng sự đồng thời thuộc đơn vị chủ trì vẫn không được tự duyệt/nghiệm thu (COI)
    await db.prisma.organizerMember.createMany({
      data: [
        { organizerUnitId: unit.id, userId: lead.id, role: "COLLABORATOR" },
        { organizerUnitId: unit.id, userId: acceptedMember.id, role: "COLLABORATOR" },
      ],
    });

    const project = await db.prisma.researchProject.create({
      data: {
        leadId: lead.id,
        advisorId: advisor.id,
        unitId: unit.id,
        title: "Đề tài kiểm phạm vi 404",
        summary: "Tóm tắt",
        question: "Câu hỏi?",
        objective: "Mục tiêu",
        method: "Phương pháp",
        status: "DRAFT",
        members: {
          create: [
            { userId: acceptedMember.id, status: "ACCEPTED" },
            { userId: pendingInvitee.id, status: "PENDING" },
            { userId: declinedInvitee.id, status: "DECLINED" },
            { userId: expiredInvitee.id, status: "EXPIRED" },
          ],
        },
      },
      include: { members: true },
    });
    const pendingInviteId = project.members.find((m) => m.userId === pendingInvitee.id)!.id;

    // Giai đoạn 1: Bản nháp chưa từng gửi -> GVHD và cán bộ đơn vị đều coi là người ngoài (404 trước cả 400 body rỗng `{}`)
    for (const actor of [
      outsider,
      pendingInvitee,
      declinedInvitee,
      expiredInvitee,
      advisor,
      otherAdvisor,
      activeOfficer,
      revokedOfficer,
      otherUnitOfficer,
    ]) {
      const h = await login(actor);
      await expectError(await callGetProject(h, project.id), 404, "NOT_FOUND");
      await expectError(await callUpdateDraft(h, project.id, {}), 404, "NOT_FOUND");
      await expectError(await callListCandidates(h, project.id, "?page=0"), 404, "NOT_FOUND");
      await expectError(await callInvite(h, project.id, {}), 404, "NOT_FOUND");
      await expectError(await callSubmit(h, project.id), 404, "NOT_FOUND");
      await expectError(await callAdvisorDecision(h, project.id, {}), 404, "NOT_FOUND");
      await expectError(await callUnitDecision(h, project.id, {}), 404, "NOT_FOUND");
      await expectError(await callSubmitReport(h, project.id, [["bad", "1"]]), 404, "NOT_FOUND");
      await expectError(await callRecordAcceptance(h, project.id, {}), 404, "NOT_FOUND");
      await expectError(await callDownloadReport(h, project.id), 404, "NOT_FOUND");
      if (actor.id !== pendingInvitee.id) {
        await expectError(
          await callRespondInvite(h, project.id, pendingInviteId, {}),
          404,
          "NOT_FOUND",
        );
      }
    }

    // Cộng sự ACCEPTED đọc được API-145 nhưng gọi mọi thao tác của chủ nhiệm / người duyệt đều nhận 404 trước 400
    const memberHeaders = await login(acceptedMember);
    expect((await callGetProject(memberHeaders, project.id)).status).toBe(200);
    await expectError(await callUpdateDraft(memberHeaders, project.id, {}), 404, "NOT_FOUND");
    await expectError(
      await callListCandidates(memberHeaders, project.id, "?page=0"),
      404,
      "NOT_FOUND",
    );
    await expectError(await callInvite(memberHeaders, project.id, {}), 404, "NOT_FOUND");
    await expectError(
      await callRespondInvite(memberHeaders, project.id, pendingInviteId, {}),
      404,
      "NOT_FOUND",
    );
    await expectError(await callSubmit(memberHeaders, project.id), 404, "NOT_FOUND");
    await expectError(await callAdvisorDecision(memberHeaders, project.id, {}), 404, "NOT_FOUND");
    await expectError(await callUnitDecision(memberHeaders, project.id, {}), 404, "NOT_FOUND");
    await expectError(
      await callSubmitReport(memberHeaders, project.id, [["bad", "1"]]),
      404,
      "NOT_FOUND",
    );
    await expectError(await callRecordAcceptance(memberHeaders, project.id, {}), 404, "NOT_FOUND");

    // Giai đoạn 2: Đã sang AWAITING_ACCEPTANCE (sau khi GVHD đồng ý & nộp báo cáo) -> kiểm NCKH-TC-08, NCKH-TC-12
    await db.prisma.researchDecision.create({
      data: { projectId: project.id, actorId: advisor.id, stage: "ADVISOR", approved: true },
    });
    await db.prisma.researchProject.update({
      where: { id: project.id },
      data: { status: "AWAITING_ACCEPTANCE" },
    });
    const objectKey = `research/${project.id}/bao-cao.pdf`;
    storedObjects.set(objectKey, {
      bytes: new TextEncoder().encode(PDF_CONTENT),
      contentType: "application/pdf",
    });
    await db.prisma.researchReport.create({
      data: { projectId: project.id, objectKey, submittedBy: lead.id },
    });

    // Cán bộ đã bị thu hồi, cán bộ đơn vị khác và GVHD khác nhận 404 trên cả đọc hồ sơ, tải tệp, duyệt và nghiệm thu
    for (const blocked of [revokedOfficer, otherUnitOfficer, otherAdvisor, outsider]) {
      const h = await login(blocked);
      await expectError(await callGetProject(h, project.id), 404, "NOT_FOUND");
      await expectError(await callDownloadReport(h, project.id), 404, "NOT_FOUND");
      await expectError(await callUnitDecision(h, project.id, {}), 404, "NOT_FOUND");
      await expectError(await callRecordAcceptance(h, project.id, {}), 404, "NOT_FOUND");
      expect(((await (await callListProjects(h)).json()) as { data: unknown[] }).data).toEqual([]);
    }

    // Chủ nhiệm và cộng sự kiêm cán bộ đơn vị không tự duyệt hay tự nghiệm thu được (404)
    for (const selfConflict of [lead, acceptedMember, advisor]) {
      const h = await login(selfConflict);
      await expectError(await callUnitDecision(h, project.id, {}), 404, "NOT_FOUND");
      await expectError(await callRecordAcceptance(h, project.id, {}), 404, "NOT_FOUND");
    }
  });
});

describe("T-165 · Ma trận Sai trạng thái (409), Đầu vào không hợp lệ (400) & Cạnh tranh song song", () => {
  it("chặn toàn bộ chuyển trạng thái trái phép bằng 409 CONFLICT kèm hint trên cả 6 trạng thái vòng đời", async () => {
    const uni = await factory.university();
    const lead = await createVerifiedStudent({ universityId: uni.id });
    const candidate = await createVerifiedStudent({ universityId: uni.id, isReadyForTeam: true });
    const accepted = await createVerifiedStudent({ universityId: uni.id, isReadyForTeam: true });
    const pendingWhenMoved = await createVerifiedStudent({
      universityId: uni.id,
      isReadyForTeam: true,
    });
    const advisor = await factory.user({ systemRole: "STAFF" });
    const unit = await factory.organizerUnit({ universityId: uni.id, status: "APPROVED" });
    const officer = await createUnitOfficer(unit.id, "LEAD");

    const [leadHeaders, acceptedHeaders, pendingHeaders, advisorHeaders, officerHeaders] =
      await Promise.all([
        login(lead),
        login(accepted),
        login(pendingWhenMoved),
        login(advisor),
        login(officer),
      ]);

    const project = await db.prisma.researchProject.create({
      data: {
        leadId: lead.id,
        advisorId: advisor.id,
        unitId: unit.id,
        title: "Đề tài kiểm máy trạng thái",
        summary: "Tóm tắt",
        question: "Câu hỏi?",
        objective: "Mục tiêu",
        method: "Phương pháp",
        status: "DRAFT",
        members: {
          create: [
            { userId: accepted.id, status: "ACCEPTED" },
            { userId: pendingWhenMoved.id, status: "PENDING" },
          ],
        },
      },
      include: { members: true },
    });
    const acceptedInviteId = project.members.find((m) => m.userId === accepted.id)!.id;
    const pendingInviteId = project.members.find((m) => m.userId === pendingWhenMoved.id)!.id;

    // Đã có 1 quyết định đồng ý của GVHD để cả GVHD và cán bộ đơn vị đều nằm trong phạm vi ở mọi trạng thái
    await db.prisma.researchDecision.create({
      data: { projectId: project.id, actorId: advisor.id, stage: "ADVISOR", approved: true },
    });

    const setStatus = (status: string) =>
      db.prisma.researchProject.update({ where: { id: project.id }, data: { status } });

    // Ở DRAFT: mời người đã ACCEPTED/PENDING, trả lời lời mời đã ACCEPTED, duyệt GVHD/đơn vị, nộp báo cáo, nghiệm thu -> 409
    await expectError(
      await callInvite(leadHeaders, project.id, { userId: accepted.id }),
      409,
      "CONFLICT",
    );
    await expectError(
      await callInvite(leadHeaders, project.id, { userId: pendingWhenMoved.id }),
      409,
      "CONFLICT",
    );
    await expectError(
      await callRespondInvite(acceptedHeaders, project.id, acceptedInviteId, { accept: false }),
      409,
      "CONFLICT",
    );
    await expectError(
      await callAdvisorDecision(advisorHeaders, project.id, { accept: true }),
      409,
      "CONFLICT",
    );
    await expectError(
      await callUnitDecision(officerHeaders, project.id, { approve: true }),
      409,
      "CONFLICT",
    );
    await expectError(await callSubmitReport(leadHeaders, project.id), 409, "CONFLICT");
    await expectError(
      await callRecordAcceptance(officerHeaders, project.id, {
        outcome: "PASS",
        comment: "Chưa tới bước nghiệm thu",
      }),
      409,
      "CONFLICT",
    );

    // Ở mọi trạng thái khác DRAFT (NCKH-TC-03): sửa thuyết minh, tìm ứng viên, mời, trả lời lời mời, gửi thuyết minh -> 409
    for (const nonDraft of [
      "AWAITING_ADVISOR",
      "AWAITING_UNIT",
      "ACTIVE",
      "AWAITING_ACCEPTANCE",
      "CLOSED",
    ] as const) {
      await setStatus(nonDraft);
      await expectError(
        await callUpdateDraft(leadHeaders, project.id, { title: "Sửa muộn" }),
        409,
        "CONFLICT",
      );
      await expectError(await callListCandidates(leadHeaders, project.id), 409, "CONFLICT");
      await expectError(
        await callInvite(leadHeaders, project.id, { userId: candidate.id }),
        409,
        "CONFLICT",
      );
      await expectError(
        await callRespondInvite(pendingHeaders, project.id, pendingInviteId, { accept: true }),
        409,
        "CONFLICT",
      );
      await expectError(await callSubmit(leadHeaders, project.id), 409, "CONFLICT");

      if (nonDraft !== "AWAITING_ADVISOR") {
        await expectError(
          await callAdvisorDecision(advisorHeaders, project.id, { accept: true }),
          409,
          "CONFLICT",
        );
      }
      if (nonDraft !== "AWAITING_UNIT") {
        await expectError(
          await callUnitDecision(officerHeaders, project.id, { approve: true }),
          409,
          "CONFLICT",
        );
      }
      if (nonDraft !== "ACTIVE") {
        await expectError(await callSubmitReport(leadHeaders, project.id), 409, "CONFLICT");
      }
      if (nonDraft !== "AWAITING_ACCEPTANCE") {
        await expectError(
          await callRecordAcceptance(officerHeaders, project.id, {
            outcome: "PASS",
            comment: "Sai trạng thái",
          }),
          409,
          "CONFLICT",
        );
      }
    }
  });

  it("NCKH-TC-07 & Zod: từ chối dữ liệu đầu vào sai bằng 400 kèm danh sách trường lỗi và hint khắc phục", async () => {
    const uni = await factory.university();
    const lead = await createVerifiedStudent({ universityId: uni.id });
    const notReady = await createVerifiedStudent({ universityId: uni.id, isReadyForTeam: false });
    const pendingInvitee = await createVerifiedStudent({
      universityId: uni.id,
      isReadyForTeam: true,
    });
    const advisor = await factory.user({ systemRole: "STAFF" });
    const approvedUnit = await factory.organizerUnit({ universityId: uni.id, status: "APPROVED" });
    const pendingUnit = await factory.organizerUnit({ universityId: uni.id, status: "PENDING" });
    const officer = await createUnitOfficer(approvedUnit.id, "LEAD");

    const [leadHeaders, advisorHeaders, officerHeaders] = await Promise.all([
      login(lead),
      login(advisor),
      login(officer),
    ]);

    // API-135: thiếu title/summary hoặc chứa ký tự NUL
    await expectError(
      await callCreateDraft(leadHeaders, { title: "   ", summary: "" }),
      400,
      "VALIDATION_ERROR",
    );
    await expectError(
      await callCreateDraft(leadHeaders, { title: "Hợp lệ\u0000", summary: "Tóm tắt" }),
      400,
      "VALIDATION_ERROR",
    );

    // Tạo đề tài DRAFT có 1 lời mời PENDING để kiểm NCKH-TC-07
    const project = await db.prisma.researchProject.create({
      data: {
        leadId: lead.id,
        title: "Đề tài kiểm tra đầu vào",
        summary: "Tóm tắt hợp lệ",
        question: "   ",
        objective: "Mục tiêu hợp lệ",
        method: "Phương pháp hợp lệ",
        advisorId: null,
        unitId: pendingUnit.id,
        members: { create: { userId: pendingInvitee.id, status: "PENDING" } },
      },
    });

    // API-136: bản vá rỗng, chọn sinh viên làm GVHD hoặc đơn vị chưa APPROVED
    await expectError(await callUpdateDraft(leadHeaders, project.id, {}), 400, "VALIDATION_ERROR");
    const badRefs = await expectError(
      await callUpdateDraft(leadHeaders, project.id, {
        advisorId: lead.id,
        unitId: pendingUnit.id,
      }),
      400,
      "VALIDATION_ERROR",
    );
    expect(badRefs.details?.fields?.map((f) => f.field).sort()).toEqual(["advisorId", "unitId"]);

    // API-137: tự mời chính mình hoặc mời sinh viên không bật sẵn sàng ghép đội
    await expectError(
      await callInvite(leadHeaders, project.id, { userId: lead.id }),
      400,
      "VALIDATION_ERROR",
    );
    await expectError(
      await callInvite(leadHeaders, project.id, { userId: notReady.id }),
      400,
      "VALIDATION_ERROR",
    );

    // NCKH-TC-07: API-139 báo đủ 3 trường lỗi (question khoảng trắng, advisorId rỗng, unitId chưa APPROVED); giữ DRAFT & PENDING
    const submitErr = await expectError(
      await callSubmit(leadHeaders, project.id),
      400,
      "VALIDATION_ERROR",
    );
    expect(submitErr.details?.fields?.map((f) => f.field).sort()).toEqual([
      "advisorId",
      "question",
      "unitId",
    ]);
    expect(
      (await db.prisma.researchProject.findUniqueOrThrow({ where: { id: project.id } })).status,
    ).toBe("DRAFT");
    expect(
      (
        await db.prisma.researchMember.findUniqueOrThrow({
          where: { projectId_userId: { projectId: project.id, userId: pendingInvitee.id } },
        })
      ).status,
    ).toBe("PENDING");

    // API-140 & API-141: trả hồ sơ thiếu reason -> 400
    await db.prisma.researchProject.update({
      where: { id: project.id },
      data: {
        question: "Câu hỏi hợp lệ",
        advisorId: advisor.id,
        unitId: approvedUnit.id,
        status: "AWAITING_ADVISOR",
      },
    });
    const advisorReasonErr = await expectError(
      await callAdvisorDecision(advisorHeaders, project.id, { accept: false, reason: "   " }),
      400,
      "VALIDATION_ERROR",
    );
    expect(advisorReasonErr.details?.fields?.[0]?.field).toBe("reason");

    await callAdvisorDecision(advisorHeaders, project.id, { accept: true });
    const unitReasonErr = await expectError(
      await callUnitDecision(officerHeaders, project.id, { approve: false, reason: "" }),
      400,
      "VALIDATION_ERROR",
    );
    expect(unitReasonErr.details?.fields?.[0]?.field).toBe("reason");

    // API-142: tệp giả chữ ký PDF & tệp quá 20 MiB -> 400
    await callUnitDecision(officerHeaders, project.id, { approve: true });
    const fakePdf = new File(["MZ-not-a-pdf"], "gia-mao.pdf", { type: "application/pdf" });
    await expectError(
      await callSubmitReport(leadHeaders, project.id, [["file", fakePdf]]),
      400,
      "INVALID_FILE_TYPE",
    );
    const oversizedPdf = new File([PDF_CONTENT, new Uint8Array(20 * 1024 * 1024 + 64)], "lon.pdf", {
      type: "application/pdf",
    });
    await expectError(
      await callSubmitReport(leadHeaders, project.id, [["file", oversizedPdf]]),
      400,
      "FILE_TOO_LARGE",
    );

    // API-143: thiếu hoặc rỗng comment / sai outcome -> 400
    expect((await callSubmitReport(leadHeaders, project.id)).status).toBe(201);
    await expectError(
      await callRecordAcceptance(officerHeaders, project.id, { outcome: "PASS", comment: "   " }),
      400,
      "VALIDATION_ERROR",
    );
    await expectError(
      await callRecordAcceptance(officerHeaders, project.id, {
        outcome: "UNKNOWN",
        comment: "Nhận xét",
      }),
      400,
      "VALIDATION_ERROR",
    );
  });

  it("NCKH-TC-10 & QT15: các yêu cầu xét duyệt hoặc nghiệm thu song song trên PostgreSQL thật chỉ ghi đúng 1 quyết định", async () => {
    const uni = await factory.university();
    const lead = await createVerifiedStudent({ universityId: uni.id });
    const advisor = await factory.user({ systemRole: "STAFF" });
    const unit = await factory.organizerUnit({ universityId: uni.id, status: "APPROVED" });
    const [officer1, officer2] = [
      await createUnitOfficer(unit.id, "LEAD"),
      await createUnitOfficer(unit.id, "COLLABORATOR"),
    ];
    const [leadHeaders, h1, h2] = await Promise.all([
      login(lead),
      login(officer1),
      login(officer2),
    ]);

    const project = await db.prisma.researchProject.create({
      data: {
        leadId: lead.id,
        advisorId: advisor.id,
        unitId: unit.id,
        title: "Đề tài kiểm tra cạnh tranh khóa",
        summary: "Tóm tắt",
        question: "Câu hỏi?",
        objective: "Mục tiêu",
        method: "Phương pháp",
        status: "AWAITING_UNIT",
        decisions: {
          create: { actorId: advisor.id, stage: "ADVISOR", approved: true },
        },
      },
    });

    // NCKH-TC-10: 1 cán bộ duyệt, 1 cán bộ trả về song song
    const unitRace = await Promise.all([
      callUnitDecision(h1, project.id, { approve: true }),
      callUnitDecision(h2, project.id, { approve: false, reason: "Cần chỉnh lại kinh phí" }),
    ]);
    expect(unitRace.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await db.prisma.researchDecision.count({ where: { projectId: project.id, stage: "UNIT" } }),
    ).toBe(1);

    // Đưa sang ACTIVE -> nộp báo cáo song song -> nghiệm thu song song
    await db.prisma.researchProject.update({
      where: { id: project.id },
      data: { status: "ACTIVE" },
    });
    const reportRace = await Promise.all([
      callSubmitReport(leadHeaders, project.id),
      callSubmitReport(leadHeaders, project.id),
    ]);
    expect(reportRace.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db.prisma.researchReport.count({ where: { projectId: project.id } })).toBe(1);

    const acceptanceRace = await Promise.all([
      callRecordAcceptance(h1, project.id, { outcome: "PASS", comment: "Đạt tiêu chuẩn" }),
      callRecordAcceptance(h2, project.id, { outcome: "FAIL", comment: "Chưa đủ mẫu" }),
    ]);
    expect(acceptanceRace.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db.prisma.researchAcceptance.count()).toBe(1);
  });

  it("khóa chặt bậc ưu tiên lỗi chồng điều kiện (403 CSRF → 404 phạm vi → 400 đầu vào → 409 trạng thái) và tính nguyên tử Outbox của NCKH-TC-05", async () => {
    const uni = await factory.university();
    const lead = await createVerifiedStudent({ universityId: uni.id });
    const outsider = await createVerifiedStudent({ universityId: uni.id });
    const inviteeA = await createVerifiedStudent({ universityId: uni.id, isReadyForTeam: true });
    const inviteeB = await createVerifiedStudent({ universityId: uni.id, isReadyForTeam: true });
    const advisor = await factory.user({ systemRole: "STAFF" });
    const unit = await factory.organizerUnit({ universityId: uni.id, status: "APPROVED" });
    const officer = await createUnitOfficer(unit.id, "LEAD");

    const [leadHeaders, outsiderHeaders, inviteeAHeaders, advisorHeaders, officerHeaders] =
      await Promise.all([
        login(lead),
        login(outsider),
        login(inviteeA),
        login(advisor),
        login(officer),
      ]);

    const project = await db.prisma.researchProject.create({
      data: {
        leadId: lead.id,
        advisorId: advisor.id,
        unitId: unit.id,
        title: "Đề tài kiểm tra chồng điều kiện lỗi",
        summary: "Tóm tắt",
        question: "Câu hỏi?",
        objective: "Mục tiêu",
        method: "Phương pháp",
        status: "DRAFT",
        members: {
          create: [
            { userId: inviteeA.id, status: "PENDING" },
            { userId: inviteeB.id, status: "PENDING" },
          ],
        },
      },
      include: { members: true },
    });
    const inviteAId = project.members.find((m) => m.userId === inviteeA.id)!.id;

    // NCKH-TC-05 tính nguyên tử: cho phép dòng Outbox thứ nhất ghi thành công rồi chặn dòng thứ hai,
    // chứng minh cả đề tài, 2 lời mời và dòng Outbox đầu tiên đều cùng rollback trong 1 giao dịch.
    await db.prisma.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION fail_t165_second_outbox() RETURNS trigger AS $$
       BEGIN
         IF EXISTS (SELECT 1 FROM outbox_events WHERE aggregate_id = NEW.aggregate_id) THEN
           RAISE EXCEPTION 'simulated second outbox failure';
         END IF;
         RETURN NEW;
       END;
       $$ LANGUAGE plpgsql;
       CREATE TRIGGER trg_fail_t165_outbox BEFORE INSERT ON outbox_events
       FOR EACH ROW EXECUTE FUNCTION fail_t165_second_outbox();`,
    );
    try {
      const failedSubmit = await callSubmit(leadHeaders, project.id);
      expect(failedSubmit.status).toBe(500);
    } finally {
      await db.prisma.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS trg_fail_t165_outbox ON outbox_events;
         DROP FUNCTION IF EXISTS fail_t165_second_outbox();`,
      );
    }
    expect(
      (await db.prisma.researchProject.findUniqueOrThrow({ where: { id: project.id } })).status,
    ).toBe("DRAFT");
    expect(
      await db.prisma.researchMember.count({
        where: { projectId: project.id, status: "PENDING" },
      }),
    ).toBe(2);
    expect(await db.prisma.outboxEvent.count({ where: { aggregateId: project.id } })).toBe(0);

    // Sau khi gỡ lỗi giả lập: NCKH-TC-05 hết hạn cả 2 lời mời PENDING và ghi đúng 2 sự kiện Outbox
    const okSubmit = await callSubmit(leadHeaders, project.id);
    expect(okSubmit.status).toBe(200);
    expect(await okSubmit.json()).toEqual({
      status: "AWAITING_ADVISOR",
      expiredInvitations: 2,
    });
    expect(
      await db.prisma.outboxEvent.count({
        where: {
          aggregateId: project.id,
          payload: { path: ["type"], equals: "RESEARCH_INVITATION_EXPIRED" },
        },
      }),
    ).toBe(2);

    // Đưa đề tài sang ACTIVE (sau khi GVHD đã đồng ý) để kiểm tra chồng điều kiện lỗi trên cùng 1 endpoint
    await db.prisma.researchDecision.create({
      data: { projectId: project.id, actorId: advisor.id, stage: "ADVISOR", approved: true },
    });
    await db.prisma.researchProject.update({
      where: { id: project.id },
      data: { status: "ACTIVE" },
    });

    const outsiderNoCsrf = cookieOnly(outsiderHeaders);
    const checks: {
      name: string;
      outsiderNoCsrfBadBody: () => Promise<Response>;
      outsiderCsrfBadBody: () => Promise<Response>;
      authorizedBadBodyWrongState: () => Promise<Response>;
      authorizedValidBodyWrongState: () => Promise<Response>;
    }[] = [
      {
        name: "API-136 PATCH draft",
        outsiderNoCsrfBadBody: () => callUpdateDraft(outsiderNoCsrf, project.id, {}),
        outsiderCsrfBadBody: () => callUpdateDraft(outsiderHeaders, project.id, {}),
        authorizedBadBodyWrongState: () => callUpdateDraft(leadHeaders, project.id, {}),
        authorizedValidBodyWrongState: () =>
          callUpdateDraft(leadHeaders, project.id, { title: "Tên mới hợp lệ" }),
      },
      {
        name: "API-137 POST invitation",
        outsiderNoCsrfBadBody: () => callInvite(outsiderNoCsrf, project.id, {}),
        outsiderCsrfBadBody: () => callInvite(outsiderHeaders, project.id, {}),
        authorizedBadBodyWrongState: () => callInvite(leadHeaders, project.id, {}),
        authorizedValidBodyWrongState: () =>
          callInvite(leadHeaders, project.id, { userId: outsider.id }),
      },
      {
        name: "API-138 PATCH respond invitation",
        outsiderNoCsrfBadBody: () => callRespondInvite(outsiderNoCsrf, project.id, inviteAId, {}),
        outsiderCsrfBadBody: () => callRespondInvite(outsiderHeaders, project.id, inviteAId, {}),
        authorizedBadBodyWrongState: () =>
          callRespondInvite(inviteeAHeaders, project.id, inviteAId, {}),
        authorizedValidBodyWrongState: () =>
          callRespondInvite(inviteeAHeaders, project.id, inviteAId, { accept: true }),
      },
      {
        name: "API-140 POST advisor-decision",
        outsiderNoCsrfBadBody: () =>
          callAdvisorDecision(outsiderNoCsrf, project.id, { accept: false, reason: "  " }),
        outsiderCsrfBadBody: () =>
          callAdvisorDecision(outsiderHeaders, project.id, { accept: false, reason: "  " }),
        authorizedBadBodyWrongState: () =>
          callAdvisorDecision(advisorHeaders, project.id, { accept: false, reason: "  " }),
        authorizedValidBodyWrongState: () =>
          callAdvisorDecision(advisorHeaders, project.id, { accept: true }),
      },
      {
        name: "API-141 POST unit-decision",
        outsiderNoCsrfBadBody: () =>
          callUnitDecision(outsiderNoCsrf, project.id, { approve: false, reason: "" }),
        outsiderCsrfBadBody: () =>
          callUnitDecision(outsiderHeaders, project.id, { approve: false, reason: "" }),
        authorizedBadBodyWrongState: () =>
          callUnitDecision(officerHeaders, project.id, { approve: false, reason: "" }),
        authorizedValidBodyWrongState: () =>
          callUnitDecision(officerHeaders, project.id, { approve: true }),
      },
      {
        name: "API-143 POST acceptance",
        outsiderNoCsrfBadBody: () =>
          callRecordAcceptance(outsiderNoCsrf, project.id, { outcome: "PASS", comment: "  " }),
        outsiderCsrfBadBody: () =>
          callRecordAcceptance(outsiderHeaders, project.id, { outcome: "PASS", comment: "  " }),
        authorizedBadBodyWrongState: () =>
          callRecordAcceptance(officerHeaders, project.id, { outcome: "PASS", comment: "  " }),
        authorizedValidBodyWrongState: () =>
          callRecordAcceptance(officerHeaders, project.id, {
            outcome: "PASS",
            comment: "Nhận xét hợp lệ",
          }),
      },
    ];

    for (const check of checks) {
      // 1. Người ngoài + thiếu CSRF + body sai -> 403 CSRF_INVALID
      await expectError(await check.outsiderNoCsrfBadBody(), 403, "CSRF_INVALID");
      // 2. Người ngoài + đủ CSRF + body sai -> 404 NOT_FOUND (không lộ lỗi 400 đầu vào)
      await expectError(await check.outsiderCsrfBadBody(), 404, "NOT_FOUND");
      // 3. Đúng chủ thể có quyền + đề tài sai trạng thái + body sai -> 400 VALIDATION_ERROR
      await expectError(await check.authorizedBadBodyWrongState(), 400, "VALIDATION_ERROR");
      // 4. Đúng chủ thể có quyền + đề tài sai trạng thái + body hợp lệ -> 409 CONFLICT
      await expectError(await check.authorizedValidBodyWrongState(), 409, "CONFLICT");
    }

    // Riêng API-142 (multipart) khi đề tài đã sang AWAITING_ACCEPTANCE
    await db.prisma.researchProject.update({
      where: { id: project.id },
      data: { status: "AWAITING_ACCEPTANCE" },
    });
    await expectError(
      await callSubmitReport(outsiderNoCsrf, project.id, [["unknown", "1"]]),
      403,
      "CSRF_INVALID",
    );
    await expectError(
      await callSubmitReport(outsiderHeaders, project.id, [["unknown", "1"]]),
      404,
      "NOT_FOUND",
    );
    await expectError(
      await callSubmitReport(leadHeaders, project.id, [["unknown", "1"]]),
      400,
      "VALIDATION_ERROR",
    );
    await expectError(await callSubmitReport(leadHeaders, project.id), 409, "CONFLICT");
  });
});
