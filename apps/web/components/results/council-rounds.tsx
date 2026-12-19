"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { z } from "zod";
import { CouncilPanel } from "./council-panel";
const detail = z.object({
  councilRequired: z.boolean().optional(),
  rounds: z.array(z.object({ id: z.uuid(), name: z.string(), status: z.string() })),
});
export function CouncilRounds({ competitionId }: { competitionId: string }) {
  const [info, setInfo] = useState<z.infer<typeof detail> | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    if (!z.uuid().safeParse(competitionId).success) return;
    void fetch("/api/v1/organizer/competitions/" + competitionId, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) return;
        const value = detail.parse(await r.json());
        if (!controller.signal.aborted) setInfo(value);
      })
      .catch(() => {
        /* SC-29 vẫn cho phép chỉ định nếu không tải được danh sách vòng. */
      });
    return () => controller.abort();
  }, [competitionId]);
  if (!info?.councilRequired) return null;
  return info.rounds
    .filter((r) => r.status === "JUDGING")
    .map((r) => (
      <section key={r.id}>
        <h2 className="text-xl">{r.name}</h2>
        <Link
          className="underline"
          href={`/organizer/competitions/${competitionId}/results?roundId=${r.id}`}
        >
          Lập dự thảo và công bố kết quả
        </Link>
        <CouncilPanel roundId={r.id} />
      </section>
    ));
}
