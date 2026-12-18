// Test tích hợp schema Phiên ghép đội (T-034) trên PostgreSQL thật.
// Tạo schema tạm, áp toàn bộ migration bằng `prisma migrate deploy`, kiểm tra không drift, is_trial và
// random_seed, các CHECK, UNIQUE, partial UNIQUE, FK ghép (participant_id, room_id) và ON DELETE
// RESTRICT/CASCADE/SET NULL theo docs/design/03-thiet-ke-csdl.md.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createPrismaClient, type PrismaClient } from "./client";

const run = promisify(execFile);
const packageDir = fileURLToPath(new URL("..", import.meta.url));
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const baseUrl = process.env.DATABASE_URL;
if (!baseUrl) {
  throw new Error(
    "Thiếu DATABASE_URL cho test tích hợp. Chạy `docker compose up -d postgres` và tạo .env từ .env.example.",
  );
}

const schemaName = `it_t034_${randomBytes(4).toString("hex")}`;
const testUrl = (() => {
  const url = new URL(baseUrl);
  url.searchParams.set("schema", schemaName);
  return url.toString();
})();

async function prismaCli(args: readonly string[]) {
  // shell: true để Windows tìm được prisma.cmd; đối số đều là hằng trong test, không có đầu vào ngoài.
  return run("pnpm", ["exec", "prisma", ...args], {
    cwd: packageDir,
    env: { ...process.env, DATABASE_URL: testUrl },
    shell: process.platform === "win32",
  });
}

let prisma: PrismaClient;

beforeAll(async () => {
  await prismaCli(["migrate", "deploy"]);
  prisma = createPrismaClient(testUrl);
}, 120_000);

afterAll(async () => {
  if (prisma) {
    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    await prisma.$disconnect();
  }
});

let counter = 0;
const nextSeq = () => {
  counter += 1;
  return counter;
};

const STARTS_AT = new Date("2027-01-15T13:00:00Z"); // 20:00 GMT+7
const DISCUSSION_ENDS_AT = new Date("2027-01-15T13:10:00Z");
const CHOICE_ENDS_AT = new Date("2027-01-15T13:11:30Z");
const PURGE_AFTER = new Date("2027-04-15T13:00:00Z");

/** Dựng trường, người dùng, đơn vị tổ chức, cuộc thi và một đội để gắn dữ liệu phiên. */
async function createFixture() {
  const n = nextSeq();
  const university = await prisma.university.create({
    data: { code: `T034U${n}`, name: `Trường T034 ${n}` },
  });
  const owner = await createUser(university.id);
  const unit = await prisma.organizerUnit.create({
    data: {
      universityId: university.id,
      name: `Đơn vị T034 ${n}`,
      unitType: "CLUB",
      contactUserId: owner.id,
      contactName: `Đại diện ${n}`,
      contactEmail: `t034.unit${n}@udn.vn`,
      status: "APPROVED",
    },
  });
  const competition = await prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: `t034-cuoc-thi-${n}`,
      title: `Cuộc thi T034 ${n}`,
      template: "HACKATHON_48H",
      registrationDeadline: new Date("2027-01-01T12:00:00Z"),
      minTeamSize: 2,
      maxTeamSize: 4,
      createdById: owner.id,
    },
  });
  const team = await prisma.team.create({
    data: { competitionId: competition.id, name: `Đội T034 ${n}`, source: "DIRECT" },
  });
  return { university, owner, competition, team };
}

async function createUser(universityId: string) {
  const n = nextSeq();
  return prisma.user.create({
    data: {
      email: `t034.user${n}@example.com`,
      fullName: `Người dùng T034 ${n}`,
      authProvider: "GOOGLE",
      providerSubject: `t034:${n}`,
      verificationStatus: "DOMAIN_VERIFIED",
      universityId,
    },
  });
}

async function createSession(competitionId: string, overrides: Record<string, unknown> = {}) {
  return prisma.dropSession.create({
    data: {
      competitionId,
      startsAt: STARTS_AT,
      promptSnapshot: "Làm sao giảm rác thải nhựa ở chợ truyền thống Đà Nẵng?",
      ...overrides,
    },
  });
}

