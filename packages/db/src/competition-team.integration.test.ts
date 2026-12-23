// Test tích hợp schema nhóm cuộc thi và đội (T-016) trên PostgreSQL thật.
// Tạo schema tạm, áp toàn bộ migration bằng `prisma migrate deploy`, kiểm tra không drift và các
// ràng buộc CHECK, UNIQUE, partial UNIQUE, FK ghép và ON DELETE RESTRICT/CASCADE/SET NULL.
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

const schemaName = `it_t016_${randomBytes(4).toString("hex")}`;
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

async function createUniversity(codePrefix = "UNI") {
  const n = nextSeq();
  return prisma.university.create({
    data: {
      code: `${codePrefix}${n}`,
      name: `Trường thử nghiệm ${n}`,
    },
  });
}

async function createUser(overrides: Record<string, unknown> = {}) {
  const n = nextSeq();
  return prisma.user.create({
    data: {
      email: `t016.user${n}@example.com`,
      fullName: `Người dùng T016 ${n}`,
      authProvider: "GOOGLE",
      providerSubject: `t016:${n}`,
      verificationStatus: "DOMAIN_VERIFIED",
      ...overrides,
    },
  });
}

async function createOrganizerUnit(
  universityId: string,
  contactUserId: string,
  overrides: Record<string, unknown> = {},
) {
  const n = nextSeq();
  return prisma.organizerUnit.create({
    data: {
      universityId,
      name: `Đơn vị tổ chức ${n}`,
      unitType: "CLUB",
      contactUserId,
      contactName: `Đại diện ${n}`,
      contactEmail: `unit${n}@udn.vn`,
      ...overrides,
    },
  });
}

async function createCompetition(
  organizerUnitId: string,
  createdById: string,
  overrides: Record<string, unknown> = {},
) {
  const n = nextSeq();
  return prisma.competition.create({
    data: {
      organizerUnitId,
      slug: `cuoc-thi-thu-${n}`,
      title: `Cuộc thi thử ${n}`,
      template: "HACKATHON_48H",
      registrationDeadline: new Date("2027-01-01T12:00:00Z"),
      minTeamSize: 2,
      maxTeamSize: 4,
      createdById,
      ...overrides,
    },
  });
}

async function createTeam(competitionId: string, overrides: Record<string, unknown> = {}) {
  const n = nextSeq();
  return prisma.team.create({
    data: {
      competitionId,
      name: `Đội thi ${n}`,
      source: "DIRECT",
      ...overrides,
    },
  });
}

