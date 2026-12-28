import { requestJson } from "@/lib/organizer/portal-client";

export interface ExtraAwardItem {
  readonly awardId: string;
  readonly title: string;
  readonly teamName: string;
}
export interface ExtraAwardBoard {
  readonly items: readonly ExtraAwardItem[];
  readonly teams: readonly { readonly resultId: string; readonly teamName: string }[];
}

const path = (roundId: string) =>
  `/api/v1/organizer/rounds/${encodeURIComponent(roundId)}/extra-awards`;

export function loadExtraAwards(roundId: string): Promise<ExtraAwardBoard> {
  return requestJson<ExtraAwardBoard>(path(roundId));
}

export function grantExtraAward(
  roundId: string,
  input: { readonly resultId: string; readonly title: string },
): Promise<ExtraAwardItem> {
  return requestJson<ExtraAwardItem>(path(roundId), {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function removeExtraAward(roundId: string, awardId: string): Promise<void> {
  await requestJson(`${path(roundId)}/${encodeURIComponent(awardId)}`, { method: "DELETE" });
}
