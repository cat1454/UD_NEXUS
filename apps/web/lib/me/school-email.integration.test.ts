// Test tích hợp T-020 trên PostgreSQL + Redis + Mailpit thật:
// API-15 (universities), API-133/API-134 (OTP email trường đọc từ API Mailpit), API-08 (dự phòng MSSV).
import { randomUUID } from "node:crypto";

import {
  readRedisUrl,
  schoolEmailCooldownKey,
  schoolEmailHourlyKey,
  schoolEmailOtpKey,
  schoolEmailTargetCooldownKey,
  schoolEmailTargetHourlyKey,
  type ErrorBody,
} from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createSmtpMailer, readSmtpConfig, type Mailer } from "@ud-nexus/mailer";
import Redis from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { GET as listUniversitiesRoute } from "@/app/api/v1/universities/route";
import { apiRoute } from "@/lib/api/route";
import { grantConsents } from "@/lib/auth/consents";
import { completeOidcLogin } from "@/lib/auth/oidc-login";
import {
  createRedisSchoolEmailOtpStore,
  generateSchoolEmailOtpCode,
  hashSchoolEmailTarget,
} from "@/lib/auth/school-email-otp";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { TEST_NOW, TEST_ORIGIN } from "@/lib/auth/testing/deps";

import {
  listUniversitiesEndpoint,
  requestSchoolEmailOtpEndpoint,
  updateStudentIdentityEndpoint,
  verifySchoolEmailOtpEndpoint,
} from "./endpoints";
import {
  createListUniversitiesHandler,
  createRequestSchoolEmailOtpHandler,
  createUpdateStudentIdentityHandler,
  createVerifySchoolEmailOtpHandler,
  type MeDeps,
} from "./handlers";

const noParams = { params: Promise.resolve({}) };

let db: TestDatabase;
let prisma: PrismaClient;
let redis: Redis;
let mailer: Mailer;
let mailpitApiBase: string;
let dutId: string;
let vkuId: string;
let inactiveUniId: string;
const createdUserIds: string[] = [];
const touchedSchoolEmails = new Set<string>();

function mailpitBaseUrl(): string {
  const explicit = process.env.MAILPIT_API_URL?.trim();
  if (explicit !== undefined && explicit !== "") return explicit.replace(/\/+$/, "");
  const port = process.env.MAILPIT_UI_PORT?.trim() || "8025";
  return `http://127.0.0.1:${port}`;
}

