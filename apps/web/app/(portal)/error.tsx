"use client";

import { PageError } from "@/components/shell/page-error";

interface PortalErrorProps {
  readonly error: unknown;
  readonly retry: () => void;
}

// Lỗi trong một trang: khung điều hướng vẫn còn, người dùng đi tiếp được.
export default function PortalError({ error, retry }: PortalErrorProps) {
  return <PageError error={error} onRetry={retry} />;
}
