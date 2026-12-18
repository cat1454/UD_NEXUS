import type { Metadata } from "next";

import { CompetencyProfileView } from "@/components/me/competency-profile-view";

export const metadata: Metadata = {
  title: "Hồ sơ năng lực · UD_NEXUS",
  description:
    "Hồ sơ năng lực sinh viên: xác thực trường, trạng thái ghép đội, biểu đồ 4 trục tư duy, đồ án PBL và kho Thẻ tổng kết.",
};

export default function MyProfilePage() {
  return <CompetencyProfileView />;
}