async function readLatestOtpFromMailpit(recipient: string): Promise<string> {
  touchedSchoolEmails.add(recipient);
  const deadline = Date.now() + 10_000;
  const searchUrl = `${mailpitApiBase}/api/v1/search?query=${encodeURIComponent(`to:${recipient}`)}`;
  while (Date.now() < deadline) {
    const res = await fetch(searchUrl);
    if (res.ok) {
      const payload = (await res.json()) as { messages?: Array<{ ID: string }> };
      const latest = payload.messages?.[0];
      if (latest !== undefined) {
        const msgRes = await fetch(`${mailpitApiBase}/api/v1/message/${latest.ID}`);
        if (msgRes.ok) {
          const msg = (await msgRes.json()) as { Text?: string; Subject?: string };
          const match = /\b(\d{6})\b/.exec(msg.Text ?? "");
          if (match?.[1] !== undefined) {
            // Đảm bảo mã OTP chỉ nằm trong thân thư, không lộ trên tiêu đề thư.
            expect(msg.Subject ?? "").not.toContain(match[1]);
            return match[1];
          }
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Không tìm thấy email OTP cho ${recipient} trên Mailpit (${mailpitApiBase})`);
}

function makeDeps(now: Date = TEST_NOW): MeDeps {
  const otpStore = createRedisSchoolEmailOtpStore(redis);
  return {
    prisma: () => prisma,
    otpStore: () => otpStore,
    mailer: () => mailer,
    generateOtpCode: generateSchoolEmailOtpCode,
    now: () => now,
  };
}

let userSeq = 0;
async function createUserWithSession(
  email: string,
  options: {
    systemRole?: string;
    accountStatus?: string;
    consents?: Array<"CORE_PROCESSING" | "STUDENT_CODE">;
  } = {},
) {
  userSeq += 1;
  const login = await completeOidcLogin(
    prisma,
    {
      subject: `it-t020-${userSeq}-${randomUUID().slice(0, 6)}`,
      email,
      emailVerified: true,
      name: `Sinh viên ${userSeq}`,
    },
    TEST_NOW,
  );
  createdUserIds.push(login.userId);

  if (options.systemRole !== undefined || options.accountStatus !== undefined) {
    await prisma.user.update({
      where: { id: login.userId },
      data: {
        ...(options.systemRole === undefined ? {} : { systemRole: options.systemRole }),
        ...(options.accountStatus === undefined ? {} : { accountStatus: options.accountStatus }),
      },
    });
  }
  if (options.consents !== undefined && options.consents.length > 0) {
    await grantConsents(prisma, login.userId, options.consents, TEST_NOW);
  }

  const session = await createSession(prisma, {
    userId: login.userId,
    systemRole: options.systemRole ?? login.systemRole,
    userAgent: "vitest-t020",
    now: TEST_NOW,
  });
  return {
    userId: login.userId,
    token: session.token,
    csrf: deriveCsrfToken(session.token),
  };
}

function authedJson(
  path: string,
  method: "POST" | "PUT",
  token: string,
  csrf: string,
  body: unknown,
) {
  return new Request(`${TEST_ORIGIN}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      cookie: `${SESSION_COOKIE}=${token}`,
      [CSRF_HEADER]: csrf,
    },
    body: JSON.stringify(body),
  });
}

async function clearOtpRedisForUser(userId: string) {
  await redis.del(
    schoolEmailOtpKey(userId),
    schoolEmailCooldownKey(userId),
    schoolEmailHourlyKey(userId),
  );
}

async function clearOtpRedisForEmail(schoolEmail: string) {
  const emailHash = hashSchoolEmailTarget(schoolEmail);
  await redis.del(schoolEmailTargetCooldownKey(emailHash), schoolEmailTargetHourlyKey(emailHash));
}

beforeAll(async () => {
  db = await createTestDatabase("it_t020");
  prisma = db.prisma;
  redis = new Redis(readRedisUrl(process.env), { maxRetriesPerRequest: 2 });
  mailer = createSmtpMailer(readSmtpConfig(process.env));
  mailpitApiBase = mailpitBaseUrl();

  const vku = await prisma.university.create({
    data: { code: "VKU", name: "Trường ĐH CNTT&TT Việt - Hàn" },
  });
  const dut = await prisma.university.create({
    data: { code: "DUT", name: "Trường ĐH Bách khoa" },
  });
  const oldUni = await prisma.university.create({
    data: { code: "OLD", name: "Trường đã ngừng", isActive: false },
  });
  vkuId = vku.id;
  dutId = dut.id;
  inactiveUniId = oldUni.id;

  await prisma.emailDomain.createMany({
    data: [
      { universityId: vku.id, domain: "vku.udn.vn", accountType: "STUDENT", provider: "GOOGLE" },
      {
        universityId: dut.id,
        domain: "sv1.dut.udn.vn",
        accountType: "STUDENT",
        provider: "MICROSOFT",
      },
      { universityId: dut.id, domain: "dut.udn.vn", accountType: "STAFF", provider: "MICROSOFT" },
      {
        universityId: dut.id,
        domain: "tat.udn.vn",
        accountType: "STUDENT",
        provider: "MICROSOFT",
        isActive: false,
      },
      { universityId: oldUni.id, domain: "old.udn.vn", accountType: "STUDENT", provider: "GOOGLE" },
    ],
  });
}, 120_000);

afterAll(async () => {
  for (const userId of createdUserIds) {
    await clearOtpRedisForUser(userId);
  }
  for (const email of touchedSchoolEmails) {
    await clearOtpRedisForEmail(email);
  }
  await mailer?.close();
  if (redis !== undefined) await redis.quit();
  await db?.drop();
});

describe("API-15 GET /api/v1/universities", () => {
  it("trả danh sách trường đang kích hoạt, sắp theo code và bỏ qua trường ngừng", async () => {
    // Khẳng định route export thật chạy được với apiRoute mà không lỗi kiểu.
    expect(typeof listUniversitiesRoute).toBe("function");

    const listHandler = apiRoute(
      listUniversitiesEndpoint,
      createListUniversitiesHandler(makeDeps()),
    );
    const res = await listHandler(new Request(`${TEST_ORIGIN}/api/v1/universities`), noParams);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{ id: string; code: string; name: string }>;
    expect(body).toEqual([
      { id: dutId, code: "DUT", name: "Trường ĐH Bách khoa" },
      { id: vkuId, code: "VKU", name: "Trường ĐH CNTT&TT Việt - Hàn" },
    ]);
  });
});

describe("Sinh viên Google Workspace đã xác minh", () => {
  it("không cho gửi OTP, xác minh OTP hoặc khai báo MSSV dự phòng (409 CONFLICT)", async () => {
    const auth = await createUserWithSession(`gw.${randomUUID().slice(0, 6)}@vku.udn.vn`);
    const deps = makeDeps();
    const requestOtp = apiRoute(
      requestSchoolEmailOtpEndpoint,
      createRequestSchoolEmailOtpHandler(deps),
    );
    const verifyOtp = apiRoute(
      verifySchoolEmailOtpEndpoint,
      createVerifySchoolEmailOtpHandler(deps),
    );
    const studentIdentity = apiRoute(
      updateStudentIdentityEndpoint,
      createUpdateStudentIdentityHandler(deps),
    );

    const reqRes = await requestOtp(
      authedJson("/api/v1/me/school-email/request-otp", "POST", auth.token, auth.csrf, {
        schoolEmail: "other@sv1.dut.udn.vn",
      }),
      noParams,
    );
    expect(reqRes.status).toBe(409);

    const verRes = await verifyOtp(
      authedJson("/api/v1/me/school-email/verify-otp", "POST", auth.token, auth.csrf, {
        schoolEmail: "other@sv1.dut.udn.vn",
        code: "123456",
      }),
      noParams,
    );
    expect(verRes.status).toBe(409);

    const idRes = await studentIdentity(
      authedJson("/api/v1/me/student-identity", "PUT", auth.token, auth.csrf, {
        universityId: dutId,
        studentCode: "102210001",
      }),
      noParams,
    );
    expect(idRes.status).toBe(409);
  });
});

describe("API-133 & API-134: xác minh email trường bằng OTP 6 số qua Redis + Mailpit", () => {
  it("lối Giảng viên từ chối email sinh viên trước khi gửi mã, vẫn nhận tên miền dùng chung", async () => {
    const auth = await createUserWithSession(`personal.${randomUUID().slice(0, 6)}@gmail.com`);
    const requestOtp = apiRoute(
      requestSchoolEmailOtpEndpoint,
      createRequestSchoolEmailOtpHandler(makeDeps()),
    );
    const request = (schoolEmail: string) => {
      touchedSchoolEmails.add(schoolEmail);
      return requestOtp(
        authedJson("/api/v1/me/school-email/request-otp", "POST", auth.token, auth.csrf, {
          schoolEmail,
          forStaffRole: true,
        }),
        noParams,
      );
    };

    const student = await request(`sv-${randomUUID().slice(0, 8)}@sv1.dut.udn.vn`);
    expect(student.status).toBe(400);
    expect(((await student.json()) as ErrorBody).message).toBe(
      "Đây là email sinh viên của trường.",
    );
    // Lần bị từ chối không tính vào giới hạn 60 giây, và VKU chỉ có một tên miền nên vẫn nhận mã.
    expect((await request(`gv-${randomUUID().slice(0, 8)}@vku.udn.vn`)).status).toBe(202);
  });

  it("từ chối tên miền ngoài danh sách, tên miền tắt hoặc trường ngừng", async () => {
    const auth = await createUserWithSession(`personal.${randomUUID().slice(0, 6)}@gmail.com`);
    const requestOtp = apiRoute(
      requestSchoolEmailOtpEndpoint,
      createRequestSchoolEmailOtpHandler(makeDeps()),
    );

    for (const badEmail of ["sv@gmail.com", "sv@tat.udn.vn", "sv@old.udn.vn"]) {
      const res = await requestOtp(
        authedJson("/api/v1/me/school-email/request-otp", "POST", auth.token, auth.csrf, {
          schoolEmail: badEmail,
        }),
        noParams,
      );
      expect(res.status).toBe(400);
      expect(((await res.json()) as ErrorBody).errorCode).toBe("SCHOOL_EMAIL_DOMAIN_NOT_ALLOWED");
    }
  });

  it("gửi OTP vào Mailpit, đọc mã qua API Mailpit, xác minh email cán bộ Microsoft 365 và đổi vai trò sang STAFF", async () => {
    const auth = await createUserWithSession(`personal.${randomUUID().slice(0, 6)}@gmail.com`);
    // Tên miền cán bộ (@dut.udn.vn) nên tài khoản chuyển sang STAFF (ADR-57).
    const targetSchoolEmail = `otp-${randomUUID().slice(0, 8)}@dut.udn.vn`;
    const deps = makeDeps();
    const requestOtp = apiRoute(
      requestSchoolEmailOtpEndpoint,
      createRequestSchoolEmailOtpHandler(deps),
    );
    const verifyOtp = apiRoute(
      verifySchoolEmailOtpEndpoint,
      createVerifySchoolEmailOtpHandler(deps),
    );

    const reqRes = await requestOtp(
      authedJson("/api/v1/me/school-email/request-otp", "POST", auth.token, auth.csrf, {
        schoolEmail: targetSchoolEmail.toUpperCase(),
      }),
      noParams,
    );
    expect(reqRes.status).toBe(202);
    expect(await reqRes.json()).toEqual({ expiresInSeconds: 600, resendAfterSeconds: 60 });

    // Kiểm tra Redis lưu hash SHA-256 (không lưu plaintext) và TTL ~10 phút.
    const otpKey = schoolEmailOtpKey(auth.userId);
    const storedHash = await redis.hget(otpKey, "codeHash");
    const ttl = await redis.ttl(otpKey);
    expect(storedHash).toMatch(/^[0-9a-f]{64}$/);
    expect(ttl).toBeGreaterThan(550);
    expect(ttl).toBeLessThanOrEqual(600);

    // Đọc mã OTP thật từ Mailpit API.
    const realCode = await readLatestOtpFromMailpit(targetSchoolEmail);
    expect(storedHash).not.toBe(realCode);

    // Gọi lại request-otp ngay lập tức phải bị 429 RATE_LIMITED.
    const rateLimited = await requestOtp(
      authedJson("/api/v1/me/school-email/request-otp", "POST", auth.token, auth.csrf, {
        schoolEmail: targetSchoolEmail,
      }),
      noParams,
    );
    expect(rateLimited.status).toBe(429);
    expect(Number(rateLimited.headers.get("retry-after"))).toBeGreaterThan(0);

    // Thử sai 1 lần vẫn chưa hủy mã.
    const wrongCode = realCode === "000000" ? "111111" : "000000";
    const wrongRes = await verifyOtp(
      authedJson("/api/v1/me/school-email/verify-otp", "POST", auth.token, auth.csrf, {
        schoolEmail: targetSchoolEmail,
        code: wrongCode,
      }),
      noParams,
    );
    expect(wrongRes.status).toBe(400);
    expect(((await wrongRes.json()) as ErrorBody).errorCode).toBe("OTP_INVALID_OR_EXPIRED");

    // Gửi đúng mã đọc từ Mailpit → cấp DOMAIN_VERIFIED ngay và đổi systemRole = STAFF.
    const okRes = await verifyOtp(
      authedJson("/api/v1/me/school-email/verify-otp", "POST", auth.token, auth.csrf, {
        schoolEmail: targetSchoolEmail,
        code: realCode,
      }),
      noParams,
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({
      universityId: dutId,
      schoolEmail: targetSchoolEmail,
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: TEST_NOW.toISOString(),
      systemRole: "STAFF",
    });

    const user = await prisma.user.findUniqueOrThrow({ where: { id: auth.userId } });
    expect(user).toMatchObject({
      universityId: dutId,
      schoolEmail: targetSchoolEmail,
      verificationStatus: "DOMAIN_VERIFIED",
      systemRole: "STAFF",
    });
    expect(
      await prisma.auditLog.findMany({
        where: { targetId: auth.userId, action: "SYSTEM_ROLE_CHANGED" },
        select: { actorId: true, beforeData: true, afterData: true },
      }),
    ).toEqual([
      {
        actorId: auth.userId,
        beforeData: { systemRole: "STUDENT" },
        afterData: { systemRole: "STAFF" },
      },
    ]);

    // Mã đã dùng bị xóa khỏi Redis; gửi lại mã cũ bị từ chối.
    expect(await redis.exists(otpKey)).toBe(0);
    const replayRes = await verifyOtp(
      authedJson("/api/v1/me/school-email/verify-otp", "POST", auth.token, auth.csrf, {
        schoolEmail: targetSchoolEmail,
        code: realCode,
      }),
      noParams,
    );
    expect(replayRes.status).toBe(409);
  });

  it("hủy mã sau 5 lần nhập sai (OTP_MAX_ATTEMPTS) và từ chối mã đã hết hạn", async () => {
    const auth = await createUserWithSession(`personal.${randomUUID().slice(0, 6)}@gmail.com`);
    const schoolEmail = `max-${randomUUID().slice(0, 8)}@sv1.dut.udn.vn`;
    const deps = makeDeps();
    const requestOtp = apiRoute(
      requestSchoolEmailOtpEndpoint,
      createRequestSchoolEmailOtpHandler(deps),
    );
    const verifyOtp = apiRoute(
      verifySchoolEmailOtpEndpoint,
      createVerifySchoolEmailOtpHandler(deps),
    );

    const reqRes = await requestOtp(
      authedJson("/api/v1/me/school-email/request-otp", "POST", auth.token, auth.csrf, {
        schoolEmail,
      }),
      noParams,
    );
    expect(reqRes.status).toBe(202);
    const realCode = await readLatestOtpFromMailpit(schoolEmail);
    const wrongCode = realCode === "999999" ? "888888" : "999999";

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await verifyOtp(
        authedJson("/api/v1/me/school-email/verify-otp", "POST", auth.token, auth.csrf, {
          schoolEmail,
          code: wrongCode,
        }),
        noParams,
      );
      expect(res.status).toBe(400);
      expect(((await res.json()) as ErrorBody).errorCode).toBe("OTP_INVALID_OR_EXPIRED");
    }

    // Lần thứ 5 sai → OTP_MAX_ATTEMPTS và xóa key Redis.
    const fifthRes = await verifyOtp(
      authedJson("/api/v1/me/school-email/verify-otp", "POST", auth.token, auth.csrf, {
        schoolEmail,
        code: wrongCode,
      }),
      noParams,
    );
    expect(fifthRes.status).toBe(400);
    expect(((await fifthRes.json()) as ErrorBody).errorCode).toBe("OTP_MAX_ATTEMPTS");
    expect(await redis.exists(schoolEmailOtpKey(auth.userId))).toBe(0);

    // Sau khi bị hủy (hoặc hết TTL), nhập đúng mã cũ cũng không hợp lệ.
    const afterCancelled = await verifyOtp(
      authedJson("/api/v1/me/school-email/verify-otp", "POST", auth.token, auth.csrf, {
        schoolEmail,
        code: realCode,
      }),
      noParams,
    );
    expect(afterCancelled.status).toBe(400);
    expect(((await afterCancelled.json()) as ErrorBody).errorCode).toBe("OTP_INVALID_OR_EXPIRED");
  });

  it("chặn hai tài khoản cùng gửi OTP tới một school_email trong 60s (429), giới hạn 5 lần/giờ theo userId & school_email, và chặn trùng school_email (409)", async () => {
    const authA = await createUserWithSession(`personal.${randomUUID().slice(0, 6)}@gmail.com`);
    const authB = await createUserWithSession(`personal.${randomUUID().slice(0, 6)}@gmail.com`);
    const sharedSchoolEmail = `dup-${randomUUID().slice(0, 8)}@sv1.dut.udn.vn`;
    touchedSchoolEmails.add(sharedSchoolEmail);
    const deps = makeDeps();
    const requestOtp = apiRoute(
      requestSchoolEmailOtpEndpoint,
      createRequestSchoolEmailOtpHandler(deps),
    );
    const verifyOtp = apiRoute(
      verifySchoolEmailOtpEndpoint,
      createVerifySchoolEmailOtpHandler(deps),
    );

    // Tài khoản A gửi OTP tới sharedSchoolEmail → 202.
    const reqA = await requestOtp(
      authedJson("/api/v1/me/school-email/request-otp", "POST", authA.token, authA.csrf, {
        schoolEmail: sharedSchoolEmail,
      }),
      noParams,
    );
    expect(reqA.status).toBe(202);
    const codeA = await readLatestOtpFromMailpit(sharedSchoolEmail);

    // Tài khoản B gửi ngay tới cùng sharedSchoolEmail (kể cả viết hoa) → 429 RATE_LIMITED theo D18.
    const reqBImmediate = await requestOtp(
      authedJson("/api/v1/me/school-email/request-otp", "POST", authB.token, authB.csrf, {
        schoolEmail: sharedSchoolEmail.toUpperCase(),
      }),
      noParams,
    );
    expect(reqBImmediate.status).toBe(429);
    expect(Number(reqBImmediate.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(((await reqBImmediate.json()) as ErrorBody).errorCode).toBe("RATE_LIMITED");

    // Người A xác minh thành công.
    const verA = await verifyOtp(
      authedJson("/api/v1/me/school-email/verify-otp", "POST", authA.token, authA.csrf, {
        schoolEmail: sharedSchoolEmail,
        code: codeA,
      }),
      noParams,
    );
    expect(verA.status).toBe(200);

    // Sau khi hết cooldown, người B gửi request-otp tới email đã gắn cho A → 409 SCHOOL_EMAIL_TAKEN.
    await redis.del(
      schoolEmailCooldownKey(authB.userId),
      schoolEmailTargetCooldownKey(hashSchoolEmailTarget(sharedSchoolEmail)),
    );
    const dupReqB = await requestOtp(
      authedJson("/api/v1/me/school-email/request-otp", "POST", authB.token, authB.csrf, {
        schoolEmail: sharedSchoolEmail,
      }),
      noParams,
    );
    expect(dupReqB.status).toBe(409);
    expect(((await dupReqB.json()) as ErrorBody).errorCode).toBe("SCHOOL_EMAIL_TAKEN");

    // Giới hạn 5 lần/giờ theo school_email kể cả khi xoay vòng nhiều tài khoản Google khác nhau (D18).
    const targetHourlyEmail = `email-hour-${randomUUID().slice(0, 8)}@sv1.dut.udn.vn`;
    touchedSchoolEmails.add(targetHourlyEmail);
    const targetEmailHash = hashSchoolEmailTarget(targetHourlyEmail);
    for (let i = 1; i <= 5; i += 1) {
      await redis.del(schoolEmailTargetCooldownKey(targetEmailHash));
      const sender = await createUserWithSession(`spam.${i}.${randomUUID().slice(0, 6)}@gmail.com`);
      const r = await requestOtp(
        authedJson("/api/v1/me/school-email/request-otp", "POST", sender.token, sender.csrf, {
          schoolEmail: targetHourlyEmail,
        }),
        noParams,
      );
      expect(r.status).toBe(202);
    }
    await redis.del(schoolEmailTargetCooldownKey(targetEmailHash));
    const sixthSender = await createUserWithSession(`spam.6.${randomUUID().slice(0, 6)}@gmail.com`);
    const sixthToSameEmail = await requestOtp(
      authedJson(
        "/api/v1/me/school-email/request-otp",
        "POST",
        sixthSender.token,
        sixthSender.csrf,
        { schoolEmail: targetHourlyEmail },
      ),
      noParams,
    );
    expect(sixthToSameEmail.status).toBe(429);
    expect(((await sixthToSameEmail.json()) as ErrorBody).errorCode).toBe("RATE_LIMITED");

    // Giới hạn 5 lần/giờ theo userId kể cả khi đổi sang email trường khác nhau.
    const authRate = await createUserWithSession(`rate.${randomUUID().slice(0, 6)}@gmail.com`);
    for (let i = 1; i <= 5; i += 1) {
      await redis.del(schoolEmailCooldownKey(authRate.userId));
      const perCallEmail = `rate-${i}-${randomUUID().slice(0, 8)}@sv1.dut.udn.vn`;
      touchedSchoolEmails.add(perCallEmail);
      const r = await requestOtp(
        authedJson("/api/v1/me/school-email/request-otp", "POST", authRate.token, authRate.csrf, {
          schoolEmail: perCallEmail,
        }),
        noParams,
      );
      expect(r.status).toBe(202);
    }
    await redis.del(schoolEmailCooldownKey(authRate.userId));
    const sixthEmail = `rate-6-${randomUUID().slice(0, 8)}@sv1.dut.udn.vn`;
    touchedSchoolEmails.add(sixthEmail);
    const sixth = await requestOtp(
      authedJson("/api/v1/me/school-email/request-otp", "POST", authRate.token, authRate.csrf, {
        schoolEmail: sixthEmail,
      }),
      noParams,
    );
    expect(sixth.status).toBe(429);
    expect(((await sixth.json()) as ErrorBody).errorCode).toBe("RATE_LIMITED");
  });

  it("rollback khi gửi SMTP lỗi hoàn lại cả cooldown lẫn bộ đếm giờ cho userId và school_email", async () => {
    const authRollback = await createUserWithSession(`rb.${randomUUID().slice(0, 6)}@gmail.com`);
    const rbEmail = `rb-${randomUUID().slice(0, 8)}@sv1.dut.udn.vn`;
    touchedSchoolEmails.add(rbEmail);
    const brokenDeps: MeDeps = {
      ...makeDeps(),
      mailer: () => ({
        send: () => Promise.reject(new Error("SMTP_TEMP_FAIL")),
        close: () => Promise.resolve(),
      }),
    };
    const brokenRequestOtp = apiRoute(
      requestSchoolEmailOtpEndpoint,
      createRequestSchoolEmailOtpHandler(brokenDeps),
    );

    const failRes = await brokenRequestOtp(
      authedJson(
        "/api/v1/me/school-email/request-otp",
        "POST",
        authRollback.token,
        authRollback.csrf,
        { schoolEmail: rbEmail },
      ),
      noParams,
    );
    expect(failRes.status).toBe(503);

    const emailHash = hashSchoolEmailTarget(rbEmail);
    expect(await redis.exists(schoolEmailOtpKey(authRollback.userId))).toBe(0);
    expect(await redis.exists(schoolEmailCooldownKey(authRollback.userId))).toBe(0);
    expect(await redis.exists(schoolEmailHourlyKey(authRollback.userId))).toBe(0);
    expect(await redis.exists(schoolEmailTargetCooldownKey(emailHash))).toBe(0);
    expect(await redis.exists(schoolEmailTargetHourlyKey(emailHash))).toBe(0);
  });

  it("trả 409 SCHOOL_EMAIL_TAKEN ở verify-otp nếu tài khoản khác kịp xác minh trước", async () => {
    const authC = await createUserWithSession(`c.${randomUUID().slice(0, 6)}@gmail.com`);
    const authD = await createUserWithSession(`d.${randomUUID().slice(0, 6)}@gmail.com`);
    const raceEmail = `race-${randomUUID().slice(0, 8)}@sv1.dut.udn.vn`;
    touchedSchoolEmails.add(raceEmail);

    let fixedCode = "135790";
    const hmacStore = createRedisSchoolEmailOtpStore(redis, { hmacSecret: "it-hmac-secret" });
    const deps: MeDeps = {
      ...makeDeps(),
      otpStore: () => hmacStore,
      generateOtpCode: () => fixedCode,
    };
    const requestOtp = apiRoute(
      requestSchoolEmailOtpEndpoint,
      createRequestSchoolEmailOtpHandler(deps),
    );
    const verifyOtp = apiRoute(
      verifySchoolEmailOtpEndpoint,
      createVerifySchoolEmailOtpHandler(deps),
    );

    const reqC = await requestOtp(
      authedJson("/api/v1/me/school-email/request-otp", "POST", authC.token, authC.csrf, {
        schoolEmail: raceEmail,
      }),
      noParams,
    );
    expect(reqC.status).toBe(202);

    // Giả lập đã qua 60s cooldown theo email (trong khi OTP 10 phút của C vẫn còn hiệu lực).
    await redis.del(schoolEmailTargetCooldownKey(hashSchoolEmailTarget(raceEmail)));

    fixedCode = "246801";
    const reqD = await requestOtp(
      authedJson("/api/v1/me/school-email/request-otp", "POST", authD.token, authD.csrf, {
        schoolEmail: raceEmail,
      }),
      noParams,
    );
    expect(reqD.status).toBe(202);

    const verC = await verifyOtp(
      authedJson("/api/v1/me/school-email/verify-otp", "POST", authC.token, authC.csrf, {
        schoolEmail: raceEmail,
        code: "135790",
      }),
      noParams,
    );
    expect(verC.status).toBe(200);

    const verD = await verifyOtp(
      authedJson("/api/v1/me/school-email/verify-otp", "POST", authD.token, authD.csrf, {
        schoolEmail: raceEmail,
        code: "246801",
      }),
      noParams,
    );
    expect(verD.status).toBe(409);
    expect(((await verD.json()) as ErrorBody).errorCode).toBe("SCHOOL_EMAIL_TAKEN");
  });
});

describe("API-08 PUT /api/v1/me/student-identity (luồng dự phòng)", () => {
  it("trả 403 CONSENT_REQUIRED khi mới đồng ý CORE_PROCESSING nhưng chưa đồng ý STUDENT_CODE", async () => {
    const auth = await createUserWithSession(`noconsent.${randomUUID().slice(0, 6)}@gmail.com`, {
      consents: ["CORE_PROCESSING"],
    });
    const studentIdentity = apiRoute(
      updateStudentIdentityEndpoint,
      createUpdateStudentIdentityHandler(makeDeps()),
    );

    const res = await studentIdentity(
      authedJson("/api/v1/me/student-identity", "PUT", auth.token, auth.csrf, {
        universityId: dutId,
        studentCode: "102210001",
      }),
      noParams,
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as ErrorBody).errorCode).toBe("CONSENT_REQUIRED");
  });

  it("gán Trường + MSSV ở trạng thái UNVERIFIED khi đã đồng ý STUDENT_CODE, chặn trùng MSSV cùng trường", async () => {
    const auth1 = await createUserWithSession(`id1.${randomUUID().slice(0, 6)}@gmail.com`, {
      consents: ["CORE_PROCESSING", "STUDENT_CODE"],
    });
    const auth2 = await createUserWithSession(`id2.${randomUUID().slice(0, 6)}@gmail.com`, {
      consents: ["CORE_PROCESSING", "STUDENT_CODE"],
    });
    const studentIdentity = apiRoute(
      updateStudentIdentityEndpoint,
      createUpdateStudentIdentityHandler(makeDeps()),
    );

    const badUni = await studentIdentity(
      authedJson("/api/v1/me/student-identity", "PUT", auth1.token, auth1.csrf, {
        universityId: inactiveUniId,
        studentCode: "102210009",
      }),
      noParams,
    );
    expect(badUni.status).toBe(404);

    const sharedCode = `SV${randomUUID().slice(0, 6).toUpperCase()}`;
    const ok1 = await studentIdentity(
      authedJson("/api/v1/me/student-identity", "PUT", auth1.token, auth1.csrf, {
        universityId: dutId,
        studentCode: sharedCode,
      }),
      noParams,
    );
    expect(ok1.status).toBe(200);
    expect(await ok1.json()).toEqual({
      universityId: dutId,
      studentCode: sharedCode,
      verificationStatus: "UNVERIFIED",
    });

    const user1 = await prisma.user.findUniqueOrThrow({ where: { id: auth1.userId } });
    expect(user1).toMatchObject({
      universityId: dutId,
      studentCode: sharedCode,
      verificationStatus: "UNVERIFIED",
      systemRole: "STUDENT",
    });

    // Trùng MSSV trong cùng trường → 409 CONFLICT.
    const dupSameSchool = await studentIdentity(
      authedJson("/api/v1/me/student-identity", "PUT", auth2.token, auth2.csrf, {
        universityId: dutId,
        studentCode: sharedCode,
      }),
      noParams,
    );
    expect(dupSameSchool.status).toBe(409);

    // Cùng MSSV nhưng khác trường → hợp lệ.
    const okOtherSchool = await studentIdentity(
      authedJson("/api/v1/me/student-identity", "PUT", auth2.token, auth2.csrf, {
        universityId: vkuId,
        studentCode: sharedCode,
      }),
      noParams,
    );
    expect(okOtherSchool.status).toBe(200);
  });

  it("tài khoản SUSPENDED bị chặn 403 ACCOUNT_SUSPENDED", async () => {
    const suspended = await createUserWithSession(`susp.${randomUUID().slice(0, 6)}@gmail.com`, {
      accountStatus: "SUSPENDED",
      consents: ["CORE_PROCESSING", "STUDENT_CODE"],
    });
    const studentIdentity = apiRoute(
      updateStudentIdentityEndpoint,
      createUpdateStudentIdentityHandler(makeDeps()),
    );
    const res = await studentIdentity(
      authedJson("/api/v1/me/student-identity", "PUT", suspended.token, suspended.csrf, {
        universityId: dutId,
        studentCode: "102210099",
      }),
      noParams,
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as ErrorBody).errorCode).toBe("ACCOUNT_SUSPENDED");
  });
});
