import { requestJson } from "@/lib/organizer/portal-client";

export interface AwardPhotoItem {
  readonly resultId: string;
  readonly teamName: string;
  readonly awardTitle: string | null;
  readonly medal: "GOLD" | "SILVER" | "BRONZE" | null;
  readonly photoUrl: string | null;
}

const resultsPath = (roundId: string) =>
  `/api/v1/organizer/rounds/${encodeURIComponent(roundId)}/results`;
const photoPath = (roundId: string, resultId: string) =>
  `${resultsPath(roundId)}/${encodeURIComponent(resultId)}/photo`;

export async function listAwardPhotos(roundId: string): Promise<readonly AwardPhotoItem[]> {
  const { items } = await requestJson<{ items: AwardPhotoItem[] }>(
    `${resultsPath(roundId)}/photos`,
  );
  return items;
}

export async function uploadAwardPhoto(
  roundId: string,
  resultId: string,
  file: File,
): Promise<string> {
  const body = new FormData();
  body.set("file", file);
  const { photoUrl } = await requestJson<{ photoUrl: string }>(photoPath(roundId, resultId), {
    method: "PUT",
    body,
  });
  return photoUrl;
}

export async function deleteAwardPhoto(roundId: string, resultId: string): Promise<void> {
  await requestJson(photoPath(roundId, resultId), { method: "DELETE" });
}
