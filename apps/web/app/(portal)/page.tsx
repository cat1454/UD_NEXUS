import Link from "next/link";
import { Mascot } from "@/components/shell/mascot";
import { RiverScene } from "@/components/shell/river-scene";
import { SymbolIcon } from "@/components/shell/symbol-icon";
import { actionStyles } from "@/components/ui/action-styles";
import { getViewer } from "@/lib/shell/current";

export default async function HomePage() {
  const viewer = await getViewer();
  return (
    <>
      <section className="grid overflow-hidden rounded-2xl bg-hero lg:grid-cols-[52%_48%]">
        <div className="self-center px-5 pt-6 sm:px-10 sm:pt-10 lg:py-16 xl:px-14">
          <p className="flex items-center gap-2 text-sm font-semibold text-primary">
            <svg
              aria-hidden="true"
              width="22"
              height="22"
              viewBox="0 0 24 24"
              stroke="currentColor"
              fill="none"
              strokeWidth="1.8"
              strokeLinejoin="round"
            >
              <path d="M1 9l11-5 11 5-11 5zM5 11v6q7 5 14 0v-6m3-2v8" />
            </svg>
            Đại học Đà Nẵng
          </p>
          <h1 className="mt-3 text-[clamp(1.875rem,9.5vw,2.25rem)] tracking-tight sm:text-5xl">
            <span className="sr-only">UD_NEXUS – </span>Tìm đồng đội cho ý tưởng của bạn
          </h1>
          <p className="mt-3 max-w-md text-base text-pretty text-muted sm:text-lg">
            Khám phá cuộc thi và kết nối với sinh viên cùng sở thích ở các trường.
          </p>
          {viewer?.suspended ? (
            <Link
              data-perch="action"
              className={actionStyles("primary") + " mt-[52px] md:mt-[60px]"}
              prefetch={false}
              href={{ pathname: "/me/appeals" }}
            >
              Xem khiếu nại
            </Link>
          ) : (
            <div className="mt-[52px] md:mt-[60px] flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Link
                data-perch="action"
                className={actionStyles("cta")}
                prefetch={false}
                href={{ pathname: "/competitions" }}
              >
                <SymbolIcon name="trophy" /> Khám phá cuộc thi
              </Link>
              <Link
                data-perch="action"
                className={actionStyles("secondary")}
                prefetch={false}
                href={{ pathname: "/feed" }}
              >
                <SymbolIcon name="feed" /> Xem bảng tin
              </Link>
            </div>
          )}
        </div>
        <div className="mt-3 w-full max-w-lg self-end justify-self-end lg:max-w-none">
          <RiverScene />
        </div>
      </section>
      <p className="mx-auto mt-4 max-w-xl text-center text-balance text-sm text-muted">
        Hệ sinh thái Đổi mới Sáng tạo &amp; Nghiên cứu Liên trường ĐHĐN
      </p>
      <Mascot />
    </>
  );
}
