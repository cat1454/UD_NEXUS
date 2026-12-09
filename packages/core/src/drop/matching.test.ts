import { describe, expect, it } from "vitest";

import {
  DropMatchingInputError,
  matchDropSession,
  type DropAxis,
  type DropIndividualRegistration,
  type DropMatchResult,
  type DropRegistration,
  type DropTeamMember,
  type DropTeamRegistration,
} from "./matching";
import { normalizeSeed, tieKey } from "./tie-key";

// Bộ ca kiểm thử theo docs/design/06-phien-ghep-doi-test-cases.md (TC-03 → TC-10) và các ca biên.

const T0 = new Date("2026-12-20T13:00:00.000Z");

function at(offsetSeconds: number): Date {
  return new Date(T0.getTime() + offsetSeconds * 1000);
}

function solo(
  name: string,
  universityId: string,
  primaryAxis: DropAxis,
  extra: Partial<DropIndividualRegistration> = {},
): DropIndividualRegistration {
  return {
    kind: "INDIVIDUAL",
    id: `reg-${name}`,
    userId: name,
    universityId,
    primaryAxis,
    secondaryAxis: null,
    filterStatus: "ACCEPTED",
    confirmedAt: at(30),
    hasPriority: false,
    createdAt: T0,
    userEligible: true,
    ...extra,
  };
}

function member(userId: string, universityId: string, eligible = true): DropTeamMember {
  return { userId, universityId, eligible };
}

function team(
  name: string,
  members: readonly DropTeamMember[],
  primaryAxis: DropAxis,
  extra: Partial<DropTeamRegistration> = {},
): DropTeamRegistration {
  const leader = members[0];
  if (leader === undefined) throw new Error("đội cần ít nhất Trưởng nhóm");
  return {
    kind: "TEAM",
    id: `reg-${name}`,
    userId: leader.userId,
    universityId: leader.universityId,
    primaryAxis,
    secondaryAxis: null,
    filterStatus: "ACCEPTED",
    confirmedAt: at(30),
    hasPriority: false,
    createdAt: T0,
    userEligible: true,
    team: {
      id: `team-${name}`,
      recruiting: true,
      maxTeamSize: 5,
      leaderUserId: leader.userId,
      members,
    },
    ...extra,
  };
}

/** Các phòng dưới dạng danh sách userId, dễ so sánh trong test. */
function roomUsers(result: DropMatchResult): string[][] {
  return result.rooms.map((r) => r.participants.map((p) => p.userId));
}

function allAssignedUsers(result: DropMatchResult): string[] {
  return result.rooms.flatMap((r) => r.participants.map((p) => p.userId));
}

function shuffle<T>(items: readonly T[], salt: number): T[] {
  return [...items]
    .map((item, i) => ({ item, k: tieKey(BigInt(salt), String(i)) }))
    .sort((a, b) => a.k - b.k)
    .map(({ item }) => item);
}

