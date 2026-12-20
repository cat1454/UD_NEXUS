import { notFound, redirect } from "next/navigation";
import { z } from "zod";

export default async function LegacyChoiceRedirect({
  params,
}: {
  params: Promise<{ roomId: string }>;
}) {
  const { roomId } = await params;
  if (!z.uuid().safeParse(roomId).success) notFound();
  redirect(`/drop/rooms/${roomId}`);
}
