// Đầu trang của một cuộc thi: nền màu riêng, logo riêng, ảnh bìa nếu có (design-system.md §13).
import type { ReactNode } from "react";

import { competitionStage } from "@/lib/competition-color";
import type { CompetitionAppearance } from "@/lib/competitions/appearance";

import { CompetitionLogo } from "./competition-logo";

export interface CompetitionHeroProps {
  readonly id: string;
  readonly title: string;
  readonly slug: string;
  readonly appearance?: CompetitionAppearance | null | undefined;
  /** Ảnh bìa khổ rộng đặt trên cùng. */
  readonly cover?: ReactNode;
  readonly children: ReactNode;
}

export function CompetitionHero({
  id,
  title,
  slug,
  appearance,
  cover,
  children,
}: CompetitionHeroProps) {
  return (
    <header
      className="min-w-0 overflow-hidden rounded-xl"
      style={competitionStage(id, appearance?.themeColor)}
    >
      {cover}
      <div className="flex min-w-0 flex-col gap-5 p-5 sm:p-8 md:flex-row md:items-center md:gap-8">
        {appearance?.logoUrl && (
          <CompetitionLogo id={id} title={title} slug={slug} appearance={appearance} size="xl" />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-3">{children}</div>
      </div>
    </header>
  );
}
