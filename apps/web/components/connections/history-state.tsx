import { ErrorAlert } from "@/components/ui";

export interface ChannelHistory {
  readonly loaded: boolean;
  /** Lỗi của lần đọc lịch sử gần nhất; chuỗi rỗng khi đọc được. */
  readonly error: string;
}

/** Chữ thay cho "Chưa có tin nhắn nào" khi lịch sử chưa đọc được; `null` khi đã đọc xong. */
export function historyPlaceholder({ loaded, error }: ChannelHistory): string | null {
  if (loaded) return null;
  return error ? "Chưa đọc được tin nhắn cũ" : "Đang tải tin nhắn…";
}

/** Báo lỗi đọc lịch sử kèm nút đọc lại; tin đã có và ô soạn tin vẫn giữ nguyên. */
export function HistoryErrorAlert({
  error,
  onRetry,
}: {
  readonly error: string;
  readonly onRetry: () => void;
}) {
  if (!error) return null;
  return (
    <ErrorAlert
      message={`Không tải được tin nhắn. ${error}`}
      onRetry={onRetry}
      retryLabel="Tải lại tin nhắn"
      blocking={false}
    />
  );
}
