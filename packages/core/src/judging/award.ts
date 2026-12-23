import type { CompetitionResultMedal } from "./result-state-machine";

/** Tên công khai duy nhất của mỗi mức giải; giải ngoài ba mức này là "giải khác" và tự đặt tên. */
export const RANKED_AWARD_TITLES: Readonly<Record<CompetitionResultMedal, string>> = {
  GOLD: "Giải Nhất",
  SILVER: "Giải Nhì",
  BRONZE: "Giải Ba",
};

const RANKED_AWARD_BY_NAME: ReadonlyMap<string, CompetitionResultMedal> = new Map([
  ["nhất", "GOLD"],
  ["vàng", "GOLD"],
  ["nhì", "SILVER"],
  ["bạc", "SILVER"],
  ["ba", "BRONZE"],
  ["đồng", "BRONZE"],
]);

/** Mức giải mà tên tự gõ đang chỉ tới ("giải nhất", "Vàng"); `null` khi là giải khác. */
export function rankedAwardFromTitle(title: string): CompetitionResultMedal | null {
  const name = title
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^giải /, "");
  return RANKED_AWARD_BY_NAME.get(name) ?? null;
}
