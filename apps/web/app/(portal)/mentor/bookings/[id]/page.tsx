import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MentorBookingDetailView } from "@/components/mentor/mentor-booking-detail-view";
import { getShellContext } from "@/lib/shell/current";
import { isUuidString } from "@/lib/teams/view-models";

export const metadata: Metadata = {
  title: "Hồ sơ đội và biên bản góp ý",
};

interface MentorBookingPageProps {
  readonly params: Promise<{ readonly id: string }>;
}

export default async function MentorBookingDetailPage({ params }: MentorBookingPageProps) {
  const [context, resolvedParams] = await Promise.all([getShellContext(), params]);
  if (
    context === null ||
    context.viewer.suspended ||
    !context.viewer.mentor ||
    !isUuidString(resolvedParams.id)
  ) {
    notFound();
  }

  return <MentorBookingDetailView bookingId={resolvedParams.id} />;
}