describe("matchDropSession · ghép 1-1", () => {
  it("TC-03: hai cá nhân khác trường khác mảng tạo 1 phòng ONE_ON_ONE", () => {
    const result = matchDropSession(
      { registrations: [solo("A", "DUT", "TECH_DATA"), solo("B", "DUE", "BUSINESS_MODEL")] },
      42,
    );

    expect(result.status).toBe("DISCUSSING");
    expect(result.rooms).toHaveLength(1);
    const room = result.rooms[0];
    expect(room?.kind).toBe("ONE_ON_ONE");
    expect(room?.teamId).toBeNull();
    expect(
      [...(room?.participants ?? [])].sort((x, y) => x.userId.localeCompare(y.userId)),
    ).toEqual([
      { userId: "A", registrationId: "reg-A", side: "SOLO", isDecider: true },
      { userId: "B", registrationId: "reg-B", side: "SOLO", isDecider: true },
    ]);
    expect(result.unmatchedRegistrationIds).toEqual([]);
  });

  it("TC-04: ưu tiên khác trường rồi khác mảng", () => {
    // A xếp đầu nhờ created_at sớm nhất để kiểm đúng lựa chọn của A.
    const regs = [
      solo("A", "DUT", "TECH_DATA", { createdAt: at(-10) }),
      solo("B", "DUT", "BUSINESS_MODEL"),
      solo("C", "DUE", "TECH_DATA"),
      solo("D", "VKU", "BUSINESS_MODEL"),
    ];
    const result = matchDropSession({ registrations: regs }, 7);

    const pairs = roomUsers(result).map((p) => [...p].sort());
    expect(pairs).toEqual([
      ["A", "D"],
      ["B", "C"],
    ]);
  });

  it.each([
    ["khác trường + khác mảng", "DUE", "BUSINESS_MODEL", 1],
    ["khác trường + cùng mảng", "DUE", "TECH_DATA", 2],
    ["cùng trường + khác mảng", "DUT", "BUSINESS_MODEL", 3],
    ["cùng trường + cùng mảng (phương án cuối)", "DUT", "TECH_DATA", 4],
  ] as const)("chọn đúng bậc đối tác: %s", (_name, uni, axis, tier) => {
    // Bốn đối tác ở 4 bậc; bỏ dần các bậc tốt hơn để chắc từng bậc đều được chọn đúng.
    const tiers = [
      solo("P1", "DUE", "BUSINESS_MODEL"),
      solo("P2", "DUE", "TECH_DATA"),
      solo("P3", "DUT", "BUSINESS_MODEL"),
      solo("P4", "DUT", "TECH_DATA"),
    ].slice(tier - 1);
    const a = solo("A", "DUT", "TECH_DATA", { hasPriority: true });
    const result = matchDropSession({ registrations: [...tiers, a] }, 1);

    const partner = result.rooms[0]?.participants.find((p) => p.userId !== "A");
    const expected = tiers.find((r) => r.universityId === uni && r.primaryAxis === axis);
    expect(partner?.userId).toBe(expected?.userId);
  });

  it("TC-05: cùng hạt giống cho cùng kết quả với mọi thứ tự đầu vào; hạt giống khác chỉ đổi phá hòa", () => {
    const regs = Array.from({ length: 20 }, (_, i) =>
      i < 10
        ? solo(`U${String(i).padStart(2, "0")}`, "DUT", "TECH_DATA")
        : solo(`U${String(i).padStart(2, "0")}`, "DUE", "BUSINESS_MODEL"),
    );
    const run1 = matchDropSession({ registrations: regs }, 123456n);
    const run2 = matchDropSession({ registrations: shuffle(regs, 99) }, 123456n);
    const run3 = matchDropSession({ registrations: [...regs].reverse() }, 654321n);

    expect(run2).toEqual(run1);
    expect(roomUsers(run3)).not.toEqual(roomUsers(run1));
    // Thứ bậc ưu tiên giữ nguyên: mọi cặp đều khác trường + khác mảng ở cả hai hạt giống.
    for (const run of [run1, run3]) {
      expect(run.rooms).toHaveLength(10);
      for (const users of roomUsers(run)) {
        const unis = users.map((u) => regs.find((r) => r.userId === u)?.universityId);
        expect(new Set(unis).size).toBe(2);
      }
    }
  });

  it("hạt giống số và bigint cùng giá trị cho cùng kết quả", () => {
    const regs = Array.from({ length: 6 }, (_, i) => solo(`S${i}`, "DUT", "TECH_DATA"));
    expect(matchDropSession({ registrations: regs }, 42)).toEqual(
      matchDropSession({ registrations: regs }, 42n),
    );
  });

  it("TC-06: số người lẻ, người còn lại nhận cờ ưu tiên; người có ưu tiên được ghép trước", () => {
    const regs = [
      solo("C", "VKU", "PEOPLE_EXPERIENCE", { createdAt: at(-60) }),
      solo("A", "DUT", "TECH_DATA", { hasPriority: true }),
      solo("B", "DUE", "BUSINESS_MODEL", { hasPriority: true }),
    ];
    const result = matchDropSession({ registrations: regs }, 3);

    expect(roomUsers(result).map((p) => [...p].sort())).toEqual([["A", "B"]]);
    expect(result.unmatchedRegistrationIds).toEqual(["reg-C"]);
  });

  it("bậc đối tác đứng trước cờ ưu tiên của đối tác", () => {
    // A (ưu tiên) chọn C khác trường dù B cùng trường cũng có ưu tiên.
    const regs = [
      solo("A", "DUT", "TECH_DATA", { hasPriority: true, createdAt: at(-1) }),
      solo("B", "DUT", "BUSINESS_MODEL", { hasPriority: true }),
      solo("C", "DUE", "BUSINESS_MODEL"),
    ];
    const result = matchDropSession({ registrations: regs }, 3);
    expect(roomUsers(result).map((p) => [...p].sort())).toEqual([["A", "C"]]);
    expect(result.unmatchedRegistrationIds).toEqual(["reg-B"]);
  });

  it("chặn bí danh hai chiều: không ghép hai người chặn nhau dù là cặp duy nhất", () => {
    const regs = [solo("A", "DUT", "TECH_DATA"), solo("B", "DUE", "BUSINESS_MODEL")];
    for (const block of [
      { blockerId: "A", blockedUserId: "B" },
      { blockerId: "B", blockedUserId: "A" },
    ]) {
      const result = matchDropSession({ registrations: regs, aliasBlocks: [block] }, 1);
      expect(result.status).toBe("POSTPONED");
      expect([...result.unmatchedRegistrationIds].sort()).toEqual(["reg-A", "reg-B"]);
    }
  });

  it("chặn bí danh đẩy sang đối tác bậc thấp hơn thay vì bỏ rơi", () => {
    const regs = [
      solo("A", "DUT", "TECH_DATA", { createdAt: at(-1) }),
      solo("B", "DUE", "BUSINESS_MODEL"),
      solo("C", "DUT", "TECH_DATA"),
    ];
    const result = matchDropSession(
      { registrations: regs, aliasBlocks: [{ blockerId: "B", blockedUserId: "A" }] },
      1,
    );
    expect(roomUsers(result).map((p) => [...p].sort())).toEqual([["A", "C"]]);
    expect(result.unmatchedRegistrationIds).toEqual(["reg-B"]);
  });
});

