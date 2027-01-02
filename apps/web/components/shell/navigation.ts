// Tab 5 §5.1. Chỉ dựng liên kết từ quyền đã được máy chủ xác định.
// Đây là điều hướng, từng trang và API vẫn phải kiểm tra quyền trên tài nguyên.
import type { Viewer } from "@/lib/shell/viewer";

export type { Viewer };

export interface Destination {
  href: string;
  label: string;
  icon: keyof typeof paths;
  short?: string;
  /** Các nhánh khác cũng thuộc mục này, để mục vẫn được tô khi người dùng đang ở đó. */
  also?: readonly string[];
}

export const paths = {
  home: "M3 10.5 12 3l9 7.5M5 9.5V20h5v-6h4v6h5V9.5",
  trophy: "M7 3h10v5c0 8-10 8-10 0zM7 5H3v2q0 4 5 4m9-6h4v2q0 4-5 4m-4 3v6m-4 0h8",
  people:
    "M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2M5.5 7a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M16 4a3.5 3.5 0 0 1 0 6.5M17 13q5 1 4 7",
  profile: "M8 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0M4 21a8 7 0 0 1 16 0",
  lab: "M9 3h6m-5 0v7L4 20q0 1 2 1h12q2 0 2-1l-6-10V3M8 15h8",
  chat: "M4 4h16v13H9l-5 4zM8 9h8m-8 4h5",
  clock: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M12 7v5l3 2",
  feed: "M4 4h16v16H4zM8 8h8m-8 4h8m-8 4h4",
  bell: "M5 11a7 7 0 0 1 14 0v3l2 3H3l2-3zM10 20q2 2 4 0",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  chart: "M4 20h16M6 16v-5m6 5V4m6 12V8",
  login: "M14 4h6v16h-6M3 12h12m-5-5 5 5-5 5",
};

interface Workspace {
  label: string;
  root: string;
  /** Nhánh khác cũng thuộc không gian này. */
  also?: readonly string[];
  home: string;
  items: Destination[];
}
const competitions: Destination = { href: "/competitions", label: "Cuộc thi", icon: "trophy" };
// Kênh trao đổi mở từ bình luận Bảng tin (72 giờ) thuộc mục Bảng tin; kênh 7 ngày sau phiên thuộc
// Phiên ghép đội (#360), để mục được tô khớp với nơi kênh bắt nguồn.
const feed: Destination = {
  href: "/feed",
  label: "Bảng tin",
  icon: "feed",
  also: ["/connections"],
};
const profile: Destination = { href: "/me", label: "Hồ sơ", icon: "profile" };
const bell: Destination = { href: "/notifications", label: "Thông báo", icon: "bell" };
const teams: Destination = { href: "/teams", label: "Đội của tôi", short: "Đội", icon: "people" };
const drop: Destination = {
  href: "/drop",
  label: "Phiên ghép đội",
  short: "Ghép đội",
  icon: "clock",
  also: ["/saved-connections"],
};
const research: Destination = {
  href: "/research",
  label: "Nghiên cứu",
  short: "NCKH",
  icon: "lab",
};
// Bảng tin đứng đầu vì là màn mặc định của sinh viên sau khi đăng nhập. Trên điện thoại vẫn đủ 5 mục
// (Bảng tin, Cuộc thi, Đội, Ghép đội, NCKH); Thông báo, Tin nhắn và Hồ sơ nằm trên thanh trên.
const student: Destination[] = [feed, competitions, teams, drop, research];
const studentMobile: Destination[] = [feed, competitions, teams, drop, research];
const workspaces: Record<
  "organizer" | "judge" | "mentor" | "advisor" | "researchUnit" | "admin",
  Workspace
