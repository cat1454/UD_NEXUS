// TC-16 → TC-19 (06-phien-ghep-doi-test-cases.md): lựa chọn cuối phiên và kết quả phòng (N04, QT3, QT5).
import { describe, expect, it } from "vitest";

import {
  DROP_CHOICES,
  buildDropRoomOutcome,
  decideDropOutcome,
  dropChoiceBodySchema,
  dropSubmitChoiceSchema,
  isDropChoiceWindowOpen,
  isDropRoomDue,
  lowerDropChoice,
  parseDropRoomOutcomeMessage,
  dropRoomOutcomeMessage,
  savedConnectionExpiresAt,
  type DropChoice,
  type DropOutcomeAccount,
  type DropOutcomeFacts,
} from "./choice";

const RULES = { minTeamSize: 2, maxTeamSize: 4, minUniversities: 2 };
const acct = (userId: string, universityId: string | null, over = {}): DropOutcomeAccount => ({
  userId,
  universityId,
  accountStatus: "ACTIVE",
  hasActiveTeam: false,
  ...over,
});
const oneOnOne = (a = acct("a", "u1"), b = acct("b", "u2"), rules = RULES): DropOutcomeFacts => ({
  kind: "ONE_ON_ONE",
  competition: rules,
  accounts: [a, b],
});
const teamFacts = (over: Partial<Extract<DropOutcomeFacts, { kind: "TEAM_CANDIDATE" }>> = {}) =>
  ({
    kind: "TEAM_CANDIDATE",
    competition: RULES,
    team: {
      status: "RECRUITING",
      members: [
        { userId: "l", universityId: "u1", role: "LEADER" },
        { userId: "m", universityId: "u1", role: "MEMBER" },
      ],
    },
    leaderUserId: "l",
    leader: acct("l", "u1", { hasActiveTeam: true }),
    candidate: acct("c", "u2"),
    ...over,
  }) satisfies DropOutcomeFacts;

const CHOICES: (DropChoice | null)[] = [...DROP_CHOICES, null];

describe("lowerDropChoice (TC-19)", () => {
  it("mọi cặp, cả hai chiều: kết quả là lựa chọn thấp hơn, không chọn = END", () => {
    for (const a of CHOICES) {
      for (const b of CHOICES) {
        const rank = (c: DropChoice | null) => DROP_CHOICES.indexOf(c ?? "END");
        const expected = DROP_CHOICES[Math.min(rank(a), rank(b))];
        expect(lowerDropChoice(a, b)).toBe(expected);
        expect(lowerDropChoice(b, a)).toBe(expected);
      }
    }
  });
});

