import { describe, expect, it } from "vitest";

import { personInitials } from "./person-initials";

describe("personInitials", () => {
  it("bỏ học vị, học hàm ở đầu tên", () => {
    expect(personInitials("TS. Nguyễn Hoàng Minh")).toBe("NM");
    expect(personInitials("PGS.TS. Trần Văn An")).toBe("TA");
    expect(personInitials("ThS Lê Thị Bình")).toBe("LB");
    expect(personInitials("GS BS Phạm Minh")).toBe("PM");
  });

  it("không bỏ hết nếu chỉ còn học vị", () => {
    expect(personInitials("TS.")).toBe("T");
    expect(personInitials("PGS.TS.")).toBe("P");
  });

  it("xử lý tên thường, tên một từ và tên rỗng", () => {
    expect(personInitials("Nguyễn Hoàng Minh")).toBe("NM");
    expect(personInitials("đặng thị ánh")).toBe("ĐÁ");
    expect(personInitials("Minh")).toBe("M");
    expect(personInitials("")).toBe("?");
    expect(personInitials("   ")).toBe("?");
  });
});