> = {
  organizer: {
    label: "Ban tổ chức",
    root: "/organizer",
    home: "/organizer",
    items: [
      { href: "/organizer", label: "Tổng quan", icon: "grid" },
      {
        href: "/organizer/competitions/new",
        label: "Tạo cuộc thi",
        short: "Tạo mới",
        icon: "trophy",
      },
      {
        href: "/organizer/units/new",
        label: "Đơn vị tổ chức",
        short: "Đơn vị",
        icon: "people",
        also: ["/organizer/units"],
      },
      { href: "/organizer/stats", label: "Thống kê", icon: "chart" },
    ],
  },
  judge: {
    label: "Giám khảo",
    root: "/judge",
    home: "/judge/assignments",
    items: [
      { href: "/judge/assignments", label: "Bài được phân công", short: "Bài chấm", icon: "feed" },
      { href: "/judge/conflicts", label: "Xung đột lợi ích", short: "Xung đột", icon: "people" },
    ],
  },
  mentor: {
    label: "Cố vấn",
    root: "/mentor",
    home: "/mentor/slots",
    items: [{ href: "/mentor/slots", label: "Lịch cố vấn", icon: "grid" }],
  },
  advisor: {
    label: "Giảng viên",
    root: "/lecturer",
    also: ["/research/advisor", "/invitations"],
    home: "/lecturer",
    items: [
      { href: "/lecturer", label: "Tổng quan", icon: "grid" },
      { href: "/lecturer/topics", label: "Đề tài gợi ý", short: "Gợi ý", icon: "feed" },
      { href: "/research/advisor", label: "Đề tài hướng dẫn", short: "Hướng dẫn", icon: "lab" },
    ],
  },
  researchUnit: {
    label: "Đơn vị chủ trì",
    root: "/research/unit",
    home: "/research/unit",
    items: [{ href: "/research/unit", label: "Xét duyệt đề tài", icon: "lab" }],
  },
  admin: {
    label: "Quản trị",
    root: "/admin",
    home: "/admin",
    items: [
      { href: "/admin/units", label: "Thẩm định", short: "Đơn vị", icon: "people" },
      { href: "/admin/email-domains", label: "Tên miền email", short: "Tên miền", icon: "grid" },
      { href: "/admin/moderation", label: "Kiểm duyệt", short: "Báo cáo", icon: "chat" },
      { href: "/admin/roles", label: "Quyền hệ thống", short: "Quyền", icon: "profile" },
      { href: "/admin/audit-logs", label: "Nhật ký hệ thống", short: "Nhật ký", icon: "feed" },
      { href: "/admin/stats", label: "Thống kê", icon: "chart" },
    ],
  },
};

const home: Destination = { href: "/", label: "Trang chủ", icon: "home" };
const guestItems: Destination[] = [
  home,
  competitions,
  feed,
  { href: "/login", label: "Đăng nhập", icon: "login" },
];
const suspendedItems: Destination[] = [
  { href: "/login", label: "Trạng thái tài khoản", icon: profile.icon },
];

/** Mọi đích có trên điều hướng, để loại nhanh đường dẫn lạ trước khi đọc tài khoản. */
const knownHrefs: ReadonlySet<string> = new Set(
  [
    ...student,
    ...guestItems,
    ...suspendedItems,
    bell,
    profile,
    ...Object.values(workspaces).flatMap((workspace) => workspace.items),
  ].map((item) => item.href),
);

export function isKnownDestination(path: string): boolean {
  return knownHrefs.has(path);
}

/** Mục điều hướng người xem này được thấy tại `path`, hoặc `undefined` nếu không có. */
export function visibleDestination(viewer: Viewer | null, path: string): Destination | undefined {
  const { choices, bell: bellItem, profile: profileItem } = navigation(viewer, path);
  return [
    ...choices.flatMap((workspace) => workspace.items),
    ...(bellItem ? [bellItem] : []),
    ...(profileItem ? [profileItem] : []),
  ].find((item) => item.href === path);
}

const RESEARCH_DETAIL_RE =
  /^\/research\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\/|$)/i;

export function matches(path: string, root: string) {
  if (root === "/") return path === "/";
  return path === root || path.startsWith(root + "/");
}

export type DefaultHomePath =
  | "/"
  | "/login"
  | "/feed"
  | "/competitions"
  | "/admin"
  | "/organizer"
  | "/judge/assignments"
  | "/mentor/slots"
  | "/lecturer"
  | "/research/unit";

