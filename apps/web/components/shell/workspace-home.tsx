import Link from "next/link";
import { notFound } from "next/navigation";
import { actionStyles } from "@/components/ui/action-styles";
import { getViewer } from "@/lib/shell/current";
import { navigation } from "./navigation";
import { SymbolIcon } from "./symbol-icon";

// Trang vào không gian chỉ liệt kê chức năng, không tải hồ sơ theo phạm vi.
export async function WorkspaceHome({ path }: { path: "/admin" | "/organizer" }) {
  const { current } = navigation(await getViewer(), path);
  if (current.home !== path) notFound();
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl">{current.label}</h1>
      <ul className="flex flex-wrap gap-2">
        {current.items
          .filter((item) => item.href !== path)
          .map((item) => (
            <li key={item.href}>
              <Link
                prefetch={false}
                href={{ pathname: item.href }}
                className={actionStyles("secondary")}
              >
                <SymbolIcon name={item.icon} />
                {item.label}
              </Link>
            </li>
          ))}
      </ul>
    </section>
  );
}