async function createRegistration(
  sessionId: string,
  userId: string,
  universityId: string,
  overrides: Record<string, unknown> = {},
) {
  return prisma.dropRegistration.create({
    data: {
      sessionId,
      userId,
      universityId,
      kind: "INDIVIDUAL",
      statement: "Thiếu dữ liệu mở về lượng rác theo từng chợ nên khó đo hiệu quả.",
      primaryAxis: "TECH_DATA",
      ...overrides,
    },
  });
}

async function createRoom(sessionId: string, overrides: Record<string, unknown> = {}) {
  return prisma.dropRoom.create({
    data: {
      sessionId,
      kind: "ONE_ON_ONE",
      discussionEndsAt: DISCUSSION_ENDS_AT,
      choiceEndsAt: CHOICE_ENDS_AT,
      ...overrides,
    },
  });
}

async function createParticipant(
  sessionId: string,
  roomId: string,
  userId: string,
  overrides: Record<string, unknown> = {},
) {
  const n = nextSeq();
  return prisma.dropParticipant.create({
    data: {
      sessionId,
      roomId,
      userId,
      side: "SOLO",
      alias: `Cú Công nghệ ${n}`,
      isDecider: true,
      ...overrides,
    },
  });
}

/** Phiên có một phòng 1-1 và hai người quyết định. */
async function createRoomWithPair() {
  const fx = await createFixture();
  const session = await createSession(fx.competition.id);
  const room = await createRoom(session.id);
  const [userA, userB] = await Promise.all([
    createUser(fx.university.id),
    createUser(fx.university.id),
  ]);
  const a = await createParticipant(session.id, room.id, userA.id);
  const b = await createParticipant(session.id, room.id, userB.id);
  return { ...fx, session, room, a, b };
}

