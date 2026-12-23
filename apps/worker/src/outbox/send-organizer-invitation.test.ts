import { createHash } from "node:crypto";
import type { OutboxEventModel, PrismaClient } from "@ud-nexus/db";
import type { SendMailInput } from "@ud-nexus/mailer";
import { describe, expect, it, vi } from "vitest";
import { createOrganizerInvitationConsumer } from "./send-organizer-invitation";
const invitationId = "018f0000-0000-7000-8000-000000000001";
const now = new Date("2026-12-15T12:00:00Z");
const event = {
  aggregateType: "INVITATION",
  aggregateId: invitationId,
  eventType: "SEND_ORGANIZER_INVITATION",
  payload: { invitationId },
} as unknown as OutboxEventModel;
const invitation = {
  id: invitationId,
  kind: "ORGANIZER_MEMBER",
  organizerUnitId: invitationId,
  competitionId: null,
  email: "member@example.test",
  memberRole: "COLLABORATOR",
  status: "PENDING",
  expiresAt: new Date(now.getTime() + 60_000),
  revokedAt: null,
  organizerUnit: { name: "Unit", status: "APPROVED" },
  competition: null,
};
/** Người được mời chưa có tài khoản: không có thông báo trong ứng dụng. */
const noAccount = { user: { findMany: vi.fn().mockResolvedValue([]) } };
describe("invitation delivery", () => {
  it("creates a new token on retry and stores only its hash", async () => {
    const updateMany = vi.fn((_arg: { data: { tokenHash: string } }) =>
      Promise.resolve({ count: 1 }),
    );
    const send = vi.fn((_input: SendMailInput): Promise<void> => Promise.resolve());
    const prisma = {
      invitation: { findUnique: vi.fn().mockResolvedValue(invitation), updateMany },
      ...noAccount,
    } as unknown as PrismaClient;
    const consumer = createOrganizerInvitationConsumer({
      prisma,
      mailer: { send, close: vi.fn() },
      webOrigin: "https://nexus.example.test",
      now: () => now,
    });
    await consumer(event);
    await consumer(event);
    const tokens = send.mock.calls.map(
      ([mail]) =>
        mail.text.match(/https:\/\/nexus\.example\.test\/invitations\/([A-Za-z0-9_-]+)/)?.[1],
    );
    expect(tokens[0]).toBeDefined();
    expect(tokens[0]).not.toBe(tokens[1]);
    expect(updateMany.mock.calls.map(([arg]) => arg.data.tokenHash)).toEqual(
      tokens.map((token) => createHash("sha256").update(token!).digest("hex")),
    );
    expect(JSON.stringify(event)).not.toContain(tokens[0]);
  });
  it("does not send when the conditional update loses a race", async () => {
    const send = vi.fn();
    const prisma = {
      invitation: {
        findUnique: vi.fn().mockResolvedValue(invitation),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      ...noAccount,
    } as unknown as PrismaClient;
    await createOrganizerInvitationConsumer({
      prisma,
      mailer: { send, close: vi.fn() },
      webOrigin: "https://nexus.example.test",
      now: () => now,
    })(event);
    expect(send).not.toHaveBeenCalled();
  });

  it("delivers a JUDGE invite using the shared one-time token flow", async () => {
    const judgeEvent = { ...event, eventType: "SEND_JUDGE_INVITATION" };
    const judgeInvitation = {
      ...invitation,
      kind: "JUDGE",
      organizerUnitId: null,
      competitionId: invitationId,
      memberRole: null,
      organizerUnit: null,
      competition: { title: "Hackathon" },
    };
    const send = vi.fn((_input: SendMailInput): Promise<void> => Promise.resolve());
    const prisma = {
      invitation: {
        findUnique: vi.fn().mockResolvedValue(judgeInvitation),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      ...noAccount,
    } as unknown as PrismaClient;
    await createOrganizerInvitationConsumer({
      prisma,
      mailer: { send, close: vi.fn() },
      webOrigin: "https://nexus.example.test",
      now: () => now,
    })(judgeEvent);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]?.[0].subject).toContain("hội đồng chấm");
    expect(send.mock.calls[0]?.[0].text).toContain("Hackathon");
  });

  it("delivers a MENTOR invite using the shared one-time token flow", async () => {
    const mentorEvent = { ...event, eventType: "SEND_MENTOR_INVITATION" };
    const mentorInvitation = {
      ...invitation,
      kind: "MENTOR",
      organizerUnitId: null,
      competitionId: invitationId,
      memberRole: null,
      organizerUnit: null,
      competition: { title: "AI Challenge" },
    };
    const send = vi.fn((_input: SendMailInput): Promise<void> => Promise.resolve());
    const prisma = {
      invitation: {
        findUnique: vi.fn().mockResolvedValue(mentorInvitation),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      ...noAccount,
    } as unknown as PrismaClient;
    await createOrganizerInvitationConsumer({
      prisma,
      mailer: { send, close: vi.fn() },
      webOrigin: "https://nexus.example.test",
      now: () => now,
    })(mentorEvent);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]?.[0].subject).toContain("cố vấn");
    expect(send.mock.calls[0]?.[0].text).toContain("AI Challenge");
  });

  it("delivers a COMPETITION_STAFF invite using the shared one-time token flow", async () => {
    const staffEvent = { ...event, eventType: "SEND_COMPETITION_STAFF_INVITATION" };
    const staffInvitation = {
      ...invitation,
      kind: "COMPETITION_STAFF",
      organizerUnitId: null,
      competitionId: invitationId,
      memberRole: "LEAD",
      organizerUnit: null,
      competition: { title: "AI Challenge" },
    };
    const send = vi.fn((_input: SendMailInput): Promise<void> => Promise.resolve());
    const prisma = {
      invitation: {
        findUnique: vi.fn().mockResolvedValue(staffInvitation),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      ...noAccount,
    } as unknown as PrismaClient;
    await createOrganizerInvitationConsumer({
      prisma,
      mailer: { send, close: vi.fn() },
      webOrigin: "https://nexus.example.test",
      now: () => now,
    })(staffEvent);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]?.[0].subject).toContain("Ban Tổ Chức cuộc thi");
    expect(send.mock.calls[0]?.[0].text).toContain("AI Challenge");
  });

  it("báo trong ứng dụng cho người đã có tài khoản, kể cả khi gửi thư lỗi, và không lưu token", async () => {
    const createMany = vi.fn((_arg: { data: object[]; skipDuplicates: boolean }) =>
      Promise.resolve({ count: 1 }),
    );
    const send = vi.fn((_input: SendMailInput) => Promise.reject(new Error("SMTP 421")));
    const prisma = {
      invitation: {
        findUnique: vi.fn().mockResolvedValue(invitation),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      user: { findMany: vi.fn().mockResolvedValue([{ id: "user-1" }]) },
      notification: { createMany },
    } as unknown as PrismaClient;
    const consumer = createOrganizerInvitationConsumer({
      prisma,
      mailer: { send, close: vi.fn() },
      webOrigin: "https://nexus.example.test",
      now: () => now,
    });

    await expect(consumer(event)).rejects.toThrow("SMTP 421");

    expect(createMany).toHaveBeenCalledOnce();
    const saved = createMany.mock.calls[0]![0];
    expect(saved).toMatchObject({
      skipDuplicates: true,
      data: [{ userId: "user-1", channel: "IN_APP", linkPath: "/invitations" }],
    });
    const token = send.mock.calls[0]![0].text.match(/invitations\/([A-Za-z0-9_-]+)/)![1]!;
    expect(JSON.stringify(saved)).not.toContain(token);
  });
});