describe("decideDropOutcome (TC-17, TC-18, TC-19)", () => {
  it("mọi cặp lựa chọn không phải REVEAL+REVEAL, cả hai chiều, không lộ danh tính", () => {
    for (const a of CHOICES) {
      for (const b of CHOICES) {
        if (a === "REVEAL" && b === "REVEAL") continue;
        for (const facts of [oneOnOne(), teamFacts()]) {
          const forward = decideDropOutcome({ isEndedEarly: false, choices: [a, b], facts });
          const backward = decideDropOutcome({ isEndedEarly: false, choices: [b, a], facts });
          const hasEnd = a === null || b === null || a === "END" || b === "END";
          expect(forward.outcome).toBe(hasEnd ? "ENDED" : "CONNECTION_SAVED");
          expect(backward).toEqual(forward);
          expect(forward.teamStatus).toBeNull();
        }
      }
    }
  });

  it("thiếu lựa chọn của một bên (phòng chưa đủ hai người quyết định) là ENDED", () => {
    const decision = decideDropOutcome({ isEndedEarly: false, choices: ["REVEAL"], facts: null });
    expect(decision.outcome).toBe("ENDED");
  });

  it("phòng kết thúc sớm luôn là ENDED dù hai bên đã chọn REVEAL", () => {
    const decision = decideDropOutcome({
      isEndedEarly: true,
      choices: ["REVEAL", "REVEAL"],
      facts: oneOnOne(),
    });
    expect(decision.outcome).toBe("ENDED");
  });

  describe("ONE_ON_ONE REVEAL + REVEAL (TC-17)", () => {
    const decide = (facts: DropOutcomeFacts) =>
      decideDropOutcome({ isEndedEarly: false, choices: ["REVEAL", "REVEAL"], facts });

    it("(a) khác trường, min 2 người, min 2 trường: TEAM_FORMED và ELIGIBLE", () => {
      expect(decide(oneOnOne())).toMatchObject({
        outcome: "TEAM_FORMED",
        teamStatus: "ELIGIBLE",
        leaderUserId: "a",
        reasons: [],
      });
    });

    it("(b) cùng trường, min 2 trường: TEAM_FORMED nhưng RECRUITING", () => {
      expect(decide(oneOnOne(acct("a", "u1"), acct("b", "u1")))).toMatchObject({
        outcome: "TEAM_FORMED",
        teamStatus: "RECRUITING",
      });
    });

    it("(c) khác trường nhưng min_team_size = 3: TEAM_FORMED nhưng RECRUITING", () => {
      expect(decide(oneOnOne(undefined, undefined, { ...RULES, minTeamSize: 3 }))).toMatchObject({
        outcome: "TEAM_FORMED",
        teamStatus: "RECRUITING",
      });
    });

    it("(d) một bên đã vào đội khác: không lập đội, hạ xuống CONNECTION_SAVED", () => {
      const decision = decide(oneOnOne(acct("a", "u1", { hasActiveTeam: true })));
      expect(decision).toMatchObject({
        outcome: "CONNECTION_SAVED",
        teamStatus: null,
        reasons: ["ALREADY_IN_TEAM"],
      });
    });

    it("(d) một bên bị đình chỉ: ENDED", () => {
      const decision = decide(oneOnOne(undefined, acct("b", "u2", { accountStatus: "SUSPENDED" })));
      expect(decision.outcome).toBe("ENDED");
      expect(decision.reasons).toContain("ACCOUNT_NOT_ACTIVE");
    });

    it("bên bị hạn chế ẩn danh cũng không được lập đội hay mở kênh", () => {
      const decision = decide(oneOnOne(acct("a", "u1", { accountStatus: "ANON_RESTRICTED" })));
      expect(decision.outcome).toBe("ENDED");
    });

    it("max_team_size = 1 không thể lập đội 2 người: hạ an toàn", () => {
      const decision = decide(
        oneOnOne(undefined, undefined, {
          ...RULES,
          minTeamSize: 1,
          maxTeamSize: 1,
          minUniversities: 1,
        }),
      );
      expect(decision).toMatchObject({ outcome: "CONNECTION_SAVED", reasons: ["TEAM_FULL"] });
    });

    it("thiếu dữ liệu kiểm lại thì không lập đội", () => {
      const decision = decideDropOutcome({
        isEndedEarly: false,
        choices: ["REVEAL", "REVEAL"],
        facts: null,
      });
      expect(decision).toMatchObject({ outcome: "CONNECTION_SAVED", reasons: ["FACTS_MISSING"] });
    });
  });

  describe("TEAM_CANDIDATE REVEAL + REVEAL (TC-18)", () => {
    const decide = (facts: DropOutcomeFacts) =>
      decideDropOutcome({ isEndedEarly: false, choices: ["REVEAL", "REVEAL"], facts });

    it("(a) còn chỗ, trưởng nhóm không đổi: CANDIDATE_JOINED, tính lại status theo QT3", () => {
      expect(decide(teamFacts())).toMatchObject({
        outcome: "CANDIDATE_JOINED",
        teamStatus: "ELIGIBLE",
        leaderUserId: null,
      });
    });

    it("ứng viên cùng trường với cả đội: vẫn RECRUITING", () => {
      const facts = teamFacts({ candidate: acct("c", "u1") });
      expect(decide(facts).teamStatus).toBe("RECRUITING");
    });

    it("(b) đội vừa đủ max_team_size: hạ xuống CONNECTION_SAVED", () => {
      const facts = teamFacts({ competition: { ...RULES, maxTeamSize: 2 } });
      expect(decide(facts)).toMatchObject({ outcome: "CONNECTION_SAVED", reasons: ["TEAM_FULL"] });
    });

    it("thành viên đã rời không chiếm chỗ", () => {
      const base = teamFacts({ competition: { ...RULES, maxTeamSize: 2 } });
      const facts = {
        ...base,
        team: {
          status: "RECRUITING",
          members: [
            { userId: "l", universityId: "u1", role: "LEADER" },
            { userId: "m", universityId: "u1", role: "MEMBER", leftAt: new Date(0) },
          ],
        },
      };
      expect(decide(facts).outcome).toBe("CANDIDATE_JOINED");
    });

    it("(b) đổi Trưởng nhóm: hạ xuống CONNECTION_SAVED", () => {
      const facts = teamFacts({ leaderUserId: "old" });
      expect(decide(facts)).toMatchObject({
        outcome: "CONNECTION_SAVED",
        reasons: ["LEADER_CHANGED"],
      });
    });

    it("(b) ứng viên đã vào đội khác: CONNECTION_SAVED", () => {
      const facts = teamFacts({ candidate: acct("c", "u2", { hasActiveTeam: true }) });
      expect(decide(facts).reasons).toEqual(["ALREADY_IN_TEAM"]);
    });

    it("(b) ứng viên bị đình chỉ: ENDED", () => {
      const facts = teamFacts({ candidate: acct("c", "u2", { accountStatus: "SUSPENDED" }) });
      expect(decide(facts).outcome).toBe("ENDED");
    });

    it("(b) đội đã rút (WITHDRAWN) hoặc không còn: ENDED", () => {
      const withdrawn = teamFacts();
      expect(decide({ ...withdrawn, team: { status: "WITHDRAWN", members: [] } })).toMatchObject({
        outcome: "ENDED",
        reasons: ["TEAM_WITHDRAWN"],
      });
      expect(decide({ ...withdrawn, team: null }).outcome).toBe("ENDED");
    });
  });
});

