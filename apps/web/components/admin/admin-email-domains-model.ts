// Logic thuần của trang Tên miền email (/admin/email-domains): đường dẫn truy vấn, chip trạng thái,
// nhãn dễ hiểu cho loại tài khoản và hệ thống email, câu xác nhận khi tắt tên miền.

export type DomainActiveFilter = "" | "true" | "false";
export type DomainAccountType = "STUDENT" | "STAFF";
export type DomainProvider = "GOOGLE" | "MICROSOFT";

export const DOMAIN_ACTIVE_FILTERS: readonly { value: DomainActiveFilter; label: string }[] = [
  { value: "true", label: "Đang bật" },
  { value: "false", label: "Đã tắt" },
  { value: "", label: "Tất cả" },
];

export const ACCOUNT_TYPE_TEXT: Readonly<Record<DomainAccountType, string>> = {
  STUDENT: "Sinh viên",
  STAFF: "Cán bộ, giảng viên",
};

export const PROVIDER_TEXT: Readonly<Record<DomainProvider, string>> = {
  MICROSOFT: "Microsoft 365",
  GOOGLE: "Google Workspace",
};

export function accountTypeText(value: string): string {
  return value === "STAFF" ? ACCOUNT_TYPE_TEXT.STAFF : ACCOUNT_TYPE_TEXT.STUDENT;
}

export function providerText(value: string): string {
  return value === "GOOGLE" ? PROVIDER_TEXT.GOOGLE : PROVIDER_TEXT.MICROSOFT;
}

export interface DomainFilters {
  readonly page: number;
  readonly keyword: string;
  readonly universityId: string;
  readonly isActive: DomainActiveFilter;
  readonly accountType: "" | DomainAccountType;
  readonly provider: "" | DomainProvider;
}

export function buildDomainsUrl(filters: DomainFilters & { readonly size?: number }): string {
  const params = new URLSearchParams({
    page: String(filters.page),
    size: String(filters.size ?? 100),
  });
  if (filters.universityId) params.set("universityId", filters.universityId);
  if (filters.accountType) params.set("accountType", filters.accountType);
  if (filters.provider) params.set("provider", filters.provider);
  if (filters.isActive) params.set("isActive", filters.isActive);
  const keyword = filters.keyword.trim();
  if (keyword) params.set("keyword", keyword);
  return `/api/v1/admin/email-domains?${params.toString()}`;
}

export function hasActiveDomainFilter(filters: Omit<DomainFilters, "page">): boolean {
  return (
    filters.keyword.trim() !== "" ||
    filters.universityId !== "" ||
    filters.isActive !== "" ||
    filters.accountType !== "" ||
    filters.provider !== ""
  );
}

export function domainsEmptyCopy(filters: Omit<DomainFilters, "page">): {
  title: string;
  description: string;
} {
  if (filters.keyword.trim() !== "") {
    return {
      title: `Không có tên miền khớp "${filters.keyword.trim()}"`,
      description: "Kiểm tra lại chính tả hoặc bỏ bớt bộ lọc.",
    };
  }
  if (hasActiveDomainFilter(filters)) {
    return {
      title: "Không có tên miền khớp bộ lọc",
      description: "Bỏ bớt bộ lọc để xem các tên miền khác.",
    };
  }
  return {
    title: "Chưa có tên miền nào",
    description: "Thêm tên miền email của trường để sinh viên, cán bộ được tự xác thực.",
  };
}

/**
 * Câu hậu quả khi tắt tên miền, chỉ nói điều mã nguồn làm: tên miền tắt không còn được dùng để tự
 * xác thực (đăng nhập Google và mã xác nhận email trường đều lọc `isActive = true`); máy chủ không
 * thu hồi xác thực cũ và không xóa phiên đăng nhập.
 */
export function disableDomainConsequence(domain: {
  readonly domain: string;
  readonly accountType: string;
  readonly university: { readonly name: string };
}): string {
  const who = accountTypeText(domain.accountType).toLowerCase();
  return `Người dùng có email @${domain.domain} sẽ không được tự xác thực là ${who} ${domain.university.name} cho tới khi bạn bật lại. Tài khoản cũ không đổi, không ai bị đăng xuất.`;
}

/** Câu hậu quả khi đặt tên miền cho Cán bộ, giảng viên: từ đó email tự cấp vai trò (ADR-57). */
export function staffDomainConsequence(domain: string): string {
  return `Ai xác minh email @${domain} lần đầu sẽ tự thành giảng viên, không cần duyệt. Chỉ tiếp tục nếu trường không cấp email này cho sinh viên.`;
}

/** Đếm tên miền đang bật / đã tắt cho chip lọc: chỉ cần tổng số nên hỏi trang 1 với 1 dòng. */
export function domainCountUrl(isActive: Exclude<DomainActiveFilter, "">): string {
  return buildDomainsUrl({
    page: 1,
    size: 1,
    keyword: "",
    universityId: "",
    isActive,
    accountType: "",
    provider: "",
  });
}

/** Gắn số đếm vào chip Đang bật / Đã tắt; chip "Tất cả" không có số. */
export function withDomainCounts(counts: {
  readonly active: number | null;
  readonly inactive: number | null;
}): readonly { value: DomainActiveFilter; label: string; count?: number }[] {
  return DOMAIN_ACTIVE_FILTERS.map((option) => {
    const count =
      option.value === "true" ? counts.active : option.value === "false" ? counts.inactive : null;
    return count === null ? option : { ...option, count };
  });
}

/** Dòng giải thích ngay dưới huy hiệu của tên miền đã tắt: điều gì đang xảy ra với người dùng. */
export const INACTIVE_DOMAIN_NOTE = "Không còn tự xác thực email mới";