describe("matchDropSession · phiên bị hoãn (TC-07)", () => {
  it("có phòng thì DISCUSSING, không có lý do hoãn", () => {
    const result = matchDropSession(
      { registrations: [solo("A", "DUT", "TECH_DATA"), solo("B", "DUE", "TECH_DATA")] },
      1,
    );
    expect(result.status).toBe("DISCUSSING");
    expect(result.postponedReason).toBeNull();
  });

  it.each([
    ["không có đăng ký", []],
    ["chỉ 1 cá nhân", [solo("A", "DUT", "TECH_DATA")]],
    [
      "chỉ 1 đội không có ứng viên",
      [team("T", [member("L", "DUT"), member("M", "DUT")], "BUSINESS_MODEL")],
    ],
  ] as const)("%s → POSTPONED, mọi đăng ký hợp lệ nhận cờ ưu tiên", (_name, regs) => {
    const result = matchDropSession({ registrations: regs }, 1);
    expect(result.status).toBe("POSTPONED");
    expect(result.postponedReason).toBe("NO_ROOM_MATCHED");
    expect(result.rooms).toEqual([]);
    expect(result.unmatchedRegistrationIds).toEqual(regs.map((r) => r.id));
  });
});

describe("matchDropSession · ghép Đội–ứng viên", () => {
  const teamT = team("T", [member("L", "DUT"), member("M", "DUT")], "BUSINESS_MODEL");

  it("TC-08: ghép đội trước, ưu tiên ứng viên đúng mảng và khác trường; phần còn lại ghép 1-1", () => {
    const regs = [
      solo("U1", "DUT", "BUSINESS_MODEL", { createdAt: at(-30) }),
      solo("U2", "DUE", "BUSINESS_MODEL"),
      solo("U3", "VKU", "TECH_DATA"),
      teamT,
    ];
    const result = matchDropSession({ registrations: regs }, 8);

    expect(result.rooms).toHaveLength(2);
    expect(result.rooms[0]).toEqual({
      kind: "TEAM_CANDIDATE",
      teamId: "team-T",
      participants: [
        { userId: "L", registrationId: "reg-T", side: "TEAM", isDecider: true },
        { userId: "M", registrationId: null, side: "TEAM", isDecider: false },
        { userId: "U2", registrationId: "reg-U2", side: "CANDIDATE", isDecider: true },
      ],
    });
    expect(result.rooms[1]?.kind).toBe("ONE_ON_ONE");
    expect([...(roomUsers(result)[1] ?? [])].sort()).toEqual(["U1", "U3"]);
  });

  it("TC-09: dự phòng mảng phụ của ứng viên khi không ai có mảng chính phù hợp", () => {
    const regs = [
      teamT,
      solo("U1", "DUE", "TECH_DATA", { secondaryAxis: "BUSINESS_MODEL" }),
      solo("U2", "VKU", "PEOPLE_EXPERIENCE"),
    ];
    const result = matchDropSession({ registrations: regs }, 9);

    const room = result.rooms[0];
    expect(room?.kind).toBe("TEAM_CANDIDATE");
    expect(room?.participants.map((p) => [p.userId, p.isDecider])).toEqual([
      ["L", true],
      ["M", false],
      ["U1", true],
    ]);
    expect(result.unmatchedRegistrationIds).toEqual(["reg-U2"]);
  });

  it.each([
    ["bậc 1 thắng bậc 2", ["U-b2", "DUT", "BUSINESS_MODEL", null], "U-b1"],
    ["bậc 2 thắng bậc 3", ["U-b3", "DUE", "TECH_DATA", "BUSINESS_MODEL"], "U-b2"],
    ["bậc 3 thắng bậc 4", ["U-b4", "DUE", "PEOPLE_EXPERIENCE", null], "U-b3"],
  ] as const)("thứ tự bậc ứng viên: %s", (_name, _unused, winner) => {
    const all = {
      "U-b1": solo("U-b1", "DUE", "BUSINESS_MODEL"),
      "U-b2": solo("U-b2", "DUT", "BUSINESS_MODEL"),
      "U-b3": solo("U-b3", "DUE", "TECH_DATA", { secondaryAxis: "BUSINESS_MODEL" }),
      "U-b4": solo("U-b4", "DUE", "PEOPLE_EXPERIENCE"),
    };
    const order = ["U-b1", "U-b2", "U-b3", "U-b4"] as const;
    // Chỉ giữ ứng viên từ bậc của người thắng trở xuống; người kém hơn đến sớm hơn để thử phá hòa.
    const pool = order
      .slice(order.indexOf(winner))
      .map((k, i, arr) => ({ ...all[k], createdAt: at(arr.length - i) }));
    const t = team("T", [member("L", "DUT")], "BUSINESS_MODEL", {
      secondaryAxis: "PEOPLE_EXPERIENCE",
    });
    const result = matchDropSession({ registrations: [t, ...pool] }, 1);

    expect(result.rooms[0]?.participants.at(-1)?.userId).toBe(winner);
  });

  it("không ghép ứng viên có mảng phụ đúng nhưng cùng trường với đội", () => {
    const regs = [
      team("T", [member("L", "DUT")], "BUSINESS_MODEL"),
      solo("U1", "DUT", "TECH_DATA", { secondaryAxis: "BUSINESS_MODEL" }),
    ];
    const result = matchDropSession({ registrations: regs }, 1);
    expect(result.status).toBe("POSTPONED");
    expect(result.unmatchedRegistrationIds).toEqual(["reg-T", "reg-U1"]);
  });

  it("đội có ưu tiên chọn ứng viên trước đội đăng ký sớm hơn", () => {
    const regs = [
      team("T1", [member("L1", "DUT")], "BUSINESS_MODEL", { createdAt: at(-100) }),
      team("T2", [member("L2", "VKU")], "BUSINESS_MODEL", { hasPriority: true }),
      solo("U", "DUE", "BUSINESS_MODEL"),
    ];
    const result = matchDropSession({ registrations: regs }, 1);
    expect(result.rooms.map((r) => r.teamId)).toEqual(["team-T2"]);
    expect(result.unmatchedRegistrationIds).toEqual(["reg-T1"]);
  });

  it("không đội nào có ưu tiên thì đội đăng ký sớm hơn chọn trước", () => {
    const regs = [
      team("T1", [member("L1", "DUT")], "BUSINESS_MODEL"),
      team("T2", [member("L2", "VKU")], "BUSINESS_MODEL", { createdAt: at(-1) }),
      solo("U", "DUE", "BUSINESS_MODEL"),
    ];
    const result = matchDropSession({ registrations: regs }, 1);
    expect(result.rooms.map((r) => r.teamId)).toEqual(["team-T2"]);
  });

  it("cùng bậc ứng viên: người có ưu tiên thắng người đăng ký sớm hơn; không ai ưu tiên thì sớm hơn thắng", () => {
    const t = team("T", [member("L", "DUT")], "BUSINESS_MODEL");
    const early = solo("U-early", "DUE", "BUSINESS_MODEL", { createdAt: at(-100) });
    const late = solo("U-late", "VKU", "BUSINESS_MODEL");
    const winner = (regs: DropRegistration[]) =>
      matchDropSession({ registrations: regs }, 1).rooms[0]?.participants.at(-1)?.userId;

    expect(winner([t, early, { ...late, hasPriority: true }])).toBe("U-late");
    expect(winner([t, early, late])).toBe("U-early");
  });

  it("thành viên đội bị khóa hoặc chưa chấp thuận không vào phòng nhưng không chặn Trưởng nhóm", () => {
    const t = team(
      "T",
      [member("L", "DUT"), member("M-ok", "DUT"), member("M-off", "DUE", false)],
      "BUSINESS_MODEL",
    );
    const result = matchDropSession({ registrations: [t, solo("U", "VKU", "BUSINESS_MODEL")] }, 1);
    expect(roomUsers(result)).toEqual([["L", "M-ok", "U"]]);
  });

  it("trường của thành viên không hoạt động vẫn tính vào tập trường hiện hữu của đội", () => {
    const t = team("T", [member("L", "DUT"), member("M-off", "DUE", false)], "BUSINESS_MODEL");
    const regs = [
      t,
      solo("U-due", "DUE", "BUSINESS_MODEL", { createdAt: at(-5) }),
      solo("U-vku", "VKU", "BUSINESS_MODEL"),
    ];
    const result = matchDropSession({ registrations: regs }, 1);
    expect(result.rooms[0]?.participants.at(-1)?.userId).toBe("U-vku");
  });
});

