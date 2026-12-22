import type { Metadata } from "next";

import { ModerationPreview } from "./moderation-preview";

export const metadata: Metadata = { title: "Xem trước kiểm duyệt" };

export default function ModerationPreviewPage() {
  return <ModerationPreview />;
}
