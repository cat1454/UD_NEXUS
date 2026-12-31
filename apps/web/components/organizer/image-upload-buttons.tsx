"use client";
// Cặp nút tải và gỡ một ảnh, dùng cho logo đơn vị và ảnh đội đạt giải. Chọn ảnh xong là lưu luôn.
import { useRef, useState } from "react";

import { ActionError, Button, networkActionError, type ActionErrorValue } from "@/components/ui";
import { ApiClientError } from "@/lib/organizer/portal-client";
import { PhotoInputError } from "@/lib/uploads/shrink-photo";

function toActionError(cause: unknown, noun: string): ActionErrorValue {
  if (cause instanceof PhotoInputError) return { message: cause.message };
  if (cause instanceof ApiClientError) {
    return { message: cause.message, hint: cause.hint, errorCode: cause.code };
  }
  return networkActionError(cause) ?? { message: `Chưa lưu được ${noun}. Vui lòng thử lại.` };
}

export function ImageUploadButtons({
  noun,
  ownerName,
  hasImage,
  hint,
  onUpload,
  onRemove,
}: {
  /** "logo" hoặc "ảnh", ghép vào nhãn nút và thông báo. */
  readonly noun: string;
  /** Đọc kèm nhãn nút để phân biệt các hàng giống nhau. */
  readonly ownerName: string;
  readonly hasImage: boolean;
  readonly hint?: string;
  readonly onUpload: (file: File) => Promise<void>;
  readonly onRemove: () => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<"upload" | "remove" | null>(null);
  const [error, setError] = useState<ActionErrorValue | null>(null);
  const [status, setStatus] = useState("");

  async function run(kind: "upload" | "remove", save: () => Promise<void>) {
    setPending(kind);
    setError(null);
    setStatus("");
    try {
      await save();
      setStatus(kind === "upload" ? `Đã lưu ${noun}.` : `Đã gỡ ${noun}.`);
    } catch (cause) {
      setError(toActionError(cause, noun));
    } finally {
      setPending(null);
    }
  }

  const busyReason = `Đang lưu ${noun}`;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Xóa giá trị để chọn lại đúng tệp vừa hỏng vẫn phát sự kiện.
            event.target.value = "";
            if (file) void run("upload", () => onUpload(file));
          }}
        />
        <Button
          size="sm"
          variant="secondary"
          loading={pending === "upload"}
          disabledReason={pending === "remove" ? busyReason : undefined}
          onClick={() => inputRef.current?.click()}
        >
          {hasImage ? "Thay" : "Thêm"} {noun}
          <span className="sr-only"> {ownerName}</span>
        </Button>
        {hasImage && (
          <Button
            size="sm"
            variant="secondary"
            className="text-danger"
            loading={pending === "remove"}
            disabledReason={pending === "upload" ? busyReason : undefined}
            onClick={() => void run("remove", onRemove)}
          >
            Gỡ {noun}
            <span className="sr-only"> {ownerName}</span>
          </Button>
        )}
        {hint !== undefined && <span className="text-sm text-muted">{hint}</span>}
      </div>
      <p role="status" className="text-sm text-success empty:hidden">
        {status}
      </p>
      <ActionError error={error} />
    </div>
  );
}