describe("matchDropSession · bất biến và hiệu năng (TC-10)", () => {
  it("(b) thành viên đội tự đăng ký cá nhân chỉ xuất hiện ở phòng của đội, không nhận cờ ưu tiên", () => {
    const regs = [
      team("T", [member("L", "DUT"), member("M", "DUT")], "BUSINESS_MODEL"),
      solo("M", "DUT", "TECH_DATA", { id: "reg-M-solo", createdAt: at(-60) }),
      solo("U1", "DUE", "BUSINESS_MODEL"),
      solo("U2", "VKU", "PEOPLE_EXPERIENCE"),
    ];
    const result = matchDropSession({ registrations: regs }, 10);

    expect(roomUsers(result)[0]).toEqual(["L", "M", "U1"]);
    expect(allAssignedUsers(result).filter((u) => u === "M")).toHaveLength(1);
    expect(result.unmatchedRegistrationIds).toEqual(["reg-U2"]);
  });

  it("(b) thành viên đội không là ứng viên của chính đội mình", () => {
    const regs = [
      team("T", [member("L", "DUT"), member("M", "DUE")], "BUSINESS_MODEL"),
      solo("M", "DUE", "BUSINESS_MODEL"),
    ];
    const result = matchDropSession({ registrations: regs }, 1);
    expect(result.status).toBe("POSTPONED");
  });

  it("thành viên đã thành ứng viên của đội trước không bị kéo vào phòng đội mình", () => {
    const regs = [
      team("T1", [member("L1", "DUT")], "BUSINESS_MODEL", { createdAt: at(-100) }),
      team("T2", [member("L2", "VKU"), member("M2", "DUE")], "TECH_DATA"),
      solo("M2", "DUE", "BUSINESS_MODEL"),
      solo("U", "UED", "TECH_DATA"),
    ];
    const result = matchDropSession({ registrations: regs }, 1);
    expect(roomUsers(result)).toEqual([
      ["L1", "M2"],
      ["L2", "U"],
    ]);
  });

  it("(c) ứng viên bị Trưởng nhóm hoặc thành viên đội chặn (hai chiều) không vào phòng của đội", () => {
    const t = team("T", [member("L", "DUT"), member("M", "DUT")], "BUSINESS_MODEL");
    const u = solo("U", "DUE", "BUSINESS_MODEL");
    for (const block of [
      { blockerId: "L", blockedUserId: "U" },
      { blockerId: "U", blockedUserId: "M" },
    ]) {
      const result = matchDropSession({ registrations: [t, u], aliasBlocks: [block] }, 1);
      expect(result.rooms).toEqual([]);
    }
  });

  it("(a) 1.000 đăng ký (100 đội + 900 cá nhân, 9 trường): dưới 30 giây, mỗi người tối đa 1 phòng, mỗi đội tối đa 1 phòng", () => {
    const universities = [
      "DUT",
      "DUE",
      "UED",
      "UFL",
      "VKU",
      "SMP",
      "DHDN-KT",
      "DHDN-YD",
      "DHDN-QT",
    ];
    const axes = ["TECH_DATA", "BUSINESS_MODEL", "PEOPLE_EXPERIENCE", "OPERATIONS_POLICY"] as const;
    const pick = <T>(list: readonly T[], i: number): T => list[i % list.length] as T;
    const regs: DropRegistration[] = [];
    for (let i = 0; i < 100; i++) {
      const members = [0, 1, 2].map((k) => member(`team${i}-m${k}`, pick(universities, i + k)));
      regs.push(team(`T${i}`, members, pick(axes, i), { createdAt: at(i % 17) }));
    }
    for (let i = 0; i < 900; i++) {
      regs.push(
        solo(`S${i}`, pick(universities, i * 7), pick(axes, i * 3), {
          secondaryAxis: pick(axes, i * 3 + 1),
          hasPriority: i % 13 === 0,
          createdAt: at(i % 23),
        }),
      );
    }
    const blocks = Array.from({ length: 200 }, (_, i) => ({
      blockerId: `S${i}`,
      blockedUserId: `S${(i * 37) % 900}`,
    }));

    const started = performance.now();
    const result = matchDropSession({ registrations: regs, aliasBlocks: blocks }, 2026n);
    const elapsed = performance.now() - started;

    expect(elapsed).toBeLessThan(30_000);
    const users = allAssignedUsers(result);
    expect(new Set(users).size).toBe(users.length);
    const teamIds = result.rooms.flatMap((r) => (r.teamId === null ? [] : [r.teamId]));
    expect(new Set(teamIds).size).toBe(teamIds.length);
    expect(result.rooms.filter((r) => r.kind === "TEAM_CANDIDATE")).toHaveLength(100);
    // Mỗi phòng đúng 2 người quyết định; không cặp nào chặn nhau.
    const blocked = new Set(
      blocks.flatMap((b) => [
        `${b.blockerId}|${b.blockedUserId}`,
        `${b.blockedUserId}|${b.blockerId}`,
      ]),
    );
    for (const room of result.rooms) {
      const deciders = room.participants.filter((p) => p.isDecider).map((p) => p.userId);
      expect(deciders).toHaveLength(2);
      expect(blocked.has(`${deciders[0]}|${deciders[1]}`)).toBe(false);
    }
    // Mỗi đăng ký hợp lệ có đúng một trong hai: người đăng ký đã có phòng, hoặc nhận cờ ưu tiên đợt sau.
    const assignedUsers = new Set(users);
    const unmatched = new Set(result.unmatchedRegistrationIds);
    for (const reg of regs) {
      expect(assignedUsers.has(reg.userId)).toBe(!unmatched.has(reg.id));
    }
  });
});

