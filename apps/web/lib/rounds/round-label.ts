/** "Vòng 1: Sơ khảo"; tên đã mở đầu bằng đúng số vòng ("Vòng 1 · Sơ khảo") thì giữ nguyên, không lặp số. */
export function formatRoundLabel(seq: number, name: string): string {
  const trimmed = name.trim();
  const alreadyNumbered = new RegExp(`^vòng\\s+${seq}(?!\\d)`, "iu").test(trimmed.normalize("NFC"));
  if (alreadyNumbered) return trimmed;
  return trimmed === "" ? `Vòng ${seq}` : `Vòng ${seq}: ${trimmed}`;
}
