import { notFound } from "next/navigation";
import { z } from "zod";
import { getShellContext } from "@/lib/shell/current";
import { SubmissionReview } from "@/components/organizer/submission-review";
export const metadata = { title: "Rà soát bài dự thi" };
export default async function Page({
  params,
}: {
  params: Promise<{ competitionId: string; submissionId: string }>;
}) {
  const shell = await getShellContext();
  if (!shell?.viewer.organizer || shell.viewer.suspended) notFound();
  const ids = z
    .object({ competitionId: z.uuid().toLowerCase(), submissionId: z.uuid().toLowerCase() })
    .safeParse(await params);
  if (!ids.success) notFound();
  return <SubmissionReview key={ids.data.submissionId} {...ids.data} />;
}
