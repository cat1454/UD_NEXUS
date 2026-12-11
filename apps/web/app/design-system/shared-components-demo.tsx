"use client";
// Khu vực tương tác mẫu cho component dùng chung của T-038 trên trang /design-system:
// thử nút Thử lại của ErrorAlert, mở/đóng Dialog & ConfirmDialog (kiểm khóa focus, Esc, trả focus)
// và đồng hồ đếm ngược phiên đang chạy qua mốc 30 giây cuối.
import { useState } from "react";

import {
  Button,
  ConfirmDialog,
  CountdownTimer,
  Dialog,
  ErrorAlert,
  TextField,
} from "@/components/ui";

const DEMO_SERVER_TIME = "2026-12-12T13:00:00.000Z";
const DEMO_SESSION_DEADLINE = "2026-12-12T13:01:15.000Z";
const FULL_RUN_SECONDS = 75;
const LAST_SECONDS_RUN = 33;

export function ErrorAlertDemo() {
  const [retryCount, setRetryCount] = useState(0);

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <ErrorAlert
        title="Không tải được danh sách đội dự thi"
        message="Dịch vụ chưa sẵn sàng (CSDL, Redis hoặc hàng đợi không khả dụng)."
        hint="Thử lại sau ít phút. Nếu lỗi lặp lại, hãy gửi mã tham chiếu cho Ban Tổ Chức."
        correlationId="0b7c1f7e-3c55-4d0e-9f53-6a4c0e2f9d11"
        onRetry={() => setRetryCount((count) => count + 1)}
      />
      {retryCount > 0 && (
        <p role="status" aria-live="polite" className="text-sm text-muted">
          Đã gửi yêu cầu thử lại lần thứ {retryCount}.
        </p>
      )}
    </div>
  );
}

export function LiveSessionCountdownDemo() {
  // Lần kết xuất đầu dùng mốc cố định (75 giây) để SSR và hydrate khớp nhau; bấm nút sẽ chạy lại
  // từ giờ hiện tại để người kiểm tra kịp bật trình đọc màn hình và nghe các mốc thông báo.
  const [run, setRun] = useState({ serverTime: DEMO_SERVER_TIME, deadline: DEMO_SESSION_DEADLINE });

  function restart(seconds: number) {
    const nowMs = Date.now();
    setRun({
      serverTime: new Date(nowMs).toISOString(),
      deadline: new Date(nowMs + seconds * 1000).toISOString(),
    });
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <CountdownTimer
        mode="session"
        label="Phiên thảo luận"
        showLabel
        focusable
        serverTime={run.serverTime}
        deadline={run.deadline}
        totalDurationSeconds={FULL_RUN_SECONDS}
      />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => restart(FULL_RUN_SECONDS)}>
          Chạy lại từ {FULL_RUN_SECONDS} giây
        </Button>
        <Button size="sm" variant="secondary" onClick={() => restart(LAST_SECONDS_RUN)}>
          Chạy thử {LAST_SECONDS_RUN} giây cuối
        </Button>
      </div>
      <p className="text-sm text-muted">
        Trình đọc màn hình tự thông báo khi còn 1 phút, 30 giây, 10 giây và khi hết giờ (không đọc
        từng giây). Nhấn Tab tới đồng hồ để nghe thời gian còn lại bất kỳ lúc nào.
      </p>
    </div>
  );
}

export function DialogDemo() {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [lockOpen, setLockOpen] = useState(false);
  const [lastAction, setLastAction] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={() => setInviteOpen(true)}>
          Mở hộp thoại ghi chú đội
        </Button>
        <Button variant="danger" onClick={() => setLockOpen(true)}>
          Mở hộp thoại khóa bảng điểm
        </Button>
      </div>

      {lastAction !== null && (
        <p role="status" aria-live="polite" className="text-sm text-muted">
          {lastAction}
        </p>
      )}

      <Dialog
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Cập nhật ghi chú tuyển thành viên"
        description="Phím Tab chỉ di chuyển giữa các điều khiển trong hộp thoại; nhấn Esc để đóng và trả focus về nút mở."
        footer={
          <>
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>
              Hủy
            </Button>
            <Button
              onClick={() => {
                setLastAction("Đã lưu ghi chú tuyển thành viên.");
                setInviteOpen(false);
              }}
            >
              Lưu ghi chú
            </Button>
          </>
        }
      >
        <TextField
          label="Mảng chuyên môn đang tìm"
          name="neededNote"
          defaultValue="Phân tích kinh doanh & tài chính"
        />
      </Dialog>

      <ConfirmDialog
        open={lockOpen}
        onClose={() => setLockOpen(false)}
        onConfirm={() => {
          setLastAction("Đã khóa bảng điểm vòng 1.");
          setLockOpen(false);
        }}
        irreversible
        title="Khóa bảng điểm vòng 1?"
        description="Sau khi khóa, bạn không thể tự chỉnh sửa điểm số hoặc nhận xét nếu không đề nghị Ban Tổ Chức mở khóa kèm lý do."
        confirmLabel="Khóa bảng điểm vòng 1"
      />
    </div>
  );
}