describe("migration Phiên ghép đội (T-034)", () => {
  it("khớp hoàn toàn với schema Prisma (không drift)", async () => {
    const result = await prismaCli([
      "migrate",
      "diff",
      "--from-config-datasource",
      "--to-schema",
      "prisma/schema",
      "--exit-code",
    ]);

    expect(result.stdout).not.toMatch(/\[\+\]|\[-\]|\[\*\]/);
  });

  it("tạo đủ 7 bảng, có is_trial BOOLEAN NOT NULL DEFAULT FALSE và random_seed BIGINT NULL", async () => {
    const tables = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = $1`,
      schemaName,
    );
    expect(tables.map((r) => r.table_name)).toEqual(
      expect.arrayContaining([
        "drop_sessions",
        "drop_registrations",
        "drop_rooms",
        "drop_participants",
        "drop_messages",
        "drop_reveal_choices",
        "saved_connections",
      ]),
    );

    const columns = await prisma.$queryRawUnsafe<
      { column_name: string; data_type: string; is_nullable: string; column_default: string }[]
    >(
      `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = 'drop_sessions'
         AND column_name IN ('is_trial', 'random_seed')`,
      schemaName,
    );
    const byName = new Map(columns.map((c) => [c.column_name, c]));
    expect(byName.get("is_trial")).toMatchObject({
      data_type: "boolean",
      is_nullable: "NO",
      column_default: "false",
    });
    expect(byName.get("random_seed")).toMatchObject({ data_type: "bigint", is_nullable: "YES" });
  });

  it("có đủ chỉ mục theo Tab 3, gồm partial index thống kê bỏ phiên thử", async () => {
    const rows = await prisma.$queryRawUnsafe<{ indexname: string; indexdef: string }[]>(
      `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = $1`,
      schemaName,
    );
    const defs = new Map(rows.map((r) => [r.indexname, r.indexdef]));

    expect(defs.get("idx_drop_sessions_stats")).toMatch(
      /\(competition_id\) WHERE \(is_trial = false\)/i,
    );
    expect(defs.get("idx_drop_sessions_status_start")).toMatch(/\(status, starts_at\)/);
    expect(defs.get("drop_sessions_competition_id_starts_at_batch_key")).toMatch(
      /UNIQUE.*\(competition_id, starts_at, batch\)/,
    );
    expect(defs.get("ux_drop_reg_team")).toMatch(
      /UNIQUE.*\(session_id, team_id\) WHERE \(team_id IS NOT NULL\)/,
    );
    expect(defs.get("ux_drop_room_team")).toMatch(
      /UNIQUE.*\(session_id, team_id\) WHERE \(team_id IS NOT NULL\)/,
    );
    for (const name of [
      "idx_drop_reg_session",
      "idx_drop_reg_user",
      "idx_drop_rooms_session",
      "idx_drop_participants_user",
      "idx_drop_messages_room_time",
      "idx_drop_messages_purge",
      "idx_saved_conn_expiry",
      "drop_participants_id_room_id_key",
      "drop_participants_session_id_user_id_key",
      "drop_participants_room_id_user_id_key",
      "drop_participants_room_id_alias_key",
      "saved_connections_room_id_key",
    ]) {
      expect(defs.has(name), name).toBe(true);
    }
  });

  it("tin nhắn (RESTRICT) và lựa chọn (CASCADE) chỉ dùng FK ghép (participant_id, room_id), không có FK đơn participant_id", async () => {
    const fks = await prisma.$queryRawUnsafe<{ table_name: string; def: string }[]>(
      `SELECT t.relname AS table_name, pg_get_constraintdef(c.oid) AS def
       FROM pg_constraint c
       JOIN pg_class t ON t.oid = c.conrelid
       JOIN pg_class ref ON ref.oid = c.confrelid
       JOIN pg_namespace n ON n.oid = t.relnamespace
       WHERE n.nspname = $1 AND c.contype = 'f' AND ref.relname = 'drop_participants'`,
      schemaName,
    );

    // Tin nhắn giữ RESTRICT để không mất tin chưa đến hạn hoặc bằng chứng (QT11, D15); lựa chọn thì CASCADE.
    for (const [table, onDelete] of [
      ["drop_messages", "RESTRICT"],
      ["drop_reveal_choices", "CASCADE"],
    ] as const) {
      const defs = fks.filter((fk) => fk.table_name === table).map((fk) => fk.def);
      expect(defs).toHaveLength(1);
      expect(defs[0]).toMatch(
        /FOREIGN KEY \(participant_id, room_id\) REFERENCES (?:"?[^".]+"?\.)?drop_participants\(id, room_id\)/i,
      );
      expect(defs[0]).toMatch(new RegExp(`ON DELETE ${onDelete}`, "i"));
      expect(defs[0]).not.toMatch(/MATCH FULL/i);
    }
  });

  it("sinh khóa chính UUIDv7 cho các bảng có cột id", async () => {
    const { session, room, a, university } = await createRoomWithPair();
    const registration = await createRegistration(session.id, a.userId, university.id);
    const message = await prisma.dropMessage.create({
      data: {
        roomId: room.id,
        participantId: a.id,
        kind: "USER",
        body: "Chào",
        purgeAfter: PURGE_AFTER,
      },
    });
    const connection = await prisma.savedConnection.create({
      data: { roomId: room.id, expiresAt: PURGE_AFTER },
    });

    for (const id of [session.id, registration.id, room.id, a.id, message.id, connection.id]) {
      expect(id).toMatch(UUID_V7);
    }
  });
});

describe("ràng buộc drop_sessions", () => {
  it("mặc định, UNIQUE (competition_id, starts_at, batch), CHECK batch/status, random_seed BIGINT và RESTRICT", async () => {
    const { competition, team } = await createFixture();
    // Bỏ đội mẫu để phép xóa cuộc thi ở cuối chỉ còn bị phiên chặn.
    await prisma.team.delete({ where: { id: team.id } });

    const main = await createSession(competition.id);
    expect(main).toMatchObject({ batch: 0, status: "SCHEDULED", isTrial: false, randomSeed: null });

    // Đợt bổ sung 20:05 cùng giờ bắt đầu là batch 1; trùng batch thì lỗi.
    await expect(createSession(competition.id, { batch: 1 })).resolves.toBeDefined();
    await expect(createSession(competition.id)).rejects.toThrow(/Unique constraint/);
    await expect(
      createSession(competition.id, { startsAt: new Date("2027-01-16T13:00:00Z"), batch: 2 }),
    ).rejects.toThrow(/drop_sessions_batch_check/);
    await expect(
      createSession(competition.id, { startsAt: new Date("2027-01-17T13:00:00Z"), status: "OPEN" }),
    ).rejects.toThrow(/drop_sessions_status_check/);

    // Phiên thử và hạt giống ghép phòng vượt phạm vi số nguyên 53 bit của JavaScript.
    const seed = 9_007_199_254_740_993n;
    const trial = await createSession(competition.id, {
      startsAt: new Date("2027-01-18T09:30:00Z"),
      isTrial: true,
      randomSeed: seed,
      status: "CLOSED",
      postponedReason: "NO_ROOM_MATCHED",
    });
    const reloaded = await prisma.dropSession.findUniqueOrThrow({ where: { id: trial.id } });
    expect(reloaded.isTrial).toBe(true);
    expect(reloaded.randomSeed).toBe(seed);

    // RESTRICT: không xóa được cuộc thi khi đã có phiên.
    await expect(prisma.competition.delete({ where: { id: competition.id } })).rejects.toThrow(
      /drop_sessions_competition_id_fkey/,
    );
  });
});

describe("ràng buộc drop_registrations", () => {
  it("CHECK kind/team, độ dài nhận định, mảng, Cổng lọc, mã lý do và UNIQUE theo phiên", async () => {
    const { competition, university, team } = await createFixture();
    const session = await createSession(competition.id);
    const users = await Promise.all(Array.from({ length: 4 }, () => createUser(university.id)));
    const userId = () => {
      const user = users.shift();
      if (user === undefined) throw new Error("Hết người dùng mẫu");
      return user.id;
    };
    const solo = userId();

    const registration = await createRegistration(session.id, solo, university.id, {
      statement: "a".repeat(250),
      secondaryAxis: "BUSINESS_MODEL",
    });
    expect(registration).toMatchObject({ filterStatus: "PENDING", hasPriority: false });

    // Mỗi người một bản đăng ký mỗi phiên.
    await expect(createRegistration(session.id, solo, university.id)).rejects.toThrow(
      /Unique constraint/,
    );

    const other = userId();
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ statement: "a".repeat(251) }, /drop_registrations_statement_length_check/],
      [{ kind: "GROUP" }, /drop_registrations_kind_check/],
      [{ kind: "TEAM" }, /drop_registrations_team_matches_kind_check/],
      [{ teamId: team.id }, /drop_registrations_team_matches_kind_check/],
      [{ primaryAxis: "DESIGN" }, /drop_registrations_primary_axis_check/],
      [{ secondaryAxis: "DESIGN" }, /drop_registrations_secondary_axis_check/],
      [{ secondaryAxis: "TECH_DATA" }, /drop_registrations_secondary_axis_differs_check/],
      [{ filterStatus: "WAITING" }, /drop_registrations_filter_status_check/],
      [{ rejectReason: ["TOO_SHORT", "SPAM"] }, /drop_registrations_reject_reason_check/],
    ];
    for (const [overrides, error] of cases) {
      await expect(createRegistration(session.id, other, university.id, overrides)).rejects.toThrow(
        error,
      );
    }
    // Phần tử NULL trong mảng lý do bị chặn (Prisma Client không gửi được NULL trong mảng, dùng SQL).
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "${schemaName}"."drop_registrations" SET "reject_reason" = ARRAY['TOO_SHORT', NULL] WHERE "id" = $1::uuid`,
        registration.id,
      ),
    ).rejects.toThrow(/drop_registrations_reject_reason_check/);

    const rejected = await createRegistration(session.id, other, university.id, {
      filterStatus: "REJECTED",
      rejectReason: ["TOO_SHORT", "COPIED_PROMPT"],
    });
    expect(rejected.rejectReason).toEqual(["TOO_SHORT", "COPIED_PROMPT"]);

    // Một đội một bản đăng ký mỗi phiên (partial UNIQUE ux_drop_reg_team).
    await createRegistration(session.id, userId(), university.id, {
      kind: "TEAM",
      teamId: team.id,
    });
    await expect(
      createRegistration(session.id, userId(), university.id, { kind: "TEAM", teamId: team.id }),
    ).rejects.toThrow(/Unique constraint/);

    // RESTRICT tới teams; CASCADE khi xóa phiên.
    await expect(prisma.team.delete({ where: { id: team.id } })).rejects.toThrow(
      /drop_registrations_team_id_fkey/,
    );
    await prisma.dropSession.delete({ where: { id: session.id } });
    expect(await prisma.dropRegistration.count({ where: { sessionId: session.id } })).toBe(0);
  });
});

