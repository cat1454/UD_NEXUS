import type { MetadataRoute } from "next";

import { listPublicCompetitionPaths } from "@/lib/competitions/public-summary";
import { getPrisma } from "@/lib/db";
import { readSiteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

const PUBLIC_PATHS = ["/", "/competitions", "/feed", "/partners", "/privacy"] as const;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = readSiteUrl();
  if (siteUrl === undefined) return [];
  const competitions = await listPublicCompetitionPaths(getPrisma());
  return [
    ...PUBLIC_PATHS.map((path) => ({ url: new URL(path, siteUrl).href })),
    ...competitions.map(({ slug, updatedAt }) => ({
      url: new URL(`/competitions/${slug}`, siteUrl).href,
      lastModified: updatedAt,
    })),
  ];
}