export type BrandHomePath = "/" | "/home" | "/login";

/** Đích khi bấm logo hoặc tên thương hiệu: người đã đăng nhập vào /home, khách về /, tài khoản khóa về /login. */
export function brandHomePath(viewer: Viewer | null): BrandHomePath {
  if (viewer === null) return "/";
  if (viewer.suspended) return "/login";
  return "/home";
}

export function defaultHomePath(viewer: Viewer | null): DefaultHomePath {
  if (viewer === null) return "/";
  if (viewer.suspended) return "/login";
  if (viewer.system === "STUDENT") return "/feed";
  if (viewer.system === "ADMIN") return "/admin";
  if (viewer.organizer) return "/organizer";
  if (viewer.judge) return "/judge/assignments";
  if (viewer.mentor) return "/mentor/slots";
  if (viewer.advisor && viewer.system === "STAFF") return "/lecturer";
  if (viewer.researchUnit && viewer.organizer) return "/research/unit";
  return "/competitions";
}

export function navigation(viewer: Viewer | null, path: string) {
  const baseHome =
    viewer === null
      ? "/"
      : viewer.suspended
        ? "/login"
        : viewer.system === "STUDENT"
          ? "/feed"
          : "/competitions";
  // Bảng tin chỉ mở cho khách và sinh viên, nên vai trò khác không thấy mục này.
  const base: Workspace = {
    root: "/",
    home: baseHome,
    label: viewer?.system === "STUDENT" ? "Sinh viên" : "Cá nhân",
    items: viewer === null ? guestItems : viewer.system === "STUDENT" ? student : [competitions],
  };
  const choices = [base];
  if (viewer?.suspended) {
    base.label = "Tài khoản";
    base.items = suspendedItems;
  } else if (viewer) {
    if (viewer.system === "ADMIN") choices.push(workspaces.admin);
    if (viewer.organizer) choices.push(workspaces.organizer);
    if (viewer.judge) choices.push(workspaces.judge);
    if (viewer.mentor) choices.push(workspaces.mentor);
    if (viewer.advisor && viewer.system === "STAFF") choices.push(workspaces.advisor);
    if (viewer.researchUnit && viewer.organizer) choices.push(workspaces.researchUnit);
  }
  // Người duyệt ở đơn vị cũng mở hồ sơ này từ hàng chờ của đơn vị; đường dẫn không cho biết họ
  // đang xem với vai trò nào, nên không chuyển họ sang không gian Giảng viên.
  const isAdvisorDetail =
    RESEARCH_DETAIL_RE.test(path) && !choices.includes(workspaces.researchUnit);
  const current =
    choices.find((w) => {
      if (w === base) return false;
      if (w === workspaces.advisor && isAdvisorDetail) return true;
      return [w.root, ...(w.also ?? [])].some((root) => matches(path, root));
    }) ?? base;
  const isStudent = current === base && viewer?.system === "STUDENT" && !viewer.suspended;
  const mobile = isStudent ? studentMobile : current.items;
  const active =
    current === workspaces.advisor && isAdvisorDetail
      ? current.items.find((item) => item.href === "/research/advisor")
      : current.items
          .filter(
            (item) => matches(path, item.href) || item.also?.some((root) => matches(path, root)),
          )
          .sort((a, b) => b.href.length - a.href.length)[0];
  return {
    choices,
    current,
    mobile,
    isStudent,
    active,
    sidebar: current !== base,
    bell: viewer && !viewer.suspended ? bell : null,
    profile: viewer && !viewer.suspended ? profile : null,
  };
}

/** Màn tập trung một việc: không hiện thanh điều hướng dưới trên điện thoại. */
export function isFocusScreen(path: string): boolean {
  return (
    /^\/drop\/rooms\/[^/]+/.test(path) ||
    /^\/(connections|saved-connections)\/[^/]+$/.test(path) ||
    /^\/teams\/[^/]+\/submissions\/[^/]+/.test(path)
  );
}
