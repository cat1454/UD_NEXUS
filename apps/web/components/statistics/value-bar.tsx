/** Thanh ngang kèm số; thanh chỉ để nhìn nhanh nên ẩn với trình đọc màn hình. */
export function ValueBar({ share, label }: { readonly share: number; readonly label: string }) {
  return (
    <span className="flex min-w-32 items-center gap-3">
      <span aria-hidden="true" className="ui-bar-track h-2 flex-1 rounded-full bg-surface-sunken">
        <span
          className="ui-bar-fill block h-full rounded-full bg-primary"
          style={{ width: `${Math.min(1, Math.max(0, share)) * 100}%` }}
        />
      </span>
      <span className="min-w-14 text-right tabular-nums">{label}</span>
    </span>
  );
}
