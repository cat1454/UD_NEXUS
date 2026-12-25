"use client";
// Gia hạn một lần 24 giờ cho vòng đã đóng nhận bài.
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";

export function RoundExtension({
  extensionCount,
  reason,
  saving,
  onReasonChange,
  onExtend,
}: {
  /** `undefined` khi chưa đọc được lượt gia hạn. */
  readonly extensionCount: number | undefined;
  readonly reason: string;
  readonly saving: boolean;
  readonly onReasonChange: (reason: string) => void;
  readonly onExtend: () => void;
}) {
  if (extensionCount === undefined) {
    return (
      <p className="mt-3 text-sm text-muted">
        Chưa đọc được lượt gia hạn của vòng này. Tải lại trang để gia hạn.
      </p>
    );
  }
  if (extensionCount > 0) {
    return <p className="mt-3 text-sm text-muted">Vòng này đã dùng lượt gia hạn.</p>;
  }
  return (
    <form
      className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        onExtend();
      }}
    >
      <TextField
        className="flex-1"
        label="Lý do gia hạn"
        maxLength={500}
        required
        value={reason}
        onChange={(event) => onReasonChange(event.target.value)}
        hint="Gia hạn một lần thêm 24 giờ; lý do được ghi nhận."
      />
      <Button type="submit" variant="secondary" loading={saving}>
        Gia hạn 24 giờ
      </Button>
    </form>
  );
}