describe("migration nhóm cuộc thi và đội (T-016)", () => {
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

  it("tạo đủ 7 bảng của T-016 và có cột teams.project_summary", async () => {
    const tables = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = $1 AND table_name <> '_prisma_migrations' ORDER BY table_name`,
      schemaName,
    );

    expect(tables.map((r) => r.table_name)).toEqual(
      expect.arrayContaining([
        "competitions",
        "organizer_members",
        "organizer_units",
        "rounds",
        "rubric_criteria",
        "team_members",
        "teams",
      ]),
    );

    const teamColumns = await prisma.$queryRawUnsafe<{ column_name: string }[]>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = 'teams'`,
      schemaName,
    );
    expect(teamColumns.map((c) => c.column_name)).toContain("project_summary");
  });

  it("có đủ chỉ mục LOWER() viết tay và partial unique index theo Tab 3", async () => {
    const rows = await prisma.$queryRawUnsafe<{ indexname: string; indexdef: string }[]>(
      `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname = ANY($2)`,
      schemaName,
      [
        "ux_organizer_units_university_name",
        "ux_teams_competition_name",
        "ux_teams_invite_code_active",
        "ux_teams_invite_link",
        "ux_team_members_active",
        "ux_one_team_per_competition",
        "ux_team_one_leader",
      ],
    );
    const defs = new Map(rows.map((r) => [r.indexname, r.indexdef]));

    expect(defs.get("ux_organizer_units_university_name")).toMatch(
      /UNIQUE.*university_id,\s*lower\(\(name\)/i,
    );
    expect(defs.get("ux_teams_competition_name")).toMatch(
      /UNIQUE.*competition_id,\s*lower\(\(name\)/i,
    );
    expect(defs.get("ux_teams_invite_code_active")).toMatch(
      /UNIQUE.*invite_code.*WHERE.*invite_code IS NOT NULL/i,
    );
    expect(defs.get("ux_teams_invite_link")).toMatch(
      /UNIQUE.*invite_link_token_hash.*WHERE.*invite_link_token_hash IS NOT NULL/i,
    );
    expect(defs.get("ux_team_members_active")).toMatch(
      /UNIQUE.*team_id,\s*user_id.*WHERE.*left_at IS NULL/i,
    );
    expect(defs.get("ux_one_team_per_competition")).toMatch(
      /UNIQUE.*competition_id,\s*user_id.*WHERE.*left_at IS NULL/i,
    );
    expect(defs.get("ux_team_one_leader")).toMatch(
      /UNIQUE.*team_id.*WHERE.*role.*LEADER.*left_at IS NULL/i,
    );
  });

  it("team_members chỉ dùng FK ghép tới teams(id, competition_id) ON DELETE CASCADE, không tạo FK đơn team_id", async () => {
    const fks = await prisma.$queryRawUnsafe<
      { conname: string; target_table: string; def: string }[]
    >(
      `SELECT c.conname, ref.relname AS target_table, pg_get_constraintdef(c.oid) AS def
       FROM pg_constraint c
       JOIN pg_class t ON t.oid = c.conrelid
       JOIN pg_class ref ON ref.oid = c.confrelid
       JOIN pg_namespace n ON n.oid = t.relnamespace
       WHERE n.nspname = $1 AND t.relname = 'team_members' AND c.contype = 'f'`,
      schemaName,
    );

    const teamFks = fks.filter((fk) => fk.target_table === "teams");
    expect(teamFks).toHaveLength(1);
    expect(teamFks[0]?.def).toMatch(
      /FOREIGN KEY \(team_id, competition_id\) REFERENCES (?:"?[^".]+"?\.)?teams\(id, competition_id\).*ON DELETE CASCADE/i,
    );

    const compFks = fks.filter((fk) => fk.target_table === "competitions");
    expect(compFks).toHaveLength(1);
    expect(compFks[0]?.def).toMatch(
      /FOREIGN KEY \(competition_id\) REFERENCES (?:"?[^".]+"?\.)?competitions\(id\).*ON DELETE RESTRICT/i,
    );
  });

  it("sinh khóa chính UUIDv7 cho các bảng có cột id", async () => {
    const uni = await createUniversity("UUID");
    const user = await createUser({ universityId: uni.id });
    const unit = await createOrganizerUnit(uni.id, user.id, { status: "APPROVED" });
    const comp = await createCompetition(unit.id, user.id);
    const round = await prisma.round.create({
      data: {
        competitionId: comp.id,
        seq: 1,
        name: "Vòng sơ loại",
        opensAt: new Date("2027-01-01T00:00:00Z"),
        submissionDeadline: new Date("2027-01-05T00:00:00Z"),
      },
    });
    const criterion = await prisma.rubricCriterion.create({
      data: {
        competitionId: comp.id,
        name: "Tính đổi mới",
        tieBreakPriority: 1,
        displayOrder: 1,
      },
    });
    const team = await createTeam(comp.id);
    const member = await prisma.teamMember.create({
      data: {
        teamId: team.id,
        competitionId: comp.id,
        userId: user.id,
        universityId: uni.id,
        role: "LEADER",
      },
    });

    for (const id of [unit.id, comp.id, round.id, criterion.id, team.id, member.id]) {
      expect(id).toMatch(UUID_V7);
    }
  });
});

describe("ràng buộc organizer_units và organizer_members", () => {
  it("kiểm tra unit_type, status, review_note bắt buộc khi NEEDS_INFO/REJECTED và tên duy nhất theo trường", async () => {
    const [uni1, uni2] = await Promise.all([createUniversity("OUA"), createUniversity("OUB")]);
    const user = await createUser({ universityId: uni1.id });

    const validUnit = await createOrganizerUnit(uni1.id, user.id, {
      name: "CLB Sáng Tạo",
      unitType: "YOUTH_UNION",
    });
    expect(validUnit.status).toBe("PENDING");

    // Cùng tên khác chữ hoa/thường trong cùng trường -> lỗi
    await expect(createOrganizerUnit(uni1.id, user.id, { name: "clb sáng tạo" })).rejects.toThrow(
      /ux_organizer_units_university_name|Unique constraint/,
    );

    // Cùng tên ở trường khác -> hợp lệ
    await expect(
      createOrganizerUnit(uni2.id, user.id, { name: "CLB Sáng Tạo" }),
    ).resolves.toBeDefined();

    // Vi phạm CHECK unit_type và status
    await expect(createOrganizerUnit(uni1.id, user.id, { unitType: "DEPARTMENT" })).rejects.toThrow(
      /organizer_units_unit_type_check/,
    );
    await expect(createOrganizerUnit(uni1.id, user.id, { status: "DRAFT" })).rejects.toThrow(
      /organizer_units_status_check/,
    );

    // NEEDS_INFO / REJECTED thiếu review_note hoặc chỉ khoảng trắng -> lỗi
    await expect(
      createOrganizerUnit(uni1.id, user.id, { status: "NEEDS_INFO", reviewNote: null }),
    ).rejects.toThrow(/organizer_units_review_note_required_check/);
    await expect(
      createOrganizerUnit(uni1.id, user.id, { status: "REJECTED", reviewNote: "   " }),
    ).rejects.toThrow(/organizer_units_review_note_required_check/);

    // NEEDS_INFO / REJECTED có review_note -> hợp lệ
    await expect(
      createOrganizerUnit(uni1.id, user.id, {
        status: "NEEDS_INFO",
        reviewNote: "Bổ sung quyết định thành lập",
      }),
    ).resolves.toBeDefined();
    await expect(
      createOrganizerUnit(uni1.id, user.id, {
        status: "REJECTED",
        reviewNote: "Không thuộc hệ thống ĐHĐN",
      }),
    ).resolves.toBeDefined();
  });

  it("kiểm tra organizer_members: PK ghép, CHECK role và hành vi xóa CASCADE/RESTRICT/SET NULL", async () => {
    // Cô lập unitUni (không gán vào users.university_id) để kiểm tra đúng FK organizer_units_university_id_fkey.
    const [unitUni, userUni] = await Promise.all([createUniversity("OMU"), createUniversity("OM")]);
    const [contact, memberUser, adminReviewer, adder] = await Promise.all([
      createUser({ universityId: userUni.id }),
      createUser({ universityId: userUni.id }),
      createUser({ systemRole: "ADMIN" }),
      createUser({ systemRole: "STAFF" }),
    ]);

    const unit = await createOrganizerUnit(unitUni.id, contact.id, {
      status: "APPROVED",
      reviewedById: adminReviewer.id,
      reviewedAt: new Date(),
    });

    await prisma.organizerMember.create({
      data: {
        organizerUnitId: unit.id,
        userId: memberUser.id,
        role: "LEAD",
        addedById: adder.id,
      },
    });

    // Trùng PK ghép (organizer_unit_id, user_id)
    await expect(
      prisma.organizerMember.create({
        data: { organizerUnitId: unit.id, userId: memberUser.id, role: "COLLABORATOR" },
      }),
    ).rejects.toThrow(/Unique constraint|organizer_members_pkey/);

    // Role ngoài LEAD/COLLABORATOR
    await expect(
      prisma.organizerMember.create({
        data: { organizerUnitId: unit.id, userId: contact.id, role: "OWNER" },
      }),
    ).rejects.toThrow(/organizer_members_role_check/);

    // RESTRICT: kiểm tra đúng tên từng FK bị vi phạm
    await expect(prisma.university.delete({ where: { id: unitUni.id } })).rejects.toThrow(
      /organizer_units_university_id_fkey/,
    );
    await expect(prisma.user.delete({ where: { id: contact.id } })).rejects.toThrow(
      /organizer_units_contact_user_id_fkey/,
    );
    await expect(prisma.user.delete({ where: { id: memberUser.id } })).rejects.toThrow(
      /organizer_members_user_id_fkey/,
    );

    // SET NULL: xóa người duyệt và người thêm
    await prisma.user.delete({ where: { id: adminReviewer.id } });
    await prisma.user.delete({ where: { id: adder.id } });
    const [refreshedUnit, refreshedMember] = await Promise.all([
      prisma.organizerUnit.findUniqueOrThrow({ where: { id: unit.id } }),
      prisma.organizerMember.findUniqueOrThrow({
        where: { organizerUnitId_userId: { organizerUnitId: unit.id, userId: memberUser.id } },
      }),
    ]);
    expect(refreshedUnit.reviewedById).toBeNull();
    expect(refreshedMember.addedById).toBeNull();

    // CASCADE: xóa đơn vị khi chưa có cuộc thi thì xóa luôn organizer_members
    await prisma.organizerUnit.delete({ where: { id: unit.id } });
    expect(await prisma.organizerMember.count({ where: { organizerUnitId: unit.id } })).toBe(0);
  });
});

describe("ràng buộc competitions, rounds và rubric_criteria", () => {
  it("kiểm tra mặc định, slug duy nhất và các CHECK của competitions", async () => {
    const uni = await createUniversity("CMP");
    // Tách contactUser và creator để kiểm tra đúng FK competitions_created_by_id_fkey khi xóa creator.
    const [unitContact, creator] = await Promise.all([
      createUser({ universityId: uni.id }),
      createUser({ universityId: uni.id }),
    ]);
    const unit = await createOrganizerUnit(uni.id, unitContact.id, { status: "APPROVED" });

    const comp = await createCompetition(unit.id, creator.id, { slug: "ud-hack-2026" });
    expect(comp.status).toBe("DRAFT");
    expect(comp.minUniversities).toBe(1);
    expect(comp.dropPromptQuestions).toEqual([]);

    // BTC vẫn bật được yêu cầu liên trường khi tạo cuộc thi
    const interSchoolComp = await createCompetition(unit.id, creator.id, {
      slug: "ud-hack-inter-2026",
      minUniversities: 2,
    });
    expect(interSchoolComp.minUniversities).toBe(2);

    // Biên hợp lệ: min_team_size = max_team_size = min_universities = 1
    await expect(
      createCompetition(unit.id, creator.id, {
        minTeamSize: 1,
        maxTeamSize: 1,
        minUniversities: 1,
      }),
    ).resolves.toBeDefined();

    // Trùng slug
    await expect(createCompetition(unit.id, creator.id, { slug: "ud-hack-2026" })).rejects.toThrow(
      /Unique constraint|competitions_slug_key/,
    );

    // Vi phạm CHECK template, status và sĩ số/liên trường QT3
    await expect(createCompetition(unit.id, creator.id, { template: "CUSTOM" })).rejects.toThrow(
      /competitions_template_check/,
    );
    await expect(createCompetition(unit.id, creator.id, { status: "OPEN" })).rejects.toThrow(
      /competitions_status_check/,
    );
    await expect(
      createCompetition(unit.id, creator.id, { minTeamSize: 0, maxTeamSize: 3 }),
    ).rejects.toThrow(/competitions_min_team_size_check/);
    await expect(
      createCompetition(unit.id, creator.id, { minTeamSize: 4, maxTeamSize: 3 }),
    ).rejects.toThrow(/competitions_max_team_size_check/);
    await expect(
      createCompetition(unit.id, creator.id, {
        minTeamSize: 2,
        maxTeamSize: 4,
        minUniversities: 0,
      }),
    ).rejects.toThrow(/competitions_min_universities_positive_check/);
    await expect(
      createCompetition(unit.id, creator.id, {
        minTeamSize: 2,
        maxTeamSize: 2,
        minUniversities: 3,
      }),
    ).rejects.toThrow(/competitions_min_universities_lte_max_team_size_check/);

    // Email liên hệ (T-440): bỏ trống là NULL, không nhận chuỗi rỗng hay chuỗi có khoảng trắng
    expect(comp.contactEmail).toBeNull();
    await expect(
      createCompetition(unit.id, creator.id, { contactEmail: "btc@udn.vn" }),
    ).resolves.toMatchObject({ contactEmail: "btc@udn.vn" });
    for (const contactEmail of ["", "btc", "btc @udn.vn", "a@b@c"]) {
      await expect(createCompetition(unit.id, creator.id, { contactEmail })).rejects.toThrow(
        /competitions_contact_email_check/,
      );
    }

    // RESTRICT: không xóa được organizer_unit hoặc created_by khi còn cuộc thi
    await expect(prisma.organizerUnit.delete({ where: { id: unit.id } })).rejects.toThrow(
      /competitions_organizer_unit_id_fkey/,
    );
    await expect(prisma.user.delete({ where: { id: creator.id } })).rejects.toThrow(
      /competitions_created_by_id_fkey/,
    );
  });

  it("kiểm tra rounds: CHECK, UNIQUE (competition_id, seq) và chặn xóa cuộc thi khi còn vòng (RESTRICT)", async () => {
    const uni = await createUniversity("RND");
    const user = await createUser({ universityId: uni.id });
    const unit = await createOrganizerUnit(uni.id, user.id, { status: "APPROVED" });
    const [comp1, comp2] = await Promise.all([
      createCompetition(unit.id, user.id),
      createCompetition(unit.id, user.id),
    ]);

    const opensAt = new Date("2027-01-01T00:00:00Z");
    const deadline = new Date("2027-01-05T00:00:00Z");

    const round1 = await prisma.round.create({
      data: {
        competitionId: comp1.id,
        seq: 1,
        name: "Vòng 1",
        opensAt,
        submissionDeadline: deadline,
        extensionCount: 1,
        mentorSessionsPerTeam: 2,
      },
    });
    expect(round1.status).toBe("UPCOMING");
    expect(round1.mentoringEnabled).toBe(false);

    // Trùng (competition_id, seq) -> lỗi; cùng seq ở cuộc thi khác -> hợp lệ
    await expect(
      prisma.round.create({
        data: {
          competitionId: comp1.id,
          seq: 1,
          name: "Trùng vòng 1",
          opensAt,
          submissionDeadline: deadline,
        },
      }),
    ).rejects.toThrow(/Unique constraint|rounds_competition_id_seq_key/);
    await expect(
      prisma.round.create({
        data: {
          competitionId: comp2.id,
          seq: 1,
          name: "Vòng 1 cuộc thi 2",
          opensAt,
          submissionDeadline: deadline,
        },
      }),
    ).resolves.toBeDefined();

    // Vi phạm CHECK của rounds
    await expect(
      prisma.round.create({
        data: {
          competitionId: comp1.id,
          seq: 0,
          name: "Sai seq",
          opensAt,
          submissionDeadline: deadline,
        },
      }),
    ).rejects.toThrow(/rounds_seq_check/);
    await expect(
      prisma.round.create({
        data: {
          competitionId: comp1.id,
          seq: 2,
          name: "Sai status",
          status: "DRAFT",
          opensAt,
          submissionDeadline: deadline,
        },
      }),
    ).rejects.toThrow(/rounds_status_check/);
    await expect(
      prisma.round.create({
        data: {
          competitionId: comp1.id,
          seq: 2,
          name: "Hạn nộp bằng giờ mở",
          opensAt,
          submissionDeadline: opensAt,
        },
      }),
    ).rejects.toThrow(/rounds_submission_deadline_after_opens_check/);
    await expect(
      prisma.round.create({
        data: {
          competitionId: comp1.id,
          seq: 2,
          name: "Gia hạn quá 1 lần",
          opensAt,
          submissionDeadline: deadline,
          extensionCount: 2,
        },
      }),
    ).rejects.toThrow(/rounds_extension_count_check/);
    await expect(
      prisma.round.create({
        data: {
          competitionId: comp1.id,
          seq: 2,
          name: "Hạn mức cố vấn bằng 0",
          opensAt,
          submissionDeadline: deadline,
          mentorSessionsPerTeam: 0,
        },
      }),
    ).rejects.toThrow(/rounds_mentor_sessions_per_team_check/);

    // RESTRICT (QT12): không xóa được cuộc thi khi còn vòng thi
    await expect(prisma.competition.delete({ where: { id: comp1.id } })).rejects.toThrow(
      /rounds_competition_id_fkey/,
    );
  });

  it("kiểm tra rubric_criteria: UNIQUE (competition_id, tie_break_priority) và CASCADE khi xóa cuộc thi chưa có dữ liệu chặn", async () => {
    const uni = await createUniversity("RUB");
    const user = await createUser({ universityId: uni.id });
    const unit = await createOrganizerUnit(uni.id, user.id, { status: "APPROVED" });
    const comp = await createCompetition(unit.id, user.id);

    await prisma.rubricCriterion.create({
      data: {
        competitionId: comp.id,
        name: "Tính khả thi",
        tieBreakPriority: 1,
        displayOrder: 1,
      },
    });

    await expect(
      prisma.rubricCriterion.create({
        data: {
          competitionId: comp.id,
          name: "Trùng ưu tiên",
          tieBreakPriority: 1,
          displayOrder: 2,
        },
      }),
    ).rejects.toThrow(/Unique constraint|rubric_criteria_competition_id_tie_break_priority_key/);

    await prisma.competition.delete({ where: { id: comp.id } });
    expect(await prisma.rubricCriterion.count({ where: { competitionId: comp.id } })).toBe(0);
  });
});

describe("ràng buộc teams và team_members", () => {
  const tokenHash = (char: string) => char.repeat(64);

  it("kiểm tra teams: tên không phân biệt hoa thường, Crockford Base32, partial unique và RESTRICT", async () => {
    const uni = await createUniversity("TM");
    const user = await createUser({ universityId: uni.id });
    const unit = await createOrganizerUnit(uni.id, user.id, { status: "APPROVED" });
    const [comp1, comp2] = await Promise.all([
      createCompetition(unit.id, user.id),
      createCompetition(unit.id, user.id),
    ]);
    const expiresAt = new Date("2027-01-10T00:00:00Z");

    const team1 = await createTeam(comp1.id, {
      name: "Nexus Alpha",
      neededAxis: "TECH_DATA",
      inviteCode: "234567",
      inviteExpiresAt: expiresAt,
      inviteLinkTokenHash: tokenHash("1"),
      projectSummary: "Tóm tắt dự án thi",
    });
    expect(team1.status).toBe("RECRUITING");

    // Trùng tên khác hoa thường trong cùng cuộc thi -> lỗi; khác cuộc thi -> hợp lệ
    await expect(createTeam(comp1.id, { name: "nexus alpha" })).rejects.toThrow(
      /ux_teams_competition_name|Unique constraint/,
    );
    await expect(createTeam(comp2.id, { name: "Nexus Alpha" })).resolves.toBeDefined();

    // Partial unique invite_code & invite_link_token_hash: trùng non-NULL -> lỗi; nhiều NULL -> hợp lệ
    await expect(
      createTeam(comp1.id, { inviteCode: "234567", inviteExpiresAt: expiresAt }),
    ).rejects.toThrow(/ux_teams_invite_code_active|Unique constraint/);
    await expect(createTeam(comp1.id, { inviteLinkTokenHash: tokenHash("1") })).rejects.toThrow(
      /ux_teams_invite_link|Unique constraint/,
    );
    await expect(createTeam(comp1.id)).resolves.toBeDefined();
    await expect(createTeam(comp1.id)).resolves.toBeDefined();

    // CHECK invite_code Crockford Base32 (cấm chữ thường, độ dài != 6 và I, L, O, U)
    for (const badCode of ["abc234", "ABC23", "ABCI23", "ABCL23", "ABCO23", "ABCU23"]) {
      await expect(
        createTeam(comp1.id, { inviteCode: badCode, inviteExpiresAt: expiresAt }),
      ).rejects.toThrow(/teams_invite_code_format_check/);
    }

    // CHECK có invite_code nhưng thiếu invite_expires_at
    await expect(
      createTeam(comp1.id, { inviteCode: "ABCDEF", inviteExpiresAt: null }),
    ).rejects.toThrow(/teams_invite_expires_at_required_check/);

    // CHECK status, source, needed_axis
    await expect(createTeam(comp1.id, { status: "ACTIVE" })).rejects.toThrow(/teams_status_check/);
    await expect(createTeam(comp1.id, { source: "MANUAL" })).rejects.toThrow(/teams_source_check/);
    await expect(createTeam(comp1.id, { neededAxis: "DESIGN" })).rejects.toThrow(
      /teams_needed_axis_check/,
    );

    // RESTRICT (QT12): không xóa được cuộc thi khi còn đội
    await expect(prisma.competition.delete({ where: { id: comp1.id } })).rejects.toThrow(
      /teams_competition_id_fkey/,
    );
  });

  it("kiểm tra team_members: FK ghép cùng cuộc thi, partial unique QT3/LEADER và CASCADE/RESTRICT/SET NULL", async () => {
    const [uni1, uni2] = await Promise.all([createUniversity("TMA"), createUniversity("TMB")]);
    const [leader, member, secondLeader, remover] = await Promise.all([
      createUser({ universityId: uni1.id }),
      createUser({ universityId: uni2.id }),
      createUser({ universityId: uni2.id }),
      createUser({ universityId: uni1.id }),
    ]);
    const unit = await createOrganizerUnit(uni1.id, leader.id, { status: "APPROVED" });
    const [comp1, comp2] = await Promise.all([
      createCompetition(unit.id, leader.id),
      createCompetition(unit.id, leader.id),
    ]);
    const [teamA, teamB, teamOtherComp] = await Promise.all([
      createTeam(comp1.id),
      createTeam(comp1.id),
      createTeam(comp2.id),
    ]);

    // FK ghép chặn gán thành viên vào teamA với competition_id của comp2
    await expect(
      prisma.teamMember.create({
        data: {
          teamId: teamA.id,
          competitionId: comp2.id,
          userId: leader.id,
          universityId: uni1.id,
          role: "LEADER",
        },
      }),
    ).rejects.toThrow(/team_members_team_id_competition_id_fkey|Foreign key constraint/);

    // CHECK role
    await expect(
      prisma.teamMember.create({
        data: {
          teamId: teamA.id,
          competitionId: comp1.id,
          userId: leader.id,
          universityId: uni1.id,
          role: "CAPTAIN",
        },
      }),
    ).rejects.toThrow(/team_members_role_check/);

    const leaderRow = await prisma.teamMember.create({
      data: {
        teamId: teamA.id,
        competitionId: comp1.id,
        userId: leader.id,
        universityId: uni1.id,
        role: "LEADER",
      },
    });
    const memberRow = await prisma.teamMember.create({
      data: {
        teamId: teamA.id,
        competitionId: comp1.id,
        userId: member.id,
        universityId: uni2.id,
        role: "MEMBER",
      },
    });

    // Partial unique ux_team_one_leader: tối đa 1 LEADER đang hoạt động mỗi đội
    await expect(
      prisma.teamMember.create({
        data: {
          teamId: teamA.id,
          competitionId: comp1.id,
          userId: secondLeader.id,
          universityId: uni2.id,
          role: "LEADER",
        },
      }),
    ).rejects.toThrow(/ux_team_one_leader|Unique constraint/);

    // Partial unique ux_team_members_active: không thêm trùng cùng người đang hoạt động vào cùng đội
    await expect(
      prisma.teamMember.create({
        data: {
          teamId: teamA.id,
          competitionId: comp1.id,
          userId: member.id,
          universityId: uni2.id,
          role: "MEMBER",
        },
      }),
    ).rejects.toThrow(/ux_team_members_active|ux_one_team_per_competition|Unique constraint/);

    // Partial unique ux_one_team_per_competition: một người chỉ ở 1 đội hoạt động mỗi cuộc thi
    await expect(
      prisma.teamMember.create({
        data: {
          teamId: teamB.id,
          competitionId: comp1.id,
          userId: member.id,
          universityId: uni2.id,
          role: "LEADER",
        },
      }),
    ).rejects.toThrow(/ux_one_team_per_competition|Unique constraint/);

    // Cùng người đó vẫn tham gia đội ở cuộc thi khác được
    await expect(
      prisma.teamMember.create({
        data: {
          teamId: teamOtherComp.id,
          competitionId: comp2.id,
          userId: member.id,
          universityId: uni2.id,
          role: "LEADER",
        },
      }),
    ).resolves.toBeDefined();

    // Khi rời đội (left_at IS NOT NULL), giải phóng các partial unique
    await prisma.teamMember.update({
      where: { id: memberRow.id },
      data: { leftAt: new Date(), removedById: remover.id },
    });
    await prisma.teamMember.update({
      where: { id: leaderRow.id },
      data: { leftAt: new Date() },
    });

    // Có thể gia nhập lại chính đội cũ, gia nhập đội khác cùng cuộc thi hoặc có LEADER mới ở teamA
    await expect(
      prisma.teamMember.create({
        data: {
          teamId: teamB.id,
          competitionId: comp1.id,
          userId: member.id,
          universityId: uni2.id,
          role: "LEADER",
        },
      }),
    ).resolves.toBeDefined();
    // Cô lập snapshotUni (không gắn trên users.university_id) để kiểm tra đúng FK team_members_university_id_fkey.
    const snapshotUni = await createUniversity("TMS");
    await expect(
      prisma.teamMember.create({
        data: {
          teamId: teamA.id,
          competitionId: comp1.id,
          userId: secondLeader.id,
          universityId: snapshotUni.id,
          role: "LEADER",
        },
      }),
    ).resolves.toBeDefined();
    await expect(
      prisma.teamMember.create({
        data: {
          teamId: teamA.id,
          competitionId: comp1.id,
          userId: leader.id,
          universityId: uni1.id,
          role: "MEMBER",
        },
      }),
    ).resolves.toBeDefined();

    // SET NULL cho removed_by_id
    await prisma.user.delete({ where: { id: remover.id } });
    const refreshedMember = await prisma.teamMember.findUniqueOrThrow({
      where: { id: memberRow.id },
    });
    expect(refreshedMember.removedById).toBeNull();

    // RESTRICT: không xóa user hoặc university khi còn team_members
    await expect(prisma.user.delete({ where: { id: secondLeader.id } })).rejects.toThrow(
      /team_members_user_id_fkey/,
    );
    await expect(prisma.university.delete({ where: { id: snapshotUni.id } })).rejects.toThrow(
      /team_members_university_id_fkey/,
    );

    // CASCADE qua FK ghép: xóa teamA thì xóa toàn bộ team_members của teamA
    await prisma.team.delete({ where: { id: teamA.id } });
    expect(await prisma.teamMember.count({ where: { teamId: teamA.id } })).toBe(0);
  });
});
