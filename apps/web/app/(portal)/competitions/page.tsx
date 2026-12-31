import type { Metadata } from "next";

import { GET as listCompetitions } from "@/app/api/v1/competitions/route";
import { CompetitionPortal } from "@/components/competitions/competition-portal";
import { publicPageMetadata } from "@/lib/seo";
import {
  buildCompetitionsApiUrl,
  parsePortalFilters,
  type CompetitionListResponse,
  type CompetitionPortalFilters,
} from "@/components/competitions/portal-model";
import { loadCompetitionFacets } from "@/lib/competitions/portal-facets";
import { getPrisma } from "@/lib/db";
import { readInitialJson } from "@/lib/portal/initial-data";
import { getViewer } from "@/lib/shell/current";

export function generateMetadata(): Metadata {
  return publicPageMetadata({
    path: "/competitions",
    title: "Cổng thông tin cuộc thi",
    description:
      "Tra cứu các cuộc thi đổi mới sáng tạo, hackathon và khởi nghiệp của Đại học Đà Nẵng.",
  });
}

interface CompetitionsPageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Tham số lặp lại lấy giá trị đầu, như `URLSearchParams.get` ở trình duyệt. */
function toSearchParams(query: Record<string, string | string[] | undefined>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    const first = typeof value === "string" ? value : value?.[0];
    if (first !== undefined) params.set(name, first);
  }
  return params;
}

const flagParam = (isOn: boolean) => (isOn ? ("true" as const) : undefined);

function toFacetQuery(filters: CompetitionPortalFilters) {
  return {
    phase: filters.phase,
    status: filters.status || undefined,
    organizerUnitId: filters.organizerUnitId || undefined,
    field: filters.field,
    keyword: filters.keyword,
    closingSoon: flagParam(filters.closingSoon),
    singleSchool: flagParam(filters.singleSchool),
    hasDropSession: flagParam(filters.hasDropSession),
  };
}

// Không bọc Suspense: trang luôn dựng theo từng request, bọc lại chỉ làm khung chờ hiện trước nội dung đã có.
export default async function CompetitionsPage({ searchParams }: CompetitionsPageProps) {
  const filters = parsePortalFilters(toSearchParams(await searchParams));
  const apiUrl = buildCompetitionsApiUrl(filters);
  const [viewer, body, facets] = await Promise.all([
    getViewer(),
    readInitialJson(listCompetitions, apiUrl),
    loadCompetitionFacets(getPrisma(), toFacetQuery(filters), new Date()),
  ]);
  return (
    <CompetitionPortal
      initialServerTime={new Date().toISOString()}
      isGuest={viewer === null}
      facets={facets}
      initialList={
        body === undefined ? undefined : { apiUrl, body: body as CompetitionListResponse }
      }
    />
  );
}
