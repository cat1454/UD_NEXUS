import { describe, expect, it } from "vitest";

import { describePublicCompetition } from "./public-summary";

describe("describePublicCompetition", () => {
  it("nêu tên, đơn vị và hạn đăng ký theo giờ Việt Nam", () => {
    const text = describePublicCompetition({
      slug: "cuoc-thi",
      title: "Cuộc thi A",
      organizerName: "Khoa CNTT",
      // 23:30 ngày 31/12 giờ UTC là 06:30 ngày 01/01 ở Việt Nam.
      registrationDeadline: new Date("2026-12-31T23:30:00.000Z"),
    });

    expect(text).toBe(
      "Cuộc thi A, do Khoa CNTT tổ chức. Hạn đăng ký 01/01/2027. Xem thể lệ, lịch các vòng và đăng ký đội trên UD_NEXUS.",
    );
  });
});
