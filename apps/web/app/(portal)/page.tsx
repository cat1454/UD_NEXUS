import Link from "next/link";
import { getViewer } from "@/lib/shell/current";

export default async function HomePage() {
  const viewer = await getViewer();
  return (
    <section className="relative isolate overflow-hidden rounded-lg border border-border bg-hero px-6 py-10 md:px-12 md:py-20">
      <svg
        aria-hidden="true"
        viewBox="0 0 360 260"
        className="absolute top-1/2 right-5 -z-10 hidden w-[34%] -translate-y-1/2 text-primary lg:block"
      >
        <g fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="180" cy="130" r="124" opacity=".12" />
          <circle cx="180" cy="130" r="90" opacity=".22" />
          <path
            d="M30 92 140 40 300 80 180 130 30 92 100 211 180 130 140 40M100 211 260 221 300 80M180 130 260 221"
            opacity=".45"
          />
        </g>
        {[
          [30, 92],
          [140, 40],
          [300, 80],
          [100, 211],
          [260, 221],
        ].map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="10" fill="white" stroke="currentColor" strokeWidth="4" />
        ))}
        <circle cx="180" cy="130" r="49" fill="currentColor" />
        <path
          d="m148 122 32-15 32 15-32 15zM160 129v15q20 16 40 0v-15m10-5v19"
          stroke="white"
          strokeWidth="3"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
      <div className="max-w-xl">
        <p className="mb-4 text-sm font-semibold text-primary">Đại học Đà Nẵng</p>
        <h1 className="text-4xl tracking-tight md:text-5xl">UD_NEXUS</h1>
        <p className="mt-4 max-w-lg text-lg leading-relaxed text-muted md:text-xl">
          Hệ sinh thái Đổi mới Sáng tạo &amp; Nghiên cứu Liên trường ĐHĐN
        </p>
        {viewer?.suspended ? (
          <Link
            className="mt-8 inline-flex min-h-touch items-center font-medium text-primary underline"
            prefetch={false}
            href={{ pathname: "/me/appeals" }}
          >
            Xem khiếu nại
          </Link>
        ) : (
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              className="inline-flex min-h-touch items-center rounded-md bg-cta px-5 font-medium text-white hover:bg-cta-hover"
              prefetch={false}
              href={{ pathname: "/competitions" }}
            >
              Khám phá cuộc thi
            </Link>
            <Link
              className="inline-flex min-h-touch items-center rounded-md border border-border-control bg-surface px-5 font-medium hover:bg-surface-sunken"
              prefetch={false}
              href={{ pathname: "/feed" }}
            >
              Xem bảng tin
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
