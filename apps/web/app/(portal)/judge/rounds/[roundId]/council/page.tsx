import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";

import { CouncilPanel } from "@/components/results/council-panel";

export const metadata: Metadata = { title: "Xét duyệt kết quả vòng" };

export default async function ReviewPage({ params }: { params: Promise<{ roundId: string }> }) {
  const { roundId } = await params;
  if (!z.uuid().safeParse(roundId).success) notFound();
  return <CouncilPanel roundId={roundId} review />;
}
