// Dữ liệu tổng hợp cho kiểm thử tải (T-070): người dùng, phiên đăng nhập, đồng ý xử lý dữ liệu và các
// phòng thảo luận 1-1, mỗi phòng hai người. Chỉ ghi vào CSDL cục bộ (assertLocalTarget ở nơi gọi).
import { createHash, randomBytes, randomUUID } from "node:crypto";

import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";

const HOUR_MS = 3_600_000;
const ROOM_LIFETIME_MS = 55 * 60_000;
const CHOICE_MS = 90_000;
const BATCH = 1000;
const ALIASES = ["Cú Công nghệ", "Sáo Kinh doanh"];

const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");

async function insertAll(model, rows) {
  for (let start = 0; start < rows.length; start += BATCH) {
    await model.createMany({ data: rows.slice(start, start + BATCH) });
  }
}

/**
 * Kết thúc mọi phòng thử tải còn mở (trường mã LOAD) từ mức hoặc lượt trước. Phòng cũ còn DISCUSSING thì
 * tiến trình Realtime mới phải quét, đánh dấu mất kết nối và gợi mở cho chúng trong lúc đo, nên các mức
 * không còn cùng điều kiện (T-124). Trả số phòng đã kết thúc.
 */
export async function closeLoadRooms(prisma) {
  const { count } = await prisma.dropRoom.updateMany({
    where: {
      closedAt: null,
      session: { competition: { organizerUnit: { university: { code: "LOAD" } } } },
    },
    data: { status: "ENDED_EARLY", closedAt: new Date() },
  });
  return count;
}

/**
 * Tạo `users` người dùng (số chẵn) ghép thành `users / 2` phòng trong một phiên ghép đội.
 * Trả mảng `{ token, roomId, userId }`; chỉ token thô nằm ở đây, CSDL chỉ giữ băm SHA-256.
 */
export async function createFixtures(prisma, users) {
  if (!Number.isInteger(users) || users < 2 || users % 2 !== 0) {
    throw new Error("Số người dùng phải là số chẵn từ 2 trở lên.");
  }
  const tag = randomBytes(4).toString("hex");
  const now = new Date();
  const university =
    (await prisma.university.findFirst({ where: { code: "LOAD" } })) ??
    (await prisma.university.create({ data: { code: "LOAD", name: "Trường thử tải" } }));
  const owner = await prisma.user.create({
    data: {
      email: `load-owner-${tag}@vku.udn.vn`,
      fullName: "Chủ thử tải",
      authProvider: "GOOGLE",
      providerSubject: `load-owner-${tag}`,
      verificationStatus: "DOMAIN_VERIFIED",
      accountStatus: "ACTIVE",
    },
  });
  const unit = await prisma.organizerUnit.create({
    data: {
      universityId: university.id,
      name: `CLB thử tải ${tag}`,
      unitType: "CLUB",
      contactUserId: owner.id,
      contactName: "Đại diện",
      contactEmail: "clb@udn.vn",
    },
  });
  const competition = await prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: `thu-tai-${tag}`,
      title: `Cuộc thi thử tải ${tag}`,
      template: "HACKATHON_48H",
      registrationDeadline: new Date(now.getTime() + 24 * HOUR_MS),
      minTeamSize: 2,
      maxTeamSize: 4,
      createdById: owner.id,
    },
  });
  const session = await prisma.dropSession.create({
    data: {
      competitionId: competition.id,
      startsAt: new Date(now.getTime() - 5 * 60_000),
      status: "DISCUSSING",
      promptSnapshot: "Kịch bản thử tải.",
    },
  });

  const people = Array.from({ length: users }, (_, index) => ({
    index,
    userId: randomUUID(),
    token: randomBytes(32).toString("base64url"),
    roomId: randomUUID(),
    participantId: randomUUID(),
    registrationId: randomUUID(),
  }));
  const discussionEndsAt = new Date(now.getTime() + ROOM_LIFETIME_MS);

  await insertAll(
    prisma.user,
    people.map((p) => ({
      id: p.userId,
      email: `load-${tag}-${p.index}@vku.udn.vn`,
      fullName: `Người dùng thử tải ${p.index}`,
      authProvider: "GOOGLE",
      providerSubject: `load-${tag}-${p.index}`,
      verificationStatus: "DOMAIN_VERIFIED",
      accountStatus: "ACTIVE",
      universityId: university.id,
    })),
  );
  await insertAll(
    prisma.authSession,
    people.map((p) => ({
      userId: p.userId,
      tokenHash: sha256(p.token),
      csrfSecretHash: sha256(`csrf-${p.token}`),
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + HOUR_MS),
      absoluteExpiresAt: new Date(now.getTime() + 24 * HOUR_MS),
    })),
  );
  await insertAll(
    prisma.consentRecord,
    people.map((p) => ({
      userId: p.userId,
      purpose: "CHAT_HISTORY",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    })),
  );
  await insertAll(
    prisma.dropRoom,
    people
      .filter((p) => p.index % 2 === 0)
      .map((p) => ({
        id: p.roomId,
        sessionId: session.id,
        kind: "ONE_ON_ONE",
        status: "DISCUSSING",
        discussionEndsAt,
        choiceEndsAt: new Date(discussionEndsAt.getTime() + CHOICE_MS),
      })),
  );
  // Người lẻ dùng chung phòng với người chẵn đứng trước.
  for (const p of people) if (p.index % 2 === 1) p.roomId = people[p.index - 1].roomId;
  await insertAll(
    prisma.dropRegistration,
    people.map((p) => ({
      id: p.registrationId,
      sessionId: session.id,
      userId: p.userId,
      kind: "INDIVIDUAL",
      universityId: university.id,
      statement: `Nhận định của người thử tải ${p.index}`,
      primaryAxis: "TECH_DATA",
      filterStatus: "ACCEPTED",
      confirmedAt: now,
    })),
  );
  await insertAll(
    prisma.dropParticipant,
    people.map((p) => ({
      id: p.participantId,
      sessionId: session.id,
      roomId: p.roomId,
      userId: p.userId,
      registrationId: p.registrationId,
      side: "SOLO",
      alias: ALIASES[p.index % 2],
      isDecider: true,
    })),
  );
  return people.map((p) => ({ token: p.token, roomId: p.roomId, userId: p.userId }));
}
