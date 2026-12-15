import Link from "next/link";
import { notFound } from "next/navigation";
import { getViewer } from "@/lib/shell/current";
import { navigation } from "./navigation";

// Trang vào không gian chỉ liệt kê chức năng, không tải hồ sơ theo phạm vi.
export async function WorkspaceHome({ path }: { path: "/admin" | "/organizer" }) {
  const { current } = navigation(await getViewer(), path);
  if (current.home !== path) notFound();
  return (
    <section>
      <h1 className="mb-6 text-2xl">{current.label}</h1>
      <ul className="grid gap-4 md:grid-cols-2">
        {current.items
          .filter((item) => item.href !== path)
          .map((item) => (
            <li key={item.href}>
              <Link
                prefetch={false}
                href={{ pathname: item.href }}
                className="flex min-h-touch items-center justify-between rounded-lg border border-border bg-surface p-5 font-medium hover:border-primary hover:text-primary"
              >
                {item.label}
                <span aria-hidden="true">→</span>
              </Link>
            </li>
          ))}
      </ul>
    </section>
  );
}
