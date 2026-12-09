// Danh sách ngôn từ vi phạm cho Cổng lọc nhận định (T-036). So khớp theo cả từ hoặc cụm từ,
// không theo chuỗi con, để tránh bắt nhầm (vd. "class" chứa "ass").

/**
 * Từ có dấu, so trên chữ thường NFC (giữ dấu). Không đưa dạng bỏ dấu vào đây vì dễ trùng từ thường:
 * "lồn" bỏ dấu thành "lon" trùng "lớn", "đéo" thành "deo" trùng "đeo".
 */
export const BANNED_ACCENTED_TERMS: readonly string[] = [
  "địt",
  "đm",
  "đụ",
  "lồn",
  "buồi",
  "cặc",
  "đĩ",
  "đéo",
  "óc chó",
  "thằng ngu",
  "đồ ngu",
  "mả mẹ",
];

/**
 * Viết tắt và từ không dấu không trùng từ tiếng Việt thông dụng, so trên dạng đã bỏ dấu.
 * Không có "dm" vì trùng "DM" (nhắn tin riêng; dạng "đm" nằm ở danh sách có dấu), không có "cmm" vì trùng
 * CMM/CMMI. Giữ "vcl" dù trùng VCL (thư viện Delphi) vì hiếm gặp trong thảo luận mà rất hay dùng để chửi.
 */
export const BANNED_FOLDED_TERMS: readonly string[] = [
  "dmm",
  "dcm",
  "dkm",
  "vcl",
  "vkl",
  "clgt",
  "fuck",
  "fucking",
  "shit",
  "bitch",
];
