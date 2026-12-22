import type { Metadata } from "next";
import { AppealsView } from "@/components/moderation";
export const metadata: Metadata = { title: "Chế tài và khiếu nại" };
export default function AppealsPage() {
  return <AppealsView />;
}
