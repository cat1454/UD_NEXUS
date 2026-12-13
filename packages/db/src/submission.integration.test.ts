// Test tích hợp schema nhóm bài nộp (T-054) trên PostgreSQL 17 thật.
// Dùng schema tạm cô lập không phụ thuộc seed, kiểm tra không drift và các ràng buộc
// UUIDv7, default, UNIQUE, INDEX, CHECK (gồm manifest D14) và ON DELETE RESTRICT/CASCADE/SET NULL.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Prisma } from "./generated/prisma/client";
import { createTestDatabase, type TestDatabase } from "./testing";

const run = promisify(execFile);
const packageDir = fileURLToPath(new URL("..", import.meta.url));
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SAMPLE_SHA256 = "a".repeat(64);
const MAX_FILE_BYTES = 20_971_520n;

let db: TestDatabase;
let testUrl: string;

beforeAll(async () => {
  db = await createTestDatabase("it_t054");
  const baseUrl = process.env.DATABASE_URL;
  if (!baseUrl) {
    throw new Error("Thiếu DATABASE_URL cho test tích hợp.");
  }
  const url = new URL(baseUrl);
  url.searchParams.set("schema", db.schemaName);
  testUrl = url.toString();
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

async function prismaCli(args: readonly string[]) {
  // shell: true để Windows tìm được prisma.cmd; đối số đều là hằng trong test.
  return run("pnpm", ["exec", "prisma", ...args], {
    cwd: packageDir,
    env: { ...process.env, DATABASE_URL: testUrl },
    shell: process.platform === "win32",
  });
}

let seq = 0;
const nextSeq = () => {
  seq += 1;
  return seq;
};

async function createUser(prefix = "u") {
  const n = nextSeq();
  return db.prisma.user.create({
    data: {
      email: `t054.${prefix}${n}@example.com`,
      fullName: `Người dùng T054 ${n}`,
      authProvider: "GOOGLE",
      providerSubject: `t054:${prefix}:${n}`,
      verificationStatus: "UNVERIFIED",
    },
  });
}

async function createTeamAndRoundContext() {
  const n = nextSeq();
  const uni = await db.prisma.university.create({
    data: { code: `SUBU${n}`, name: `Trường T054 ${n}` },
  });
  const owner = await createUser("owner");
  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId: uni.id,
      name: `Đơn vị T054 ${n}`,
      unitType: "CLUB",
      contactUserId: owner.id,
      contactName: `Đại diện ${n}`,
      contactEmail: `unit${n}@udn.vn`,
    },
  });
  const competition = await db.prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: `t054-comp-${n}`,
      title: `Cuộc thi T054 ${n}`,
      template: "HACKATHON_48H",
      registrationDeadline: new Date("2027-01-01T12:00:00Z"),
      minTeamSize: 2,
      maxTeamSize: 4,
      createdById: owner.id,
    },
  });
  const round = await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: `Vòng 1 (${n})`,
      opensAt: new Date("2027-01-02T00:00:00Z"),
      submissionDeadline: new Date("2027-01-10T12:00:00Z"),
    },
  });
  const team = await db.prisma.team.create({
    data: {
      competitionId: competition.id,
      name: `Đội T054 ${n}`,
      source: "DIRECT",
    },
  });

  return { uni, owner, unit, competition, round, team };
}

async function createSubmissionFixture(
  overrides: Partial<{
    teamId: string;
    roundId: string;
    status: string;
    currentVersionNo: number;
    submittedVersionNo: number | null;
    submittedAt: Date | null;
    submittedById: string | null;
    linkFixDeadline: Date | null;
    reviewVerdict: string | null;
    reviewNote: string | null;
    reviewedById: string | null;
  }> = {},
) {
  const ctx = await createTeamAndRoundContext();
  const submission = await db.prisma.submission.create({
    data: {
      teamId: overrides.teamId ?? ctx.team.id,
      roundId: overrides.roundId ?? ctx.round.id,
      ...(overrides.status !== undefined ? { status: overrides.status } : {}),
      ...(overrides.currentVersionNo !== undefined
        ? { currentVersionNo: overrides.currentVersionNo }
        : {}),
      ...(overrides.submittedVersionNo !== undefined
        ? { submittedVersionNo: overrides.submittedVersionNo }
        : {}),
      ...(overrides.submittedAt !== undefined ? { submittedAt: overrides.submittedAt } : {}),
      ...(overrides.submittedById !== undefined ? { submittedById: overrides.submittedById } : {}),
      ...(overrides.linkFixDeadline !== undefined
        ? { linkFixDeadline: overrides.linkFixDeadline }
        : {}),
      ...(overrides.reviewVerdict !== undefined ? { reviewVerdict: overrides.reviewVerdict } : {}),
      ...(overrides.reviewNote !== undefined ? { reviewNote: overrides.reviewNote } : {}),
      ...(overrides.reviewedById !== undefined ? { reviewedById: overrides.reviewedById } : {}),
    },
  });
  return { ...ctx, submission };
}