describe("ràng buộc drop_rooms và drop_participants", () => {
  it("CHECK kind/team, status, outcome; một đội một phòng mỗi phiên; created_team SET NULL", async () => {
    const { competition, team } = await createFixture();
    const session = await createSession(competition.id);

    const room = await createRoom(session.id);
    expect(room).toMatchObject({ status: "DISCUSSING", outcome: null, promptCursor: 0 });

    await expect(createRoom(session.id, { kind: "TEAM_CANDIDATE" })).rejects.toThrow(
      /drop_rooms_team_matches_kind_check/,
    );
    await expect(createRoom(session.id, { teamId: team.id })).rejects.toThrow(
      /drop_rooms_team_matches_kind_check/,
    );
    await expect(createRoom(session.id, { kind: "GROUP" })).rejects.toThrow(
      /drop_rooms_kind_check/,
    );
    await expect(createRoom(session.id, { status: "OPEN" })).rejects.toThrow(
      /drop_rooms_status_check/,
    );
    await expect(createRoom(session.id, { outcome: "REVEAL" })).rejects.toThrow(
      /drop_rooms_outcome_check/,
    );

    await createRoom(session.id, { kind: "TEAM_CANDIDATE", teamId: team.id });
    await expect(
      createRoom(session.id, { kind: "TEAM_CANDIDATE", teamId: team.id }),
    ).rejects.toThrow(/Unique constraint/);

    // Đội lập từ phòng 1-1: xóa đội thì phòng giữ lại, created_team_id về NULL.
    const formed = await prisma.team.create({
      data: { competitionId: competition.id, name: "Đội lập từ phòng", source: "DROP_SESSION" },
    });
    await prisma.dropRoom.update({
      where: { id: room.id },
      data: { outcome: "TEAM_FORMED", createdTeamId: formed.id },
    });
    await prisma.team.delete({ where: { id: formed.id } });
    const kept = await prisma.dropRoom.findUniqueOrThrow({ where: { id: room.id } });
    expect(kept.createdTeamId).toBeNull();

    // RESTRICT: không xóa được đội đang có phòng Đội–ứng viên.
    await expect(prisma.team.delete({ where: { id: team.id } })).rejects.toThrow(
      /drop_rooms_team_id_fkey/,
    );
  });

  it("mỗi người một phòng mỗi phiên, bí danh duy nhất trong phòng, CHECK side, registration SET NULL", async () => {
    const { session, room, a, university } = await createRoomWithPair();
    const other = await createRoom(session.id);

    // Cùng người vào phòng khác trong cùng phiên -> lỗi (UNIQUE session_id, user_id).
    await expect(createParticipant(session.id, other.id, a.userId)).rejects.toThrow(
      /Unique constraint/,
    );
    const newcomer = await createUser(university.id);
    await expect(
      createParticipant(session.id, room.id, newcomer.id, { alias: a.alias }),
    ).rejects.toThrow(/Unique constraint/);
    await expect(
      createParticipant(session.id, other.id, newcomer.id, { side: "HOST" }),
    ).rejects.toThrow(/drop_participants_side_check/);

    // Xóa bản đăng ký thì tư cách trong phòng còn, registration_id về NULL.
    const registration = await createRegistration(session.id, newcomer.id, university.id);
    const joined = await createParticipant(session.id, other.id, newcomer.id, {
      registrationId: registration.id,
    });
    await prisma.dropRegistration.delete({ where: { id: registration.id } });
    const reloaded = await prisma.dropParticipant.findUniqueOrThrow({ where: { id: joined.id } });
    expect(reloaded.registrationId).toBeNull();

    // RESTRICT tới users.
    await expect(prisma.user.delete({ where: { id: newcomer.id } })).rejects.toThrow(
      /drop_participants_user_id_fkey/,
    );

    // Xóa phiên (CASCADE) kéo theo phòng và người tham gia của phiên.
    await prisma.dropSession.delete({ where: { id: session.id } });
    expect(await prisma.dropRoom.count({ where: { sessionId: session.id } })).toBe(0);
    expect(await prisma.dropParticipant.count({ where: { sessionId: session.id } })).toBe(0);
  });

  it("session_id của người tham gia phải trùng phiên của phòng (FK ghép), không né được UNIQUE (session_id, user_id)", async () => {
    const { session, room, a, competition, university } = await createRoomWithPair();
    const roomA2 = await createRoom(session.id);
    const sessionB = await createSession(competition.id, { batch: 1 });

    // U1 đã ở phòng A1 của phiên A; khai session_id = B để vào phòng A2 (cũng thuộc phiên A) -> bị chặn.
    await expect(createParticipant(sessionB.id, roomA2.id, a.userId)).rejects.toThrow(
      /drop_participants_room_id_session_id_fkey/,
    );
    expect(await prisma.dropParticipant.count({ where: { userId: a.userId } })).toBe(1);

    // Người mới cũng không được gắn session_id khác phiên của phòng.
    const newcomer = await createUser(university.id);
    await expect(createParticipant(sessionB.id, room.id, newcomer.id)).rejects.toThrow(
      /drop_participants_room_id_session_id_fkey/,
    );

    // Đúng phiên của phòng thì hợp lệ.
    await expect(createParticipant(session.id, roomA2.id, newcomer.id)).resolves.toMatchObject({
      sessionId: session.id,
      roomId: roomA2.id,
    });
  });

  it("xóa phòng (khi không còn tin) kéo theo người tham gia qua FK ghép", async () => {
    const { session, room } = await createRoomWithPair();
    await prisma.dropRoom.delete({ where: { id: room.id } });
    expect(await prisma.dropParticipant.count({ where: { roomId: room.id } })).toBe(0);
    await prisma.dropSession.delete({ where: { id: session.id } });
    expect(await prisma.dropRoom.count({ where: { sessionId: session.id } })).toBe(0);
    expect(await prisma.dropParticipant.count({ where: { sessionId: session.id } })).toBe(0);
  });
});

