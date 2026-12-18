import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CompetitionCreateForm } from "@/components/organizer/competition-create-form";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Tạo cuộc thi · Không gian BTC · UD_NEXUS" };

export default async function NewOrganizerCompetitionPage() {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || context.viewer.system !== "STAFF") notFound();
  return <CompetitionCreateForm units={[]} />;
}