describe("migration nhóm bài nộp (T-054)", () => {
  it("khớp hoàn toàn với prisma/schema (không drift)", async () => {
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

  it("tạo đủ 4 bảng, chỉ mục và toàn bộ 13 CHECK viết tay theo Tab 3", async () => {
    const tables = await db.prisma.$queryRawUnsafe<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = $1 AND table_type = 'BASE TABLE'`,
      db.schemaName,
    );
    expect(tables.map((r) => r.table_name)).toEqual(
      expect.arrayContaining([
        "submissions",
        "submission_versions",
        "submission_links",
        "submission_files",
      ]),
    );

    const indexes = await db.prisma.$queryRawUnsafe<{ indexname: string; indexdef: string }[]>(
      `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname = ANY($2)`,
      db.schemaName,
      [
        "idx_submissions_round_status",
        "submissions_team_id_round_id_key",
        "idx_submission_versions_time",
        "submission_versions_submission_id_version_no_key",
        "idx_submission_links_status",
        "submission_links_submission_id_field_key_key",
        "submission_files_storage_key_key",
        "idx_submission_files_submission",
      ],
    );
    const indexDefs = new Map(indexes.map((r) => [r.indexname, r.indexdef]));

    expect(indexDefs.get("idx_submissions_round_status")).toMatch(/\(round_id,\s*status\)/i);
    expect(indexDefs.get("submissions_team_id_round_id_key")).toMatch(
      /UNIQUE.*\(team_id,\s*round_id\)/i,
    );
    expect(indexDefs.get("idx_submission_versions_time")).toMatch(
      /\(submission_id,\s*created_at DESC\)/i,
    );
    expect(indexDefs.get("submission_versions_submission_id_version_no_key")).toMatch(
      /UNIQUE.*\(submission_id,\s*version_no\)/i,
    );
    expect(indexDefs.get("idx_submission_links_status")).toMatch(/\(check_status\)/i);
    expect(indexDefs.get("submission_links_submission_id_field_key_key")).toMatch(
      /UNIQUE.*\(submission_id,\s*field_key\)/i,
    );
    expect(indexDefs.get("submission_files_storage_key_key")).toMatch(/UNIQUE.*\(storage_key\)/i);
    expect(indexDefs.get("idx_submission_files_submission")).toMatch(/\(submission_id\)/i);

    const checks = await db.prisma.$queryRawUnsafe<{ conname: string }[]>(
      `SELECT c.conname
       FROM pg_constraint c
       JOIN pg_namespace n ON n.oid = c.connamespace
       WHERE n.nspname = $1 AND c.contype = 'c'`,
      db.schemaName,
    );
    expect(checks.map((c) => c.conname)).toEqual(
      expect.arrayContaining([
        "submissions_status_check",
        "submissions_current_version_no_check",
        "submissions_submitted_version_no_check",
        "submissions_review_verdict_check",
        "submission_versions_version_no_check",
        "submission_versions_source_check",
        "submission_versions_content_object_check",
        "submission_versions_official_manifest_check",
        "submission_links_url_https_check",
        "submission_links_check_status_check",
        "submission_files_mime_type_check",
        "submission_files_size_bytes_check",
        "submission_files_scan_status_check",
      ]),
    );
  });

  it("tạo thành công đủ 4 model, sinh UUIDv7 và áp dụng đúng giá trị mặc định", async () => {
    const { submission } = await createSubmissionFixture();
    const author = await createUser("author");

    expect(submission.id).toMatch(UUID_V7);
    expect(submission.status).toBe("DRAFT");
    expect(submission.currentVersionNo).toBe(0);
    expect(submission.submittedVersionNo).toBeNull();
    expect(submission.submittedAt).toBeNull();
    expect(submission.submittedById).toBeNull();
    expect(submission.linkFixDeadline).toBeNull();
    expect(submission.reviewVerdict).toBeNull();
    expect(submission.reviewNote).toBeNull();
    expect(submission.reviewedById).toBeNull();

    const version = await db.prisma.submissionVersion.create({
      data: {
        submissionId: submission.id,
        versionNo: 1,
        content: { summary: "Bản nháp đầu tiên" },
        source: "AUTOSAVE",
        createdById: author.id,
      },
    });
    expect(version.id).toMatch(UUID_V7);

    const link = await db.prisma.submissionLink.create({
      data: {
        submissionId: submission.id,
        fieldKey: "pitch_deck",
        url: "https://drive.google.com/file/d/demo-1/view",
        host: "drive.google.com",
      },
    });
    expect(link.id).toMatch(UUID_V7);
    expect(link.checkStatus).toBe("PENDING");
    expect(link.failureReason).toBeNull();
    expect(link.checkedAt).toBeNull();
    expect(link.recheckedBeforeJudgingAt).toBeNull();

    const file = await db.prisma.submissionFile.create({
      data: {
        submissionId: submission.id,
        storageKey: `submissions/${submission.id}/deck-${nextSeq()}.pdf`,
        originalName: "pitch-deck.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024n,
        sha256: SAMPLE_SHA256,
        uploadedById: author.id,
      },
    });
    expect(file.id).toMatch(UUID_V7);
    expect(file.scanStatus).toBe("PENDING");
    expect(file.sizeBytes).toBe(1024n);
    expect(file.sha256).toBe(SAMPLE_SHA256);
  });
});

describe("ràng buộc submissions", () => {
  it("kiểm tra UNIQUE (team_id, round_id) và các CHECK status, version_no, review_verdict", async () => {
    const { competition, team, round, submission } = await createSubmissionFixture();

    // Trùng (team_id, round_id) bị từ chối.
    await expect(
      db.prisma.submission.create({
        data: { teamId: team.id, roundId: round.id },
      }),
    ).rejects.toThrow(/submissions_team_id_round_id_key|Unique constraint/);

    // Cùng đội ở vòng khác được phép.
    const round2 = await db.prisma.round.create({
      data: {
        competitionId: competition.id,
        seq: 2,
        name: "Vòng 2",
        opensAt: new Date("2027-01-12T00:00:00Z"),
        submissionDeadline: new Date("2027-01-20T12:00:00Z"),
      },
    });
    await expect(
      db.prisma.submission.create({
        data: { teamId: team.id, roundId: round2.id },
      }),
    ).resolves.toBeDefined();

    // Các giá trị status hợp lệ và không hợp lệ.
    for (const status of ["DRAFT", "SUBMITTED", "LINK_FIX_REQUIRED", "UNDER_REVIEW"]) {
      await expect(
        db.prisma.submission.update({ where: { id: submission.id }, data: { status } }),
      ).resolves.toMatchObject({ status });
    }
    await expect(
      db.prisma.submission.update({ where: { id: submission.id }, data: { status: "APPROVED" } }),
    ).rejects.toThrow(/submissions_status_check/);

    // current_version_no >= 0; âm bị từ chối.
    await expect(
      db.prisma.submission.update({ where: { id: submission.id }, data: { currentVersionNo: 0 } }),
    ).resolves.toMatchObject({ currentVersionNo: 0 });
    await expect(
      db.prisma.submission.update({ where: { id: submission.id }, data: { currentVersionNo: 3 } }),
    ).resolves.toMatchObject({ currentVersionNo: 3 });
    await expect(
      db.prisma.submission.update({ where: { id: submission.id }, data: { currentVersionNo: -1 } }),
    ).rejects.toThrow(/submissions_current_version_no_check/);

    // submitted_version_no: NULL hoặc >= 1; 0 và âm bị từ chối.
    await expect(
      db.prisma.submission.update({
        where: { id: submission.id },
        data: { submittedVersionNo: 1 },
      }),
    ).resolves.toMatchObject({ submittedVersionNo: 1 });
    await expect(
      db.prisma.submission.update({
        where: { id: submission.id },
        data: { submittedVersionNo: null },
      }),
    ).resolves.toMatchObject({ submittedVersionNo: null });
    await expect(
      db.prisma.submission.update({
        where: { id: submission.id },
        data: { submittedVersionNo: 0 },
      }),
    ).rejects.toThrow(/submissions_submitted_version_no_check/);
    await expect(
      db.prisma.submission.update({
        where: { id: submission.id },
        data: { submittedVersionNo: -2 },
      }),
    ).rejects.toThrow(/submissions_submitted_version_no_check/);

    // review_verdict: NULL, OK, NEEDS_ATTENTION; giá trị lạ bị từ chối.
    for (const reviewVerdict of ["OK", "NEEDS_ATTENTION", null]) {
      await expect(
        db.prisma.submission.update({ where: { id: submission.id }, data: { reviewVerdict } }),
      ).resolves.toMatchObject({ reviewVerdict });
    }
    await expect(
      db.prisma.submission.update({
        where: { id: submission.id },
        data: { reviewVerdict: "REJECTED" },
      }),
    ).rejects.toThrow(/submissions_review_verdict_check/);
  });

  it("kiểm tra FK và hành vi xóa RESTRICT (team, round, submitted_by) và SET NULL (reviewed_by)", async () => {
    const submitter = await createUser("submitter");
    const reviewer = await createUser("reviewer");
    const { team, round, submission } = await createSubmissionFixture({
      submittedById: submitter.id,
      reviewedById: reviewer.id,
      reviewVerdict: "OK",
      reviewNote: "Đủ tài liệu hợp lệ",
    });

    // RESTRICT: không xóa được team, round hoặc người nộp (submitted_by_id).
    await expect(db.prisma.team.delete({ where: { id: team.id } })).rejects.toThrow(
      /submissions_team_id_fkey/,
    );
    await expect(db.prisma.round.delete({ where: { id: round.id } })).rejects.toThrow(
      /submissions_round_id_fkey/,
    );
    await expect(db.prisma.user.delete({ where: { id: submitter.id } })).rejects.toThrow(
      /submissions_submitted_by_id_fkey/,
    );

    // SET NULL: xóa người rà soát (reviewed_by_id) giữ nguyên bài nộp và kết luận.
    await db.prisma.user.delete({ where: { id: reviewer.id } });
    const reloaded = await db.prisma.submission.findUniqueOrThrow({ where: { id: submission.id } });
    expect(reloaded.reviewedById).toBeNull();
    expect(reloaded.reviewVerdict).toBe("OK");
  });
});

describe("ràng buộc submission_versions", () => {
  it("kiểm tra UNIQUE (submission_id, version_no), version_no >= 1, source và content là JSONB object", async () => {
    const { submission } = await createSubmissionFixture();
    const { submission: otherSubmission } = await createSubmissionFixture();
    const author = await createUser("ver");

    // Hợp lệ cho các nguồn không phải OFFICIAL/LINK_FIX với object thường.
    const nonOfficialSources = ["AUTOSAVE", "MANUAL", "LOCAL_RECOVERY", "DROP_TAKEAWAY"];
    for (const [idx, source] of nonOfficialSources.entries()) {
      await expect(
        db.prisma.submissionVersion.create({
          data: {
            submissionId: submission.id,
            versionNo: idx + 1,
            content: { step: idx + 1 },
            source,
            createdById: author.id,
          },
        }),
      ).resolves.toMatchObject({ source, versionNo: idx + 1 });
    }

    // Trùng (submission_id, version_no) bị từ chối; cùng version_no ở bài nộp khác được phép.
    await expect(
      db.prisma.submissionVersion.create({
        data: {
          submissionId: submission.id,
          versionNo: 1,
          content: {},
          source: "MANUAL",
          createdById: author.id,
        },
      }),
    ).rejects.toThrow(/submission_versions_submission_id_version_no_key|Unique constraint/);

    await expect(
      db.prisma.submissionVersion.create({
        data: {
          submissionId: otherSubmission.id,
          versionNo: 1,
          content: {},
          source: "MANUAL",
          createdById: author.id,
        },
      }),
    ).resolves.toBeDefined();

    // version_no <= 0 bị từ chối.
    for (const badVersion of [0, -1]) {
      await expect(
        db.prisma.submissionVersion.create({
          data: {
            submissionId: submission.id,
            versionNo: badVersion,
            content: {},
            source: "AUTOSAVE",
            createdById: author.id,
          },
        }),
      ).rejects.toThrow(/submission_versions_version_no_check/);
    }

    // source ngoài danh sách bị từ chối.
    await expect(
      db.prisma.submissionVersion.create({
        data: {
          submissionId: submission.id,
          versionNo: 10,
          content: {},
          source: "DRAFT_SYNC",
          createdById: author.id,
        },
      }),
    ).rejects.toThrow(/submission_versions_source_check/);

    // content không phải JSONB object bị từ chối (array, string, number, boolean, JSON null).
    const nonObjectContents: Prisma.InputJsonValue[] = [[], "chuoi", 123, true];
    for (const [idx, badContent] of nonObjectContents.entries()) {
      await expect(
        db.prisma.submissionVersion.create({
          data: {
            submissionId: submission.id,
            versionNo: 20 + idx,
            content: badContent,
            source: "AUTOSAVE",
            createdById: author.id,
          },
        }),
      ).rejects.toThrow(/submission_versions_content_object_check/);
    }

    await expect(
      db.prisma.submissionVersion.create({
        data: {
          submissionId: submission.id,
          versionNo: 29,
          content: Prisma.JsonNull,
          source: "AUTOSAVE",
          createdById: author.id,
        },
      }),
    ).rejects.toThrow(/submission_versions_content_object_check/);
  });

  it("kiểm tra manifest D14 cho OFFICIAL và LINK_FIX (bắt buộc linksSnapshot và filesSnapshot là array)", async () => {
    const { submission } = await createSubmissionFixture();
    const author = await createUser("manifest");

    // Ca hợp lệ: mảng rỗng và mảng có phần tử.
    await expect(
      db.prisma.submissionVersion.create({
        data: {
          submissionId: submission.id,
          versionNo: 1,
          content: {
            title: "Bài nộp chính thức",
            linksSnapshot: [],
            filesSnapshot: [],
          },
          source: "OFFICIAL",
          createdById: author.id,
        },
      }),
    ).resolves.toMatchObject({ source: "OFFICIAL" });

    await expect(
      db.prisma.submissionVersion.create({
        data: {
          submissionId: submission.id,
          versionNo: 2,
          content: {
            linksSnapshot: [{ fieldKey: "deck", url: "https://drive.google.com/file/d/ok/view" }],
            filesSnapshot: [
              {
                fileId: "01940000-0000-7000-8000-000000000001",
                objectKey: "submissions/demo/deck.pdf",
                sha256: SAMPLE_SHA256,
                originalName: "deck.pdf",
              },
            ],
          },
          source: "LINK_FIX",
          createdById: author.id,
        },
      }),
    ).resolves.toMatchObject({ source: "LINK_FIX" });

    // Ca vi phạm cho cả OFFICIAL và LINK_FIX: thiếu key, JSON null hoặc sai kiểu.
    const invalidManifests: Prisma.InputJsonValue[] = [
      {},
      { linksSnapshot: [] },
      { filesSnapshot: [] },
      { linksSnapshot: null, filesSnapshot: [] },
      { linksSnapshot: [], filesSnapshot: null },
      { linksSnapshot: {}, filesSnapshot: [] },
      { linksSnapshot: [], filesSnapshot: "not-an-array" },
    ];

    let versionCursor = 10;
    for (const source of ["OFFICIAL", "LINK_FIX"]) {
      for (const badManifest of invalidManifests) {
        versionCursor += 1;
        await expect(
          db.prisma.submissionVersion.create({
            data: {
              submissionId: submission.id,
              versionNo: versionCursor,
              content: badManifest,
              source,
              createdById: author.id,
            },
          }),
        ).rejects.toThrow(/submission_versions_official_manifest_check/);
      }
    }
  });

  it("kiểm tra RESTRICT cho created_by_id và CASCADE khi xóa submission", async () => {
    const { submission } = await createSubmissionFixture();
    const author = await createUser("ver_fk");

    await db.prisma.submissionVersion.create({
      data: {
        submissionId: submission.id,
        versionNo: 1,
        content: { draft: true },
        source: "MANUAL",
        createdById: author.id,
      },
    });

    // RESTRICT: không xóa được user đã tạo phiên bản.
    await expect(db.prisma.user.delete({ where: { id: author.id } })).rejects.toThrow(
      /submission_versions_created_by_id_fkey/,
    );

    // CASCADE: xóa bài nộp thì xóa toàn bộ phiên bản thuộc bài nộp.
    await db.prisma.submission.delete({ where: { id: submission.id } });
    expect(
      await db.prisma.submissionVersion.count({ where: { submissionId: submission.id } }),
    ).toBe(0);
  });
});

describe("ràng buộc submission_links", () => {
  it("kiểm tra UNIQUE (submission_id, field_key), URL https://, 5 check_status và CASCADE", async () => {
    const { submission } = await createSubmissionFixture();
    const { submission: otherSubmission } = await createSubmissionFixture();

    const link = await db.prisma.submissionLink.create({
      data: {
        submissionId: submission.id,
        fieldKey: "demo_video",
        url: "https://youtu.be/demo123",
        host: "youtu.be",
      },
    });
    expect(link.checkStatus).toBe("PENDING");

    // Trùng (submission_id, field_key) bị từ chối; bài nộp khác dùng cùng field_key được phép.
    await expect(
      db.prisma.submissionLink.create({
        data: {
          submissionId: submission.id,
          fieldKey: "demo_video",
          url: "https://youtu.be/other",
          host: "youtu.be",
        },
      }),
    ).rejects.toThrow(/submission_links_submission_id_field_key_key|Unique constraint/);

    await expect(
      db.prisma.submissionLink.create({
        data: {
          submissionId: otherSubmission.id,
          fieldKey: "demo_video",
          url: "https://youtu.be/other",
          host: "youtu.be",
        },
      }),
    ).resolves.toBeDefined();

    // URL không bắt đầu bằng https:// bị từ chối.
    for (const badUrl of [
      "http://example.com/deck",
      "ftp://example.com/file",
      "javascript:alert(1)",
      "HTTPS://example.com/upper",
    ]) {
      await expect(
        db.prisma.submissionLink.create({
          data: {
            submissionId: submission.id,
            fieldKey: `bad_${nextSeq()}`,
            url: badUrl,
            host: "example.com",
          },
        }),
      ).rejects.toThrow(/submission_links_url_https_check/);
    }

    // 5 giá trị check_status hợp lệ theo CONTRACT.md và các trường nullable.
    const checkedAt = new Date("2027-01-05T10:00:00Z");
    const recheckedAt = new Date("2027-01-10T11:30:00Z");
    for (const checkStatus of [
      "PENDING",
      "PUBLIC_OK",
      "PRIVATE",
      "BLOCKED_DOMAIN",
      "UNREACHABLE",
    ]) {
      await expect(
        db.prisma.submissionLink.update({
          where: { id: link.id },
          data: {
            checkStatus,
            failureReason: checkStatus === "PRIVATE" ? "LINK_REQUIRES_SIGN_IN" : null,
            checkedAt,
            recheckedBeforeJudgingAt: recheckedAt,
          },
        }),
      ).resolves.toMatchObject({ checkStatus });
    }

    await expect(
      db.prisma.submissionLink.update({
        where: { id: link.id },
        data: { checkStatus: "OK" },
      }),
    ).rejects.toThrow(/submission_links_check_status_check/);

    // CASCADE khi xóa submission.
    await db.prisma.submission.delete({ where: { id: submission.id } });
    expect(await db.prisma.submissionLink.count({ where: { submissionId: submission.id } })).toBe(
      0,
    );
  });
});

describe("ràng buộc submission_files", () => {
  it("kiểm tra storage_key UNIQUE, biên size_bytes [1..20971520], 4 MIME, 3 scan_status, RESTRICT và CASCADE", async () => {
    const { submission } = await createSubmissionFixture();
    const { submission: otherSubmission } = await createSubmissionFixture();
    const uploader = await createUser("uploader");

    const sharedKey = `submissions/${submission.id}/unique-${nextSeq()}.pdf`;
    const minFile = await db.prisma.submissionFile.create({
      data: {
        submissionId: submission.id,
        storageKey: sharedKey,
        originalName: "min.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1n,
        sha256: SAMPLE_SHA256,
        uploadedById: uploader.id,
      },
    });
    expect(minFile.sizeBytes).toBe(1n);
    expect(minFile.scanStatus).toBe("PENDING");

    // Biên trên đúng 20 MiB (20_971_520 bytes) hợp lệ.
    const maxFile = await db.prisma.submissionFile.create({
      data: {
        submissionId: submission.id,
        storageKey: `submissions/${submission.id}/max-${nextSeq()}.pptx`,
        originalName: "slides.pptx",
        mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        sizeBytes: MAX_FILE_BYTES,
        sha256: SAMPLE_SHA256,
        uploadedById: uploader.id,
      },
    });
    expect(maxFile.sizeBytes).toBe(MAX_FILE_BYTES);

    // 2 MIME ảnh hợp lệ theo Tab 3.
    for (const [ext, mimeType] of [
      ["png", "image/png"],
      ["jpg", "image/jpeg"],
    ] as const) {
      await expect(
        db.prisma.submissionFile.create({
          data: {
            submissionId: submission.id,
            storageKey: `submissions/${submission.id}/img-${nextSeq()}.${ext}`,
            originalName: `diagram.${ext}`,
            mimeType,
            sizeBytes: 4096n,
            sha256: SAMPLE_SHA256,
            uploadedById: uploader.id,
          },
        }),
      ).resolves.toMatchObject({ mimeType });
    }

    // Trùng storage_key kể cả trên bài nộp khác bị từ chối.
    await expect(
      db.prisma.submissionFile.create({
        data: {
          submissionId: otherSubmission.id,
          storageKey: sharedKey,
          originalName: "dup.pdf",
          mimeType: "application/pdf",
          sizeBytes: 100n,
          sha256: SAMPLE_SHA256,
          uploadedById: uploader.id,
        },
      }),
    ).rejects.toThrow(/submission_files_storage_key_key|Unique constraint/);

    // size_bytes ngoài biên (0, âm, > 20 MiB) bị từ chối.
    for (const badSize of [0n, -1n, MAX_FILE_BYTES + 1n]) {
      await expect(
        db.prisma.submissionFile.create({
          data: {
            submissionId: submission.id,
            storageKey: `submissions/${submission.id}/bad-size-${nextSeq()}.pdf`,
            originalName: "bad.pdf",
            mimeType: "application/pdf",
            sizeBytes: badSize,
            sha256: SAMPLE_SHA256,
            uploadedById: uploader.id,
          },
        }),
      ).rejects.toThrow(/submission_files_size_bytes_check/);
    }

    // MIME ngoài danh sách bị từ chối.
    for (const badMime of ["application/zip", "text/plain", "image/gif", "application/msword"]) {
      await expect(
        db.prisma.submissionFile.create({
          data: {
            submissionId: submission.id,
            storageKey: `submissions/${submission.id}/bad-mime-${nextSeq()}.bin`,
            originalName: "bad.bin",
            mimeType: badMime,
            sizeBytes: 128n,
            sha256: SAMPLE_SHA256,
            uploadedById: uploader.id,
          },
        }),
      ).rejects.toThrow(/submission_files_mime_type_check/);
    }

    // scan_status hợp lệ (PENDING, CLEAN, INFECTED) và không hợp lệ.
    for (const scanStatus of ["PENDING", "CLEAN", "INFECTED"]) {
      await expect(
        db.prisma.submissionFile.update({ where: { id: minFile.id }, data: { scanStatus } }),
      ).resolves.toMatchObject({ scanStatus });
    }
    await expect(
      db.prisma.submissionFile.update({
        where: { id: minFile.id },
        data: { scanStatus: "SKIPPED" },
      }),
    ).rejects.toThrow(/submission_files_scan_status_check/);

    // RESTRICT: không xóa được user đã tải tệp lên.
    await expect(db.prisma.user.delete({ where: { id: uploader.id } })).rejects.toThrow(
      /submission_files_uploaded_by_id_fkey/,
    );

    // CASCADE: xóa bài nộp thì xóa toàn bộ bản ghi tệp của bài nộp.
    await db.prisma.submission.delete({ where: { id: submission.id } });
    expect(await db.prisma.submissionFile.count({ where: { submissionId: submission.id } })).toBe(
      0,
    );
  });
});
