import { notFound } from "next/navigation";
import { z } from "zod";
import { CouncilPanel } from "@/components/results/council-panel";
export default async function ReviewPage({ params }: { params: Promise<{ roundId: string }> }) {
  const { roundId } = await params;
  if (!z.uuid().safeParse(roundId).success) notFound();
  return (
    <div className="mx-auto max-w-4xl p-6">
      <h1 className="text-2xl">Xét duyệt kết quả vòng thi</h1>
      <CouncilPanel roundId={roundId} review />
    </div>
  );
}
