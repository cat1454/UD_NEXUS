"use client";

// Bật/tắt Web Push trên thiết bị đang dùng (SC-19, N12, T-130).
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  ActionError,
  networkActionError,
  type ActionErrorValue,
} from "@/components/ui/action-error";
import { disablePush, enablePush, syncPush, type PushState } from "@/lib/push/client";

export type PushApi = (method: "POST" | "DELETE", body: unknown) => Promise<void>;

const STATE_TEXT: Record<PushState, string> = {
  on: "Thiết bị này đang nhận thông báo.",
  off: "Thiết bị này chưa nhận thông báo.",
  denied:
    "Bạn đã chặn thông báo của trang này. Mở cài đặt trang trong trình duyệt, cho phép Thông báo rồi tải lại trang.",
  "install-required":
    "Trên iPhone và iPad (iOS 16.4 trở lên), hãy thêm ứng dụng vào Màn hình chính rồi mở từ biểu tượng để bật.",
  unsupported:
    "Trình duyệt này không hỗ trợ thông báo trên thiết bị. Bạn vẫn nhận thông báo qua email.",
};

interface Props {
  readonly publicKey: string;
  readonly send: PushApi;
  /** Gọi sau khi thiết bị vừa đăng ký xong, để bật kênh cho các nhóm sự kiện. */
  readonly onEnabled: () => Promise<void>;
}

export function PushDeviceCard({ publicKey, send, onEnabled }: Props) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionErrorValue | null>(null);
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  });

  useEffect(() => {
    let active = true;
    syncPush(publicKey, (method, body) => sendRef.current(method, body))
      .then((next) => {
        if (active) setState(next);
      })
      .catch(() => {
        // Chưa xác nhận được với máy chủ: để nút bật để người dùng đăng ký lại.
        if (active) setState("off");
      });
    return () => {
      active = false;
    };
  }, [publicKey]);

  async function onToggle(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      if (state === "on") {
        setState("off");
        await disablePush(send);
      } else {
        const next = await enablePush(publicKey, send);
        setState(next);
        if (next === "on") await onEnabled();
      }
    } catch (cause) {
      setError(toMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const canToggle = state === "on" || state === "off";
  return (
    <section
      aria-label="Thông báo trên thiết bị này"
      className="min-w-0 rounded-xl border border-border bg-surface p-4 max-lg:order-first"
    >
      <h2 className="font-semibold">Thông báo trên thiết bị này</h2>
      <p aria-live="polite" className="mt-2 text-sm text-muted">
        {state === null ? "Đang kiểm tra thiết bị…" : STATE_TEXT[state]}
      </p>
      {canToggle && (
        <Button
          variant={state === "on" ? "secondary" : "primary"}
          className="mt-3 min-h-touch"
          loading={busy}
          onClick={() => void onToggle()}
        >
          {state === "on" ? "Tắt thông báo" : "Bật thông báo"}
        </Button>
      )}
      <ActionError error={error} className="mt-3" />
    </section>
  );
}

function toMessage(cause: unknown): ActionErrorValue {
  const networkError = networkActionError(cause);
  if (networkError !== null) return networkError;
  const hint =
    typeof cause === "object" && cause !== null && "hint" in cause && typeof cause.hint === "string"
      ? cause.hint
      : "Kiểm tra kết nối rồi thử lại.";
  // Lỗi của API có `hint` và câu tiếng Việt; lỗi của trình duyệt thì không, nên dùng câu chung.
  const isApiError = cause instanceof Error && cause.name === "NotificationRequestError";
  return {
    message: isApiError ? cause.message : "Chưa cập nhật được thông báo trên thiết bị này.",
    hint,
    errorCode:
      isApiError && "errorCode" in cause && typeof cause.errorCode === "string"
        ? cause.errorCode
        : undefined,
  };
}
