"use client";

import { PageError } from "@/components/shell/page-error";

interface AppErrorProps {
  readonly error: unknown;
  readonly retry: () => void;
}

// Lỗi ở khung điều hướng (vd. không đọc được phiên): không còn khung nên tự có vùng main.
export default function AppError({ error, retry }: AppErrorProps) {
  return (
    <main className="px-4 py-10">
      <PageError error={error} onRetry={retry} />
    </main>
  );
}
