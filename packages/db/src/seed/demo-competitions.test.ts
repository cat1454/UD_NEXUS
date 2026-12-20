import { describe, expect, it } from "vitest";

import { DEMO_ACCOUNTS, verifiedAddress } from "./demo-accounts";
import {
  COMPETITION_STATUSES,
  COMPETITION_TEMPLATES,
  DEMO_COMPETITION_ACCOUNTS,
  DEMO_COMPETITIONS,
  DEMO_ORGANIZER_UNITS,
} from "./demo-competitions";
import {
  criterionScores,
  eligibleJudges,
  entryAverages,
  resolveMoment,
} from "./demo-competitions-seed";
import { REFERENCE_DATA } from "./reference-data";

const NOW = new Date("2026-12-20T17:40:00Z");
const ALL_ACCOUNTS = [...DEMO_ACCOUNTS, ...DEMO_COMPETITION_ACCOUNTS];
const accountByKey = new Map(ALL_ACCOUNTS.map((account) => [account.key, account]));
const universityOf = (key: string) => accountByKey.get(key)?.universityCode;
const activeDomains = REFERENCE_DATA.emailDomains.filter((d) => d.isActive);
const universityCodes = new Set(REFERENCE_DATA.universities.map((u) => u.code));
const at = (moment: Parameters<typeof resolveMoment>[0]) => resolveMoment(moment, NOW).getTime();

describe("resolveMoment", () => {
  it("tính theo ngày giờ Việt Nam, mặc định 20:00", () => {
    // 00:40 ngày 21/12 giờ Việt Nam → hôm nay là 21/12.
    expect(resolveMoment({ day: 0 }, NOW).toISOString()).toBe("2026-12-21T13:00:00.000Z");
    expect(resolveMoment({ day: -1, hour: 8 }, NOW).toISOString()).toBe("2026-12-20T01:00:00.000Z");
  });
});

describe("criterionScores", () => {
  it("cho điểm trong thang 1–10, lẻ 0,1", () => {
    for (const value of criterionScores(9.9, 2, 1, 5)) {
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(10);
      expect(Math.round(value * 10)).toBeCloseTo(value * 10, 6);
    }
  });
});

describe("DEMO_COMPETITION_ACCOUNTS", () => {
  it("không trùng key, email hay provider_subject với tài khoản mẫu T-011", () => {
    for (const pick of [
      (a: (typeof ALL_ACCOUNTS)[number]) => a.key,
      (a: (typeof ALL_ACCOUNTS)[number]) => a.email,
      (a: (typeof ALL_ACCOUNTS)[number]) => a.providerSubject,
    ]) {
      const values = ALL_ACCOUNTS.map(pick);
      expect(new Set(values).size).toBe(values.length);
    }
  });

  it("email trường của sinh viên DOMAIN_VERIFIED khớp tên miền đang bật của đúng trường", () => {
    for (const account of DEMO_COMPETITION_ACCOUNTS) {
      expect(account.email, account.key).toBe(account.email.toLowerCase());
      expect(account.email, account.key).toMatch(/^seed\./);
      if (account.verificationStatus !== "DOMAIN_VERIFIED") continue;
      const address = verifiedAddress(account);
      const rule = activeDomains.find((d) => d.domain === address.slice(address.indexOf("@") + 1));
      expect(rule?.universityCode, account.key).toBe(account.universityCode);
    }
  });

  it("giám khảo là STAFF do Admin xác minh thủ công", () => {
    for (const account of DEMO_COMPETITION_ACCOUNTS.filter((a) => a.persona === "JUDGE")) {
      expect(account.systemRole).toBe("STAFF");
      expect(account.verificationStatus).toBe("MANUALLY_VERIFIED");
      expect(account.verifiedByKey).toBe("admin");
    }
  });

  it("có sinh viên của đủ các trường thành viên", () => {
    const covered = new Set(
      DEMO_COMPETITION_ACCOUNTS.filter((a) => a.persona === "STUDENT").map((a) => a.universityCode),
    );
    expect(covered).toEqual(universityCodes);
  });
});

describe("DEMO_ORGANIZER_UNITS", () => {
  it("thuộc trường có trong danh mục và không trùng tên trong cùng trường", () => {
    const names = DEMO_ORGANIZER_UNITS.map((u) => `${u.universityCode}:${u.name.toLowerCase()}`);
    expect(new Set(names).size).toBe(names.length);
    for (const unit of DEMO_ORGANIZER_UNITS)
      expect(universityCodes.has(unit.universityCode)).toBe(true);
  });
});

