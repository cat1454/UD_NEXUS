import { Button } from "@/components/ui";

/** Mã từ chối bắt tay của Realtime, trùng `HANDSHAKE_ERROR.tooManyConnections`. */
export const TOO_MANY_CONNECTIONS = "TOO_MANY_CONNECTIONS";

interface ConnectionBannerProps {
  /** Tài khoản đã mở đủ số kết nối: Socket.IO không tự thử lại, người dùng phải đóng bớt tab. */
  readonly isRefused: boolean;
  readonly onRetry: () => void;
}

/** Dải báo phòng thảo luận đang mất kết nối. */
export function ConnectionBanner({ isRefused, onRetry }: ConnectionBannerProps) {
  return (
    <div
      role="status"
      className="ui-enter flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning-strong bg-warning-subtle px-4 py-3 text-sm text-text"
    >
      <p>
        <strong className="text-warning">
          {isRefused ? "Bạn đang mở quá nhiều tab." : "Mất kết nối, đang kết nối lại…"}
        </strong>{" "}
        {isRefused ? "Đóng bớt tab rồi bấm Kết nối lại." : "Phòng giữ chỗ cho bạn tối đa 60 giây."}
      </p>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        Kết nối lại
      </Button>
    </div>
  );
}
