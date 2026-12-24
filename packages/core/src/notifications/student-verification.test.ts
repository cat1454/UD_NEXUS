import { describe, expect, it } from "vitest";

import { deliveryChannels } from "./channels";
import { buildStudentVerificationDecidedEvent } from "./student-verification";

const STUDENT = "0194f000-0000-7000-8000-00000000000a";
const REASON = "MSSV không khớp danh sách của trường";

const decided = (
  overrides: Partial<Parameters<typeof buildStudentVerificationDecidedEvent>[0]> = {},
) =>
  buildStudentVerificationDecidedEvent({
    userId: STUDENT,
    auditId: 7n,
    decision: "REJECT",
    reason: REASON,
    competitionTitle: null,
    ...overrides,
  });

describe("buildStudentVerificationDecidedEvent", () => {
  it("gửi cho đúng sinh viên, dẫn tới trang Đội và chống trùng theo từng quyết định", () => {
    expect(decided()).toMatchObject({
      aggregateType: "USER",
      aggregateId: STUDENT,
      idempotencyKey: "notify:student-verification:7",
      payload: {
        type: "STUDENT_VERIFICATION_REJECTED",
        eventGroup: "ROLE_EVENTS",
        recipientIds: [STUDENT],
        linkPath: "/teams",
      },
    });
    expect(decided({ auditId: 8n }).idempotencyKey).not.toBe(decided().idempotencyKey);
  });

  it("Quản trị viên từ chối: nói rõ bị chặn vào đội, kèm lý do", () => {
    expect(decided().payload.body).toBe(
      `Bạn chưa thể tạo hoặc vào đội mới. Xác minh bằng email trường để dùng ngay, hoặc sửa trường và MSSV rồi chờ Quản trị viên xét lại. Lý do: ${REASON}`,
    );
  });

  it("Ban tổ chức từ chối: có tên cuộc thi và lý do, không nói bị chặn vào đội", () => {
    const body = decided({ competitionTitle: "Hackathon 2026" }).payload.body;
    expect(body).toBe(
      `Ban tổ chức cuộc thi “Hackathon 2026” chưa xác minh được trường và MSSV của bạn. Xác minh bằng email trường, hoặc sửa trường và MSSV rồi nhờ Ban tổ chức xét lại. Lý do: ${REASON}`,
    );
    expect(body).not.toContain("chưa thể tạo hoặc vào đội");
  });

  it.each([
    [null, "Quản trị viên đã xác minh trường và MSSV của bạn."],
    ["Hackathon 2026", "Ban tổ chức cuộc thi “Hackathon 2026” đã xác minh trường và MSSV của bạn."],
  ])("xác minh trong phạm vi %s: không gửi ghi chú nội bộ", (competitionTitle, body) => {
    const { payload } = decided({ decision: "VERIFY", reason: "Đã xem thẻ", competitionTitle });
    expect(payload.type).toBe("STUDENT_VERIFIED");
    expect(payload.body).toBe(body);
  });

  it("sinh viên chỉ nhận trong ứng dụng", () => {
    expect(deliveryChannels("STUDENT", decided().payload.eventGroup, [])).toEqual(["IN_APP"]);
  });
});