describe("matchDropSession · đầu vào hợp lệ (mục 1.1)", () => {
  it.each([
    [
      "nhận định REJECTED",
      solo("X", "DUT", "TECH_DATA", { filterStatus: "REJECTED" }),
      "FILTER_NOT_ACCEPTED",
    ],
    [
      "nhận định PENDING",
      solo("X", "DUT", "TECH_DATA", { filterStatus: "PENDING" }),
      "FILTER_NOT_ACCEPTED",
    ],
    [
      "bản nháp chưa xác nhận",
      solo("X", "DUT", "TECH_DATA", { confirmedAt: null }),
      "NOT_CONFIRMED",
    ],
    [
      "tài khoản bị khóa hoặc chưa chấp thuận",
      solo("X", "DUT", "TECH_DATA", { userEligible: false }),
      "USER_INELIGIBLE",
    ],
    [
      "đội không còn RECRUITING",
      team("X", [member("X", "DUT")], "BUSINESS_MODEL", {
        team: {
          id: "team-X",
          recruiting: false,
          maxTeamSize: 5,
          leaderUserId: "X",
          members: [member("X", "DUT")],
        },
      }),
      "TEAM_NOT_RECRUITING",
    ],
    [
      "đội đủ người (member_count = max_team_size)",
      team("X", [member("X", "DUT")], "BUSINESS_MODEL", {
        team: {
          id: "team-X",
          recruiting: true,
          maxTeamSize: 2,
          leaderUserId: "X",
          members: [member("X", "DUT"), member("Y", "DUE")],
        },
      }),
      "TEAM_FULL",
    ],
    [
      "người đăng ký không còn là Trưởng nhóm",
      team("X", [member("X", "DUT")], "BUSINESS_MODEL", {
        team: {
          id: "team-X",
          recruiting: true,
          maxTeamSize: 5,
          leaderUserId: "Y",
          members: [member("X", "DUT"), member("Y", "DUE")],
        },
      }),
      "NOT_TEAM_LEADER",
    ],
    [
      "Trưởng nhóm không còn trong danh sách thành viên",
      team("X", [member("X", "DUT")], "BUSINESS_MODEL", {
        team: {
          id: "team-X",
          recruiting: true,
          maxTeamSize: 5,
          leaderUserId: "X",
          members: [member("Y", "DUE")],
        },
      }),
      "NOT_TEAM_LEADER",
    ],
  ] as const)("loại %s khỏi hàng đợi và không gắn cờ ưu tiên", (_name, reg, reason) => {
    const partner = solo("P", "VKU", "PEOPLE_EXPERIENCE");
    const result = matchDropSession({ registrations: [reg, partner] }, 1);

    expect(result.excluded).toEqual([{ registrationId: reg.id, reason }]);
    expect(result.unmatchedRegistrationIds).toEqual(["reg-P"]);
    expect(allAssignedUsers(result)).not.toContain(reg.userId);
  });

  it("đội còn đúng 1 chỗ vẫn được ghép", () => {
    const members = [member("L", "DUT"), member("M", "DUT")];
    const t = team("T", members, "BUSINESS_MODEL", {
      team: { id: "team-T", recruiting: true, maxTeamSize: 3, leaderUserId: "L", members },
    });
    const result = matchDropSession({ registrations: [t, solo("U", "DUE", "BUSINESS_MODEL")] }, 1);
    expect(result.rooms).toHaveLength(1);
  });

  it.each([
    [
      "trùng registration.id",
      [solo("A", "DUT", "TECH_DATA"), solo("B", "DUE", "TECH_DATA", { id: "reg-A" })],
    ],
    [
      "trùng user_id",
      [solo("A", "DUT", "TECH_DATA"), solo("A", "DUE", "TECH_DATA", { id: "reg-A2" })],
    ],
    ["mảng phụ trùng mảng chính", [solo("A", "DUT", "TECH_DATA", { secondaryAxis: "TECH_DATA" })]],
    ["created_at không hợp lệ", [solo("A", "DUT", "TECH_DATA", { createdAt: new Date("x") })]],
    [
      "một đội đăng ký hai lần",
      [
        team("T", [member("L", "DUT")], "BUSINESS_MODEL"),
        team("T", [member("L2", "DUT")], "BUSINESS_MODEL", { id: "reg-T2" }),
      ],
    ],
    [
      "đội có thành viên trùng (làm lệch sĩ số)",
      [team("T", [member("L", "DUT"), member("M", "DUT"), member("M", "DUT")], "BUSINESS_MODEL")],
    ],
    [
      "một người là thành viên của hai đội cùng đăng ký (QT3)",
      [
        team("T", [member("L", "DUT"), member("M", "DUT")], "BUSINESS_MODEL"),
        team("U", [member("L2", "DUE"), member("M", "DUT")], "TECH_DATA"),
      ],
    ],
    [
      "Trưởng nhóm đội này là thành viên đội kia",
      [
        team("T", [member("L", "DUT")], "BUSINESS_MODEL"),
        team("U", [member("L2", "DUE"), member("L", "DUT")], "TECH_DATA"),
      ],
    ],
  ] as const)("ném DropMatchingInputError khi %s", (_name, regs) => {
    expect(() => matchDropSession({ registrations: regs }, 1)).toThrow(DropMatchingInputError);
  });
});

