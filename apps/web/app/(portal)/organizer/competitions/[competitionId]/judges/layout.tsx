import type { ReactNode } from "react";
import { CouncilRounds } from "@/components/results/council-rounds";
export default async function JudgesLayout({
  params,
  children,
}: {
  params: Promise<{ competitionId: string }>;
  children: ReactNode;
}) {
  const { competitionId } = await params;
  return (
    <>
      <CouncilRounds key={competitionId} competitionId={competitionId} />
      {children}
    </>
  );
}
