/** Một hoặc nhiều học hàm, học vị viết liền: "TS.", "ThS", "PGS.TS.". */
const TITLE_PATTERN = /^(?:(?:PGS|GS|TSKH|TS|ThS|CN|KS|BS)(?:\.|$))+$/u;

/** Lấy chữ viết tắt từ đầu và từ cuối của họ tên, bỏ học vị/học hàm ở đầu. */
export function personInitials(name: string): string {
  const words = name.trim().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return "?";
  let start = 0;
  // Không bỏ hết nếu tên chỉ toàn học vị/học hàm.
  while (start < words.length - 1 && TITLE_PATTERN.test(words[start]!)) {
    start += 1;
  }
  const meaningful = words.slice(start);
  const first = Array.from(meaningful[0]!)[0] ?? "?";
  const last =
    meaningful.length > 1 ? (Array.from(meaningful[meaningful.length - 1]!)[0] ?? "") : "";
  return (first + last).toLocaleUpperCase("vi-VN");
}