describe("isDropChoiceWindowOpen (TC-16)", () => {
  const room = {
    status: "DISCUSSING",
    discussionEndsAt: new Date("2026-12-20T13:08:00Z"),
    choiceEndsAt: new Date("2026-12-20T13:09:30Z"),
    closedAt: null,
    outcome: null,
  };
  it("chỉ mở trong 90 giây, đóng đúng mốc", () => {
    expect(isDropChoiceWindowOpen(room, new Date("2026-12-20T13:07:59.999Z"))).toBe(false);
    expect(isDropChoiceWindowOpen(room, new Date("2026-12-20T13:08:00Z"))).toBe(true);
    expect(isDropChoiceWindowOpen(room, new Date("2026-12-20T13:09:29.999Z"))).toBe(true);
    expect(isDropChoiceWindowOpen(room, new Date("2026-12-20T13:09:30Z"))).toBe(false);
  });
  it("đóng khi đã có kết quả hoặc kết thúc sớm", () => {
    const at = new Date("2026-12-20T13:08:30Z");
    expect(isDropChoiceWindowOpen({ ...room, outcome: "ENDED" }, at)).toBe(false);
    expect(isDropChoiceWindowOpen({ ...room, status: "ENDED_EARLY" }, at)).toBe(false);
  });
  it("đến lúc chốt khi qua mốc hoặc kết thúc sớm", () => {
    expect(isDropRoomDue(room, new Date("2026-12-20T13:09:29Z"))).toBe(false);
    expect(isDropRoomDue(room, new Date("2026-12-20T13:09:30Z"))).toBe(true);
    expect(
      isDropRoomDue({ ...room, status: "ENDED_EARLY" }, new Date("2026-12-20T13:03:00Z")),
    ).toBe(true);
    expect(isDropRoomDue({ ...room, outcome: "ENDED" }, new Date("2026-12-20T14:00:00Z"))).toBe(
      false,
    );
  });
});

describe("buildDropRoomOutcome (QT5)", () => {
  const member = { userId: "u", fullName: "A", universityName: "ĐH A", email: "x@y" };
  const base = {
    teamId: "t",
    savedConnectionId: "s",
    takeawayCardId: "k",
    revealedMembers: [member],
  };
  it("chỉ TEAM_FORMED và CANDIDATE_JOINED trả danh tính, bỏ trường thừa", () => {
    for (const outcome of ["TEAM_FORMED", "CANDIDATE_JOINED"] as const) {
      const body = buildDropRoomOutcome({ ...base, outcome });
      expect(body.revealedMembers).toEqual([
        { userId: "u", fullName: "A", universityName: "ĐH A" },
      ]);
      expect(body.teamId).toBe("t");
    }
  });
  it("CONNECTION_SAVED và ENDED không có revealedMembers, teamId", () => {
    const saved = buildDropRoomOutcome({ ...base, outcome: "CONNECTION_SAVED" });
    expect(saved).toEqual({
      outcome: "CONNECTION_SAVED",
      teamId: null,
      savedConnectionId: "s",
      takeawayCardId: "k",
    });
    const ended = buildDropRoomOutcome({ ...base, outcome: "ENDED" });
    expect(ended).toEqual({
      outcome: "ENDED",
      teamId: null,
      savedConnectionId: null,
      takeawayCardId: "k",
    });
    expect("revealedMembers" in ended).toBe(false);
  });
});

describe("lược đồ và tiện ích", () => {
  it("API-51 và WS-10 từ chối lựa chọn lạ và trường thừa", () => {
    expect(dropChoiceBodySchema.safeParse({ choice: "REVEAL" }).success).toBe(true);
    expect(dropChoiceBodySchema.safeParse({ choice: "reveal" }).success).toBe(false);
    expect(dropChoiceBodySchema.safeParse({ choice: "END", extra: 1 }).success).toBe(false);
    const roomId = "0198f2a0-0000-7000-8000-000000000001";
    expect(dropSubmitChoiceSchema.safeParse({ roomId, choice: "SAVE_CONNECTION" }).success).toBe(
      true,
    );
    expect(
      dropSubmitChoiceSchema.safeParse({ roomId, choice: "SAVE_CONNECTION", userId: "x" }).success,
    ).toBe(false);
  });
  it("kênh kết nối hết hạn đúng 7 ngày", () => {
    const at = new Date("2026-12-20T13:00:00.000Z");
    expect(savedConnectionExpiresAt(at).toISOString()).toBe("2026-12-27T13:00:00.000Z");
  });
  it("thân tin kênh kết quả chỉ chứa mã phòng", () => {
    const id = "0198F2A0-0000-7000-8000-000000000001";
    expect(parseDropRoomOutcomeMessage(dropRoomOutcomeMessage(id))).toBe(id.toLowerCase());
    expect(parseDropRoomOutcomeMessage("{")).toBeNull();
    expect(parseDropRoomOutcomeMessage('{"roomId":"x"}')).toBeNull();
  });
});
