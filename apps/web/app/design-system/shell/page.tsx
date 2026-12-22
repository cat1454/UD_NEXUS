import { AppShell } from "@/components/shell/app-shell";
import { matches, navigation, type Viewer } from "@/components/shell/navigation";

// Ví dụ cô lập, hoàn toàn không truy vấn tài khoản hay hiển thị dữ liệu nghiệp vụ.
export default async function ShellPreview({
  searchParams,
}: {
  searchParams: Promise<{ path?: string | string[] }>;
}) {
  const { path: input } = await searchParams;
  const path = typeof input === "string" ? input : "/competitions";
  const viewer: Viewer = {
    system: matches(path, "/admin")
      ? "ADMIN"
      : matches(path, "/research/advisor")
        ? "STAFF"
        : "STUDENT",
    suspended: false,
    organizer: true,
    judge: true,
    mentor: true,
    advisor: true,
    researchUnit: true,
    displayName: "Nguyễn Minh An",
  };
  const { current, active } = navigation(viewer, path);
  const heading = path === "/home" ? "Trang chủ" : (active?.label ?? current.label);
  return (
    <AppShell viewer={viewer} previewPath={path}>
      <section className="rounded-lg border border-border bg-surface p-6 md:p-9">
        <p className="mb-3 text-sm font-semibold text-primary">{current.label}</p>
        <h1 className="text-2xl">{heading}</h1>
        <p className="mt-3 text-muted">
          Bản xem trước điều hướng. Chọn một mục hoặc đổi không gian làm việc để kiểm tra bố cục.
        </p>
      </section>
    </AppShell>
  );
}
