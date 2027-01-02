import { expect, it } from "vitest";
import {
  brandHomePath,
  defaultHomePath,
  isFocusScreen,
  isKnownDestination,
  navigation,
  visibleDestination,
  type Viewer,
} from "./navigation";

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
  expect(nav.current.items.map((i) => i.href)).toEqual(["/", "/competitions", "/feed", "/login"]);
  expect(nav.bell).toBeNull();
  expect(nav.profile).toBeNull();
  expect(navigation(null, "/").active?.href).toBe("/");
  expect(navigation(null, "/competitions").active?.href).toBe("/competitions");
});
it("trang mặc định theo vai trò và home của không gian sinh viên là /feed", () => {
  expect(defaultHomePath(null)).toBe("/");
  expect(defaultHomePath(student)).toBe("/feed");
  expect(defaultHomePath({ ...student, organizer: true })).toBe("/feed");
  expect(defaultHomePath({ ...student, suspended: true })).toBe("/login");
  expect(defaultHomePath({ ...student, system: "ADMIN" })).toBe("/admin");
  expect(defaultHomePath({ ...student, system: "STAFF", organizer: true })).toBe("/organizer");
  expect(defaultHomePath({ ...student, system: "STAFF", judge: true })).toBe("/judge/assignments");
  expect(defaultHomePath({ ...student, system: "STAFF" })).toBe("/competitions");
  expect(defaultHomePath({ ...student, system: "STAFF", advisor: true })).toBe("/lecturer");
  expect(navigation(student, "/organizer").choices[0]?.home).toBe("/feed");
});
it("đích khi bấm logo/tên thương hiệu là /home cho người đã đăng nhập, không thêm mục Trang chủ riêng (T-420)", () => {
  expect(brandHomePath(null)).toBe("/");
  expect(brandHomePath(student)).toBe("/home");
  expect(brandHomePath({ ...student, organizer: true })).toBe("/home");
  expect(brandHomePath({ ...student, system: "ADMIN" })).toBe("/home");
  expect(brandHomePath({ ...student, system: "STAFF" })).toBe("/home");
  expect(brandHomePath({ ...student, system: "STAFF", organizer: true })).toBe("/home");
  expect(brandHomePath({ ...student, system: "STAFF", judge: true })).toBe("/home");
  expect(brandHomePath({ ...student, system: "STAFF", mentor: true })).toBe("/home");
  expect(brandHomePath({ ...student, suspended: true })).toBe("/login");

  for (const viewer of [
    student,
    { ...student, system: "ADMIN" as const },
    { ...student, system: "STAFF" as const, organizer: true },
  ]) {
    const nav = navigation(viewer, "/home");
    expect(nav.current.items.some((item) => item.label === "Trang chủ")).toBe(false);
    expect(nav.mobile.some((item) => item.label === "Trang chủ")).toBe(false);
  }
});
it("sinh viên có năm mục trên desktop, đúng thứ tự năm mục dưới md", () => {
  const nav = navigation(student, "/teams/123/submissions/2");
  expect(nav.current.items.map((i) => i.label)).toEqual([
    "Bảng tin",
    "Cuộc thi",
    "Đội của tôi",
    "Phiên ghép đội",
    "Nghiên cứu",
  ]);
  expect(nav.bell?.href).toBe("/notifications");
  expect(nav.profile?.href).toBe("/me");
  expect(nav.active?.href).toBe("/teams");
  expect(nav.mobile.map((i) => i.short ?? i.label)).toEqual([
    "Bảng tin",
    "Cuộc thi",
    "Đội",
    "Ghép đội",
    "NCKH",
  ]);
  expect(navigation(student, "/teams-other").active).toBeUndefined();
});
it("chỉ hiện vai trò theo phạm vi có thật, không tự cấp quyền NCKH", () => {
  const staff = { ...student, system: "STAFF", organizer: true };
  expect(navigation(staff, "/research/advisor").sidebar).toBe(false);
  for (const path of ["/lecturer", "/research/advisor"]) {
    expect(
      navigation({ ...staff, advisor: true, researchUnit: true }, path).current.root,
      path,
    ).toBe("/lecturer");
  }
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
  expect(navigation(staff, "/organizer/units/unit-1/members").active?.href).toBe(
    "/organizer/units/new",
  );
  expect(navigation(staff, "/organizer/units/u1/members").active?.href).toBe(
    "/organizer/units/new",
  );
});
it("cán bộ và Quản trị viên không thấy Bảng tin vì trang đó chỉ mở cho khách và sinh viên", () => {
  for (const system of ["STAFF", "ADMIN"]) {
    const nav = navigation({ ...student, system }, "/competitions");
    expect(nav.current.items.map((item) => item.href)).toEqual(["/competitions"]);
  }
});
it("phiên hạn chế chỉ thấy trạng thái tài khoản dù có nhiều vai trò", () => {
  const nav = navigation(
    { ...student, system: "ADMIN", organizer: true, mentor: true, judge: true, suspended: true },
    "/admin",
  );
  expect(nav.choices).toHaveLength(1);
  expect(nav.mobile.map((i) => i.href)).toEqual(["/login"]);
  expect(nav.bell).toBeNull();
});
it("trang chưa mở chỉ nhận đích mà người xem thấy trên điều hướng", () => {
  expect(visibleDestination(null, "/login")?.label).toBe("Đăng nhập");
  expect(visibleDestination(null, "/teams")).toBeUndefined();
  expect(visibleDestination(student, "/notifications")?.label).toBe("Thông báo");
  expect(visibleDestination(student, "/admin/stats")).toBeUndefined();
  expect(visibleDestination({ ...student, system: "ADMIN" }, "/admin/stats")?.label).toBe(
    "Thống kê",
  );
  const suspended = { ...student, organizer: true, suspended: true };
  expect(visibleDestination(suspended, "/login")?.label).toBe("Trạng thái tài khoản");
  expect(visibleDestination(suspended, "/competitions")).toBeUndefined();
  expect(visibleDestination(suspended, "/organizer/units/new")).toBeUndefined();
});
it("đường dẫn lạ bị loại trước khi đọc tài khoản", () => {
  expect(isKnownDestination("/me/appeals")).toBe(false);
  expect(isKnownDestination("/judge/conflicts")).toBe(true);
  expect(isKnownDestination("/teams/123")).toBe(false);
  expect(isKnownDestination("/api/v1/khong-co")).toBe(false);
});
it("kênh 7 ngày tô Phiên ghép đội, kênh Bảng tin tô Bảng tin, không tô nhầm đường dẫn gần giống", () => {
  for (const path of ["/saved-connections", "/saved-connections/abc", "/drop/rooms/x"])
    expect(navigation(student, path).active?.href).toBe("/drop");
  for (const path of ["/connections", "/connections/abc"])
    expect(navigation(student, path).active?.href).toBe("/feed");
  expect(navigation(student, "/connectionsx").active).toBeUndefined();
});
it("màn tập trung một việc ẩn thanh dưới, trang danh sách thì không", () => {
  for (const path of [
    "/drop/rooms/r1",
    "/connections/c1",
    "/saved-connections/s1",
    "/teams/t/submissions/2",
  ])
    expect(isFocusScreen(path)).toBe(true);
  for (const path of [
    "/drop",
    "/connections",
    "/saved-connections",
    "/teams/t",
    "/connections/c1/x",
  ])
    expect(isFocusScreen(path)).toBe(false);
});

