import type { Metadata } from "next";
import { AppealsView } from "@/components/moderation";
export const metadata: Metadata = { title: "Xử lý vi phạm và khiếu nại" };
export default function AppealsPage() {
  return <AppealsView />;
}
