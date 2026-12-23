import Link from "next/link";

const SECTIONS = [
  { path: "teams", label: "Giám sát đội" },
  { path: "organizers", label: "Ban tổ chức" },
  { path: "judges", label: "Hội đồng chấm" },
  { path: "mentoring", label: "Cố vấn" },
  { path: "stats", label: "Chỉ số" },
] as const;

/** Lối sang các trang con của một cuộc thi, đặt ở đầu trang quản trị (SC-24). */
export function CompetitionSectionLinks({ competitionId }: { readonly competitionId: string }) {
  return SECTIONS.map(({ path, label }) => (
    <Link
      key={path}
      className="inline-flex min-h-touch items-center rounded-md border border-border-control px-4 text-text hover:bg-surface-sunken"
      href={`/organizer/competitions/${competitionId}/${path}`}
    >
      {label}
    </Link>
  ));
}
