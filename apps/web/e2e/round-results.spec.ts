import { expect, test } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";

import { createSession, deriveCsrfToken, SESSION_COOKIE } from "../lib/auth/session";
import { createRoundResultsFixture } from "../lib/judging/results-fixture";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL thử nghiệm riêng");

test("BTC giải quyết đồng hạng và xem dự thảo, sinh viên không thấy kết quả", async ({
  request,
}, info) => {
  test.skip(info.project.name !== "chromium-desktop", "Luồng chỉ gọi API, chạy trên một project");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Thiếu DATABASE_URL cho E2E");
  const db = createPrismaClient(url);
  try {
    const now = new Date();
    const { organizer, student, round, payload } = await createRoundResultsFixture(db, now);
    const [organizerSession, studentSession] = await Promise.all(
      [organizer, student].map((user) =>
        createSession(db, {
          userId: user.id,
          systemRole: user.systemRole,
          now,
          userAgent: "Playwright",
        }),
      ),
    );
    const headers = {
      cookie: `${SESSION_COOKIE}=${organizerSession!.token}`,
      "x-csrf-token": deriveCsrfToken(organizerSession!.token),
    };
    const path = `/api/v1/organizer/rounds/${round.id}`;
    const rankings = await request.get(`${path}/rankings`, { headers });
    await expect(rankings).toBeOK();
    expect(await rankings.json()).toMatchObject({ tieGroups: [{ rank: 1 }] });
    await expect(await request.put(`${path}/results`, { headers, data: payload })).toBeOK();
    const preview = await request.get(`${path}/results/preview`, { headers });
    await expect(preview).toBeOK();
    expect(await preview.json()).toMatchObject({
      privateLayer: expect.arrayContaining([
        expect.objectContaining({ councilComment: "Nhận xét riêng" }),
      ]),
    });
    const studentHeaders = { cookie: `${SESSION_COOKIE}=${studentSession!.token}` };
    expect(
      (await request.get(`${path}/results/preview`, { headers: studentHeaders })).status(),
    ).toBe(404);
    const profile = await request.get("/api/v1/me", { headers: studentHeaders });
    await expect(profile).toBeOK();
    expect(await profile.json()).toMatchObject({ achievements: [] });
  } finally {
    await db.$disconnect();
  }
});
