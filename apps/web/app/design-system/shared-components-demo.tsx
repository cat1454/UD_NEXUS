"use client";
// Khu vực tương tác mẫu cho component dùng chung của T-038 trên trang /design-system:
// thử nút Thử lại của ErrorAlert, mở/đóng Dialog & ConfirmDialog (kiểm khóa focus, Esc, trả focus),
// đồng hồ đếm ngược phiên 60 giây cuối có vòng tiến độ co dần và thẻ đã hết hạn có nút hành động tiếp theo.
import { useState } from "react";

import {
  Button,
  ConfirmDialog,
  CountdownTimer,
  Dialog,
  ErrorAlert,
  Icon,
  TextField,
} from "@/components/ui";

const DEMO_SERVER_TIME = "2026-12-12T13:00:00.000Z";
const DEMO_SESSION_60S_DEADLINE = "2026-12-12T13:01:00.000Z";
const SESSION_CRITICAL_SECONDS = 60;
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
  // Khởi tạo ở mốc 60 giây cuối cố định để SSR/hydrate khớp nhau và hiển thị ngay vòng tiến độ co dần;
  // các nút cho phép chạy lại 60 giây, thử nhanh 33 giây cuối hoặc thử chuyển trạng thái từ 75 giây.
  const [run, setRun] = useState({
    serverTime: DEMO_SERVER_TIME,
    deadline: DEMO_SESSION_60S_DEADLINE,
  });

  function restart(seconds: number) {
    const nowMs = Date.now();
    setRun({
      serverTime: new Date(nowMs).toISOString(),
      deadline: new Date(nowMs + seconds * 1000).toISOString(),
    });
  }

  return (
    <CountdownTimer
      mode="session"
      label="Phiên thảo luận"
      focusable
      serverTime={run.serverTime}
      deadline={run.deadline}
      totalDurationSeconds={FULL_RUN_SECONDS}
      action={
        <div className="flex flex-col items-start gap-1">
          <Button variant="secondary" onClick={() => restart(SESSION_CRITICAL_SECONDS)}>
            Chạy lại 60 giây
          </Button>
          <div className="flex flex-wrap items-center gap-1">
            <Button size="sm" variant="text" onClick={() => restart(LAST_SECONDS_RUN)}>
              Thử {LAST_SECONDS_RUN} giây cuối
            </Button>
            <Button size="sm" variant="text" onClick={() => restart(FULL_RUN_SECONDS)}>
              Thử từ {FULL_RUN_SECONDS} giây
            </Button>
          </div>
        </div>
      }
    />
  );
}

export function ExpiredContestCountdownDemo() {
  const [openedResult, setOpenedResult] = useState(false);

  return (
    <div className="flex flex-col gap-2">
      <CountdownTimer
        label="Cuộc thi tuần 7"
        serverTime="2026-12-12T10:00:00.000Z"
        deadline="2026-12-12T09:00:00.000Z"
        expiredDescription="Cổng nộp bài đã đóng. Bạn có thể tra cứu bảng xếp hạng và nhận xét công bố."
        tickIntervalMs={0}
        action={
          <Button variant="secondary" onClick={() => setOpenedResult(true)}>
            <span>Xem kết quả</span>
            <Icon name="arrow-right" />
          </Button>
        }
      />
      {openedResult && (
        <p role="status" aria-live="polite" className="px-1 text-sm text-muted">
          Đang mở kết quả công bố của Cuộc thi tuần 7.
        </p>
      )}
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
        <Button variant="secondary" onClick={() => setLockOpen(true)}>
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
          setLastAction("Đã khóa bảng điểm.");
          setLockOpen(false);
        }}
        irreversible
        title="Khóa bảng điểm?"
        description={
          <>
            Sau khi khóa,{" "}
            <strong className="font-semibold text-text">không ai sửa được điểm</strong> của 32 thí
            sinh. Việc này không hoàn tác được.
          </>
        }
        confirmLabel="Khóa bảng điểm"
      />
    </div>
  );
}