it("nhãn thanh đáy của Quản trị đủ ngắn để không xuống dòng ở khung 375 px", () => {
  // Sáu ô, mỗi ô khoảng 58 px cho chữ. Nhãn xuống dòng làm thanh cao lên và che nút trong trang.
  const MAX_LABEL_LENGTH = 8;
  const labels = navigation({ ...student, system: "ADMIN" }, "/admin").mobile.map(
    (item) => item.short ?? item.label,
  );
  expect(labels).toEqual(["Đơn vị", "Tên miền", "Báo cáo", "Quyền", "Nhật ký", "Thống kê"]);
  expect(labels.every((label) => label.length <= MAX_LABEL_LENGTH)).toBe(true);
});

it("giảng viên ở /invitations và chi tiết đề tài vẫn trong không gian advisor, không đổi nhánh khác", () => {
  const lecturer: Viewer = { ...student, system: "STAFF", advisor: true };
  const lecturerWithUnit: Viewer = { ...lecturer, organizer: true, researchUnit: true };
  const id = "123e4567-e89b-12d3-a456-426614174000";

  expect(navigation(lecturer, "/invitations").current.root).toBe("/lecturer");
  expect(navigation(lecturer, `/research/${id}`).current.root).toBe("/lecturer");
  expect(navigation(lecturer, `/research/${id}`).active?.href).toBe("/research/advisor");
  expect(navigation(lecturer, `/research/${id}/report`).current.root).toBe("/lecturer");
  expect(navigation(lecturer, `/research/${id}/report`).active?.href).toBe("/research/advisor");

  expect(navigation(lecturerWithUnit, "/research/unit").current.root).toBe("/research/unit");
  expect(navigation(lecturerWithUnit, `/research/${id}`).current.root).toBe("/");
  expect(navigation(lecturer, "/research/topics").current.root).toBe("/");
  expect(navigation(lecturer, "/research/new").current.root).toBe("/");

  expect(navigation(student, `/research/${id}`).current.root).toBe("/");
  expect(navigation(student, `/research/${id}`).active?.href).toBe("/research");
  expect(navigation(student, "/invitations").current.root).toBe("/");

  const staffOnly: Viewer = { ...student, system: "STAFF" };
  expect(navigation(staffOnly, `/research/${id}`).current.root).toBe("/");
  expect(navigation(staffOnly, "/invitations").current.root).toBe("/");
});
