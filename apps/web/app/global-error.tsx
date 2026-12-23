"use client";

import { PageError } from "@/components/shell/page-error";

import "./globals.css";

interface GlobalErrorProps {
  readonly error: unknown;
  readonly retry: () => void;
}

// Thay cả layout gốc khi chính layout gốc lỗi, nên phải tự có html, body và nạp lại CSS chung.
export default function GlobalError({ error, retry }: GlobalErrorProps) {
  return (
    <html lang="vi">
      <body className="min-h-dvh antialiased">
        <title>Trang đang gặp lỗi · UD_NEXUS</title>
        <main className="px-4 py-10">
          <PageError error={error} onRetry={retry} />
        </main>
      </body>
    </html>
  );
}