describe("hạt giống và khóa phá hòa", () => {
  it.each([0, -1, 42, Number.MAX_SAFE_INTEGER, -(2n ** 63n), 2n ** 63n - 1n])(
    "chấp nhận hạt giống %s",
    (seed) => {
      expect(typeof normalizeSeed(seed)).toBe("bigint");
    },
  );

  it.each([1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, 2n ** 63n, -(2n ** 63n) - 1n])(
    "từ chối hạt giống %s",
    (seed) => {
      expect(() => normalizeSeed(seed)).toThrow(RangeError);
    },
  );

  it("khóa phá hòa xác định và phụ thuộc cả hạt giống lẫn id", () => {
    expect(tieKey(1n, "a")).toBe(tieKey(1n, "a"));
    expect(tieKey(1n, "a")).not.toBe(tieKey(2n, "a"));
    expect(tieKey(1n, "a")).not.toBe(tieKey(1n, "b"));
    expect(Number.isSafeInteger(tieKey(-5n, "x"))).toBe(true);
  });

  it("nhóm hòa điểm được xét theo tieKey tăng dần", () => {
    const seed = 777n;
    const regs = ["k1", "k2", "k3", "k4", "k5", "k6"].map((n) => solo(n, "DUT", "TECH_DATA"));
    const byKey = [...regs]
      .sort((a, b) => tieKey(seed, a.id) - tieKey(seed, b.id))
      .map((r) => r.userId);

    const result = matchDropSession({ registrations: regs }, seed);
    // Cùng bậc 4 với mọi người: người đầu tiên ghép với người kế tiếp theo tieKey.
    expect(roomUsers(result)).toEqual([byKey.slice(0, 2), byKey.slice(2, 4), byKey.slice(4, 6)]);
  });
});
