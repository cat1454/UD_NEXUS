import { expect, it } from "vitest";
import { navigation, type Viewer } from "./navigation";

const student: Viewer = {
  system: "STUDENT",
  suspended: false,
  organizer: false,
  judge: false,
  mentor: false,
  advisor: false,
  researchUnit: false,
};
it("khách chỉ có trang công khai, đường dẫn không tạo quyền", () => {
  const nav = navigation(null, "/admin");
  expect(nav.choices).toHaveLength(1);
  expect(nav.current.items.map((i) => i.href)).toEqual(["/competitions", "/feed", "/login"]);
  expect(nav.bell).toBeNull();
});
it("sinh viên có bảy mục trên desktop, đúng thứ tự năm mục dưới md", () => {
  const nav = navigation(student, "/teams/123/submissions/2");
  expect(nav.current.items.map((i) => i.label)).toEqual([
    "Cuộc thi",
    "Đội của tôi",
    "Nghiên cứu",
    "Phiên ghép đội",
    "Bảng tin",
    "Thông báo",
    "Hồ sơ",
  ]);
  expect(nav.active?.href).toBe("/teams");
  expect(nav.mobile.map((i) => i.short ?? i.label)).toEqual([
    "Cuộc thi",
    "Đội",
    "Ghép đội",
    "NCKH",
    "Hồ sơ",
  ]);
  expect(navigation(student, "/teams-other").active).toBeUndefined();
});
it("chỉ hiện vai trò theo phạm vi có thật, không tự cấp quyền NCKH", () => {
  const staff = { ...student, system: "STAFF", organizer: true };
  expect(navigation(staff, "/research/advisor").sidebar).toBe(false);
  expect(
    navigation({ ...staff, advisor: true, researchUnit: true }, "/research/advisor").current.root,
  ).toBe("/research/advisor");
  expect(
    navigation({ ...student, advisor: true, researchUnit: true }, "/research/unit").choices,
  ).toHaveLength(1);
  expect(
    navigation({ ...student, judge: true, mentor: true }, "/judge/assignments/123").active?.href,
  ).toBe("/judge/assignments");
  expect(navigation({ ...student, mentor: true }, "/judge/assignments").sidebar).toBe(false);
  expect(navigation({ ...student, system: "ADMIN" }, "/admin/stats").current.home).toBe("/admin");
  expect(navigation(staff, "/organizer/competitions/new").active?.href).toBe(
    "/organizer/competitions/new",
  );
});
it("phiên hạn chế chỉ thấy khiếu nại dù có nhiều vai trò", () => {
  const nav = navigation(
    { ...student, system: "ADMIN", organizer: true, mentor: true, judge: true, suspended: true },
    "/admin",
  );
  expect(nav.choices).toHaveLength(1);
  expect(nav.mobile.map((i) => i.href)).toEqual(["/me/appeals"]);
  expect(nav.bell).toBeNull();
});
