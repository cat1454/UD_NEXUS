import { Button } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";

export interface PageErrorProps {
  readonly error: unknown;
  readonly onRetry: () => void;
}

/** Mã Next gắn cho lỗi phía máy chủ, trùng mã trong log. Lỗi ở trình duyệt không có mã này. */
export function readErrorDigest(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("digest" in error)) return null;
  return typeof error.digest === "string" && error.digest !== "" ? error.digest : null;
}

/** Thông báo khi trang không hiện được. Không in nội dung lỗi vì có thể chứa chi tiết kỹ thuật. */
export function PageError({ error, onRetry }: PageErrorProps) {
  const digest = readErrorDigest(error);
  return (
    <section
      role="alert"
      className="mx-auto flex max-w-xl flex-col items-center py-6 text-center md:py-12"
    >
      <h1 className="text-2xl md:text-3xl">Trang này đang gặp lỗi</h1>
      <p className="mt-3 text-pretty text-muted">
        Bạn bấm Thử lại để tải lại trang. Nếu vẫn lỗi, hãy quay lại sau ít phút.
      </p>
      {digest !== null && (
        <p className="mt-2 text-sm text-muted">
          Mã lỗi khi cần báo hỗ trợ: <span className="font-mono text-text">{digest}</span>
        </p>
      )}
      <div className="mt-6 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
        <Button onClick={onRetry}>Thử lại</Button>
        {/* Thẻ a thường: tải lại toàn bộ trang để thoát khỏi trạng thái đang lỗi. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className={actionStyles("secondary")} href="/">
          Về trang chủ
        </a>
      </div>
    </section>
  );
}
