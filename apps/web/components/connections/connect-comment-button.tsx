"use client";

import { useState } from "react";

import { actionStyles } from "@/components/ui/action-styles";
import { requestPortalJson as api } from "@/lib/portal/api-client";

import type { FeedConnectionSummary } from "./connection-model";

export interface ConnectCommentButtonProps {
  readonly commentId: string;
  readonly label?: string;
  readonly onRequested?: (connection: FeedConnectionSummary) => void;
}

export function ConnectCommentButton({
  commentId,
  label = "Gửi yêu cầu kết nối",
  onRequested,
}: ConnectCommentButtonProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function sendRequest() {
    if (busy || done) return;
    setBusy(true);
    setError("");
    const r = await api<FeedConnectionSummary>("/api/v1/connections", {
      method: "POST",
      body: { commentId },
    });
    setBusy(false);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setDone(true);
    onRequested?.(r.data);
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        className={actionStyles(done ? "secondary" : "primary", "sm")}
        disabled={busy || done}
        onClick={() => void sendRequest()}
      >
        {busy ? "Đang gửi…" : done ? "Đã gửi yêu cầu" : label}
      </button>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
