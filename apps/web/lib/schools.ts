// Danh mục màu thương hiệu và đường dẫn logo chính thức của 9 trường thành viên ĐHĐN
// (logo lưu ở apps/web/public/schools/<mã viết thường>.png, màu theo 9 nan logo UD_NEXUS).
export const UD_SCHOOLS = [
  ["DUT", "ĐH Bách khoa", "#e8573c"],
  ["DUE", "ĐH Kinh tế", "#f08a24"],
  ["VKU", "ĐH CNTT & TT Việt - Hàn", "#f4b23a"],
  ["UTE", "ĐH Sư phạm Kỹ thuật", "#9bc53d"],
  ["UED", "ĐH Sư phạm", "#1aa37a"],
  ["UFLS", "ĐH Ngoại ngữ", "#1b9aaa"],
  ["SMP", "ĐH Y - Dược", "#4a4fd8"],
  ["VNUK", "Viện NC & ĐT Việt - Anh", "#7b4bd8"],
  ["UDCK", "Phân hiệu tại Kon Tum", "#d64593"],
] as const;

export interface SchoolVisual {
  readonly color: string;
  readonly logoSrc: string | null;
}

const SCHOOL_BY_CODE = new Map<string, SchoolVisual>(
  UD_SCHOOLS.map(([code, , color]) => [
    code,
    { color, logoSrc: `/schools/${code.toLowerCase()}.png` },
  ]),
);

const FALLBACK_VISUAL: SchoolVisual = {
  color: "var(--color-primary)",
  logoSrc: null,
};

/** Trả màu nhấn và đường dẫn logo của trường ĐHĐN; mã lạ thì dùng màu chính và không gắn ảnh lỗi. */
export function schoolVisual(code: string): SchoolVisual {
  return SCHOOL_BY_CODE.get(code.trim().toUpperCase()) ?? FALLBACK_VISUAL;
}