describe("ràng buộc drop_messages, drop_reveal_choices và saved_connections", () => {
  it("tin hệ thống không có người gửi, tin USER phải có; người gửi phải ở đúng phòng; body ≤ 1000; RESTRICT khi xóa", async () => {
    const { session, room, a, university } = await createRoomWithPair();
    const message = (overrides: Record<string, unknown>) =>
      prisma.dropMessage.create({
        data: {
          roomId: room.id,
          kind: "USER",
          body: "Mình mạnh về dữ liệu.",
          purgeAfter: PURGE_AFTER,
          ...overrides,
        },
      });

    const system = await message({ kind: "SYSTEM_PROMPT", body: "Câu gợi mở 1" });
    expect(system).toMatchObject({
      participantId: null,
      isPinned: false,
      piiFlagged: false,
      isHidden: false,
    });
    await expect(message({ participantId: a.id })).resolves.toBeDefined();

    await expect(message({})).rejects.toThrow(/drop_messages_participant_matches_kind_check/);
    await expect(message({ kind: "SYSTEM_NOTICE", participantId: a.id })).rejects.toThrow(
      /drop_messages_participant_matches_kind_check/,
    );
    await expect(message({ kind: "BOT" })).rejects.toThrow(/drop_messages_kind_check/);
    await expect(message({ participantId: a.id, body: "a".repeat(1001) })).rejects.toThrow(
      /drop_messages_body_length_check/,
    );

    // FK ghép: người ở phòng khác không gửi được vào phòng này.
    const otherRoom = await createRoom(session.id);
    const outsiderUser = await createUser(university.id);
    const outsider = await createParticipant(session.id, otherRoom.id, outsiderUser.id);
    await expect(message({ participantId: outsider.id })).rejects.toThrow(
      /drop_messages_participant_id_room_id_fkey/,
    );

    // RESTRICT (QT11, D15): còn tin thì không xóa được phòng, người tham gia hay phiên.
    await expect(prisma.dropRoom.delete({ where: { id: room.id } })).rejects.toThrow(
      /drop_messages_room_id_fkey/,
    );
    await expect(prisma.dropParticipant.delete({ where: { id: a.id } })).rejects.toThrow(
      /drop_messages_participant_id_room_id_fkey/,
    );
    await expect(prisma.dropSession.delete({ where: { id: session.id } })).rejects.toThrow(
      /drop_messages_room_id_fkey|drop_messages_participant_id_room_id_fkey/,
    );
    expect(await prisma.dropMessage.count({ where: { roomId: room.id } })).toBe(2);

    // Chỉ kiểm hành vi FK: khi phòng không còn tin thì CASCADE xóa được người tham gia.
    // Không mô tả Worker D15: Worker chỉ dọn tin đến hạn purge_after, bỏ qua tin có báo cáo
    // OPEN/AUTO_HIDDEN và giữ metadata drop_rooms để truy vết, kiểm toán.
    await prisma.dropMessage.deleteMany({ where: { roomId: { in: [room.id, otherRoom.id] } } });
    await prisma.dropRoom.delete({ where: { id: room.id } });
    expect(await prisma.dropParticipant.count({ where: { roomId: room.id } })).toBe(0);
  });

  it("mỗi người quyết định một lựa chọn, đúng phòng, CHECK choice", async () => {
    const { session, room, a, b } = await createRoomWithPair();
    const choose = (participantId: string, choice: string, roomId = room.id) =>
      prisma.dropRevealChoice.create({ data: { roomId, participantId, choice } });

    await choose(a.id, "REVEAL");
    await choose(b.id, "SAVE_CONNECTION");
    await expect(choose(a.id, "END")).rejects.toThrow(/Unique constraint/);

    const otherRoom = await createRoom(session.id);
    await expect(choose(a.id, "END", otherRoom.id)).rejects.toThrow(
      /drop_reveal_choices_participant_id_room_id_fkey/,
    );

    await prisma.dropRevealChoice.delete({
      where: { roomId_participantId: { roomId: room.id, participantId: b.id } },
    });
    await expect(choose(b.id, "MAYBE")).rejects.toThrow(/drop_reveal_choices_choice_check/);
  });

  it("mỗi phòng một kênh kết nối, CHECK status, chặn xóa phòng còn kênh (RESTRICT)", async () => {
    const { room } = await createRoomWithPair();
    const create = (overrides: Record<string, unknown> = {}) =>
      prisma.savedConnection.create({
        data: { roomId: room.id, expiresAt: new Date("2027-01-22T13:11:30Z"), ...overrides },
      });

    const connection = await create();
    expect(connection).toMatchObject({ status: "OPEN", closedAt: null });
    await expect(create()).rejects.toThrow(/Unique constraint/);
    await expect(
      prisma.savedConnection.update({ where: { id: connection.id }, data: { status: "PAUSED" } }),
    ).rejects.toThrow(/saved_connections_status_check/);

    await expect(prisma.dropRoom.delete({ where: { id: room.id } })).rejects.toThrow(
      /saved_connections_room_id_fkey/,
    );
  });

  it("T-099: teams.created_from_room_id tham chiếu drop_rooms (FK hợp lệ, ON DELETE SET NULL, giữ dữ liệu đội cũ)", async () => {
    const { competition, team: legacyTeam } = await createFixture();
    const session = await createSession(competition.id);
    const room = await createRoom(session.id);

    // Đội cũ không gắn phòng nguồn vẫn hợp lệ sau migration.
    expect(legacyTeam.createdFromRoomId).toBeNull();

    // Từ chối FK trỏ tới phòng không tồn tại.
    await expect(
      prisma.team.create({
        data: {
          competitionId: competition.id,
          name: `Đội FK lỗi ${nextSeq()}`,
          source: "DROP_SESSION",
          createdFromRoomId: "01940000-0000-7000-8000-000000000099",
        },
      }),
    ).rejects.toThrow(/teams_created_from_room_id_fkey/);

    // Tạo đội DROP_SESSION gắn đúng phòng nguồn và đối chiếu quan hệ hai chiều.
    const formedTeam = await prisma.team.create({
      data: {
        competitionId: competition.id,
        name: `Đội lập từ phòng ${nextSeq()}`,
        source: "DROP_SESSION",
        createdFromRoomId: room.id,
      },
      include: { createdFromRoom: { select: { id: true } } },
    });
    expect(formedTeam.createdFromRoomId).toBe(room.id);
    expect(formedTeam.createdFromRoom?.id).toBe(room.id);

    // Xóa phòng được phép xóa (không còn tin nhắn/kênh): FK đặt created_from_room_id = NULL, không xóa Team.
    await prisma.dropRoom.delete({ where: { id: room.id } });
    const afterDelete = await prisma.team.findUniqueOrThrow({ where: { id: formedTeam.id } });
    expect(afterDelete.id).toBe(formedTeam.id);
    expect(afterDelete.createdFromRoomId).toBeNull();
    expect(afterDelete.source).toBe("DROP_SESSION");
  });
});