describe("DEMO_COMPETITIONS", () => {
  it("phủ đủ ba biểu mẫu và các trạng thái trừ ARCHIVED", () => {
    expect(new Set(DEMO_COMPETITIONS.map((c) => c.template))).toEqual(
      new Set(COMPETITION_TEMPLATES),
    );
    expect(new Set(DEMO_COMPETITIONS.map((c) => c.status))).toEqual(
      new Set(COMPETITION_STATUSES.filter((status) => status !== "ARCHIVED")),
    );
  });

  it("có cuộc thi còn hạn đăng ký và cuộc thi đã công bố kết quả cho trang chủ", () => {
    const open = DEMO_COMPETITIONS.filter(
      (c) => c.status === "PUBLISHED" && at(c.registrationDeadline) > NOW.getTime(),
    );
    expect(open.length).toBeGreaterThanOrEqual(2);
    expect(
      DEMO_COMPETITIONS.filter((c) => c.status === "RESULTS_PUBLISHED").length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("slug, tên, lĩnh vực và điều kiện đội hợp lệ theo CHECK của bảng competitions", () => {
    const slugs = DEMO_COMPETITIONS.map((c) => c.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const c of DEMO_COMPETITIONS) {
      expect(c.slug).toMatch(/^[a-z0-9_-]{1,120}$/);
      expect(c.title.length).toBeLessThanOrEqual(255);
      expect((c.field ?? "").length).toBeLessThanOrEqual(50);
      expect(c.minTeamSize).toBeGreaterThanOrEqual(1);
      expect(c.maxTeamSize).toBeGreaterThanOrEqual(c.minTeamSize);
      expect(c.minUniversities).toBeGreaterThanOrEqual(1);
      expect(c.minUniversities).toBeLessThanOrEqual(c.maxTeamSize);
      expect(DEMO_ORGANIZER_UNITS.some((u) => u.key === c.organizerUnit)).toBe(true);
    }
  });

  it("mỗi cuộc thi có nguồn tham khảo https và 3–5 tiêu chí chấm", () => {
    for (const c of DEMO_COMPETITIONS) {
      expect(c.references.length, c.slug).toBeGreaterThan(0);
      for (const ref of c.references) expect(ref.url).toMatch(/^https:\/\//);
      expect(c.rubric.length, c.slug).toBeGreaterThanOrEqual(3);
      expect(c.rubric.length, c.slug).toBeLessThanOrEqual(5);
      for (const criterion of c.rubric) expect(criterion.name.length).toBeLessThanOrEqual(120);
    }
  });

  it("vòng thi theo đúng thứ tự thời gian và trạng thái khớp lúc chạy seed", () => {
    for (const c of DEMO_COMPETITIONS) {
      let previousEnd = Number.NEGATIVE_INFINITY;
      for (const round of c.rounds) {
        const opens = at(round.opensAt);
        const deadline = at(round.submissionDeadline);
        const judging = at(round.judgingDeadline);
        expect(opens, `${c.slug} ${round.name}`).toBeGreaterThan(previousEnd);
        expect(deadline).toBeGreaterThan(opens);
        expect(judging).toBeGreaterThanOrEqual(deadline);
        previousEnd = judging;

        const now = NOW.getTime();
        if (round.status === "UPCOMING") expect(opens).toBeGreaterThan(now);
        if (round.status === "OPEN") expect([opens < now, deadline > now]).toEqual([true, true]);
        if (round.status === "JUDGING") expect(deadline).toBeLessThan(now);
        if (round.status === "DONE") {
          expect(round.results).toBe("PUBLISHED");
          expect(at(round.resultsPublishAt ?? { day: 999 })).toBeLessThan(now);
        }
        if (round.results === "PUBLISHED") expect(round.status).toBe("DONE");
        if (round.resultsPublishAt)
          expect(at(round.resultsPublishAt)).toBeGreaterThanOrEqual(judging);
      }
    }
  });

  it("trạng thái cuộc thi khớp trạng thái các vòng", () => {
    for (const c of DEMO_COMPETITIONS) {
      const statuses = c.rounds.map((r) => r.status);
      if (c.status === "DRAFT" || c.status === "PUBLISHED") {
        expect(
          statuses.every((s) => s === "UPCOMING" || s === "OPEN"),
          c.slug,
        ).toBe(true);
      }
      if (c.status === "JUDGING") expect(statuses, c.slug).toContain("JUDGING");
      if (c.status === "RESULTS_STAGED") expect(c.rounds.at(-1)?.results, c.slug).toBe("STAGED");
      if (c.status === "RESULTS_PUBLISHED")
        expect(
          statuses.every((s) => s === "DONE"),
          c.slug,
        ).toBe(true);
    }
  });

  it("đội hợp lệ: thành viên có thật, mỗi người một đội mỗi cuộc thi, đủ điều kiện khi ELIGIBLE", () => {
    for (const c of DEMO_COMPETITIONS) {
      const names = c.teams.map((t) => t.name.toLowerCase());
      expect(new Set(names).size, c.slug).toBe(names.length);
      const members = c.teams.flatMap((t) => t.members);
      expect(new Set(members).size, c.slug).toBe(members.length);
      for (const team of c.teams) {
        expect(team.name.length).toBeLessThanOrEqual(120);
        expect(team.members.length, team.key).toBeGreaterThan(0);
        expect(team.members.length, team.key).toBeLessThanOrEqual(c.maxTeamSize);
        for (const key of team.members) {
          const account = accountByKey.get(key);
          expect(account?.systemRole, `${team.key}/${key}`).toBe("STUDENT");
          expect(account?.accountStatus, `${team.key}/${key}`).toBe("ACTIVE");
        }
        const schools = new Set(team.members.map(universityOf));
        if (team.status === "ELIGIBLE") {
          expect(team.members.length, team.key).toBeGreaterThanOrEqual(c.minTeamSize);
          expect(schools.size, team.key).toBeGreaterThanOrEqual(c.minUniversities);
        } else {
          expect(team.neededAxis, team.key).toBeDefined();
        }
      }
    }
  });

  it("giám khảo, cố vấn là STAFF và bài nào cũng có giám khảo không cùng trường với đội", () => {
    for (const c of DEMO_COMPETITIONS) {
      for (const key of [...c.judges, ...c.mentors]) {
        expect(accountByKey.get(key)?.systemRole, `${c.slug}/${key}`).toBe("STAFF");
      }
      for (const round of c.rounds) {
        for (const entry of round.entries ?? []) {
          const team = c.teams.find((t) => t.key === entry.team);
          expect(team, `${c.slug}/${entry.team}`).toBeDefined();
          const judges = eligibleJudges(
            c.judges,
            new Set(team?.members.map((m) => universityOf(m) ?? "")),
            universityOf,
          );
          expect(judges.length, `${c.slug}/${entry.team}`).toBeGreaterThan(0);
          for (const key of Object.keys(entry.progress ?? {})) {
            expect(judges, `${c.slug}/${entry.team}/${key}`).toContain(key);
          }
          if (round.status !== "JUDGING") expect(entry.progress).toBeUndefined();
        }
      }
    }
  });

  it("kết quả: có mức giải khi AWARDED, đội vòng sau là đội ADVANCED vòng trước", () => {
    for (const c of DEMO_COMPETITIONS) {
      for (const [index, round] of c.rounds.entries()) {
        if (round.results) {
          expect(round.entries?.length, `${c.slug} ${round.name}`).toBeGreaterThan(0);
          for (const entry of round.entries ?? []) {
            expect(entry.outcome, entry.team).toBeDefined();
            if (entry.outcome === "AWARDED") expect(entry.awardTitle, entry.team).toBeTruthy();
            if (entry.medal) expect(entry.outcome).toBe("AWARDED");
            for (const p of Object.values(entry.progress ?? {})) expect(p).toBe("LOCKED");
          }
        }
        const previous = c.rounds[index - 1];
        if (previous?.results && round.entries) {
          const advanced = (previous.entries ?? [])
            .filter((e) => e.outcome === "ADVANCED")
            .map((e) => e.team);
          expect(round.entries.map((e) => e.team).sort(), `${c.slug} ${round.name}`).toEqual(
            advanced.sort(),
          );
        }
      }
    }
  });

  it("thứ tự đội trong vòng có kết quả khớp điểm trung bình tính từ phiếu chấm", () => {
    for (const c of DEMO_COMPETITIONS) {
      for (const round of c.rounds.filter((r) => r.results)) {
        const averages = [...entryAverages(c, round, universityOf).values()];
        for (const [i, value] of averages.entries()) {
          expect(value, `${c.slug} ${round.name}`).not.toBeNull();
          if (i > 0) expect(value ?? 0).toBeLessThan(averages[i - 1] ?? 0);
        }
      }
    }
  });
});
