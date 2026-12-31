"use client";
// Nút sao chép một đoạn chữ ngắn (địa chỉ email, mã). Báo kết quả ngay trên nút và qua vùng role="status".
import { useEffect, useState } from "react";

import { Button } from "./button";

const FEEDBACK_MS = 3000;
type CopyState = "idle" | "copied" | "failed";

export interface CopyButtonProps {
  readonly text: string;
  /** Nhãn nút lúc bình thường, ví dụ "Sao chép địa chỉ". */
  readonly label: string;
}

export function CopyButton({ text, label }: CopyButtonProps) {
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state === "idle") return undefined;
    const timer = window.setTimeout(() => setState("idle"), FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button variant="secondary" onClick={() => void copy()}>
        {label}
      </Button>
      <span role="status" className="text-sm text-muted">
        {state === "copied"
          ? "Đã sao chép"
          : state === "failed"
            ? "Không sao chép được, hãy bôi đen để chép"
            : null}
      </span>
    </span>
  );
}
