// Kiểm cấu trúc HTML, thuộc tính ARIA, đồng hồ đếm ngược 4 trạng thái theo serverTime và quy tắc hộp thoại của T-038.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEADLINE_WARNING_SECONDS,
  computeRemainingPercent,
  computeRemainingSeconds,
  computeServerOffsetMs,
  describeCountdown,
} from "./countdown";
import { CountdownTimer } from "./countdown-timer";
import {
  ConfirmDialog,
  Dialog,
  assertActionSpecificConfirmLabel,
  isGenericConfirmLabel,
} from "./dialog";
import { ErrorAlert } from "./error-alert";
import { EmptyState, GatedContent, LoadingSkeleton, NotFoundState } from "./states";

const html = (node: React.ReactElement) => renderToStaticMarkup(node);

/** Rút văn bản nhìn thấy trên màn hình (loại bỏ mọi phần tử `.sr-only` và thẻ HTML). */
function visibleTextOf(markup: string): string {
  return markup
    .replace(/<span[^>]*class="[^"]*\bsr-only\b[^"]*"[^>]*>[\s\S]*?<\/span>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("ErrorAlert (lỗi kèm hướng dẫn)", () => {
  it("mặc định role=alert, hiển thị title, message, hint, correlationId và nút Thử lại", () => {
    const markup = html(
      <ErrorAlert
        title="Không tải được dữ liệu"
        message="Dịch vụ tạm thời bận."
        hint="Thử lại sau ít phút."
        correlationId="corr-12345678"
        onRetry={() => {}}
      />,
    );

    expect(markup).toContain('role="alert"');
    expect(markup).toContain("Không tải được dữ liệu");
    expect(markup).toContain("Dịch vụ tạm thời bận.");
    expect(markup).toContain("Thử lại sau ít phút.");
    expect(markup).toContain("Mã tham chiếu:");
    expect(markup).toContain("corr-12345678");
    expect(markup).toContain("Thử lại");
  });

  it("lỗi không chặn thao tác dùng role=status + aria-live=polite; bỏ qua hint/correlationId rỗng", () => {
    const markup = html(
      <ErrorAlert
        message="Chưa đồng bộ được bản nháp."
        hint=""
        correlationId="   "
        blocking={false}
      />,
    );

    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).not.toContain("Mã tham chiếu:");
  });
});

describe("LoadingSkeleton, EmptyState, NotFoundState, GatedContent", () => {
  it("LoadingSkeleton có role=status, aria-busy, nhãn sr-only và hoạt ảnh giới hạn < 5 giây", () => {
    const cardMarkup = html(<LoadingSkeleton variant="card" count={3} label="Đang tải cuộc thi" />);
    expect(cardMarkup).toContain('role="status"');
    expect(cardMarkup).toContain('aria-busy="true"');
    expect(cardMarkup).toContain('<span class="sr-only">Đang tải cuộc thi</span>');
    expect(cardMarkup).toContain("animate-[pulse_1.5s_ease-in-out_3]");
    expect(cardMarkup).toContain("motion-reduce:animate-none");

    const linesMarkup = html(<LoadingSkeleton variant="lines" count={2} />);
    expect(linesMarkup).toContain("w-2/3");

    const tableMarkup = html(<LoadingSkeleton variant="table" count={4} />);
    expect(tableMarkup).toContain("h-10");
  });

  it("EmptyState hiển thị tiêu đề, lý do và hành động tiếp theo", () => {
    const markup = html(
      <EmptyState
        title="Chưa có đội nào"
        description="Tạo đội mới để bắt đầu soạn bài."
        action={<button type="button">Tạo đội</button>}
      />,
    );
    expect(markup).toContain("Chưa có đội nào");
    expect(markup).toContain("Tạo đội mới để bắt đầu soạn bài.");
    expect(markup).toContain("Tạo đội");
  });

  it("NotFoundState dùng thông điệp chung cho cả 403/404 và có liên kết vùng bấm 44 px", () => {
    const markup = html(<NotFoundState />);
    expect(markup).toContain("Không tìm thấy nội dung");
    expect(markup).toContain("Nội dung không tồn tại hoặc bạn không thuộc phạm vi được xem.");
    expect(markup).toContain('href="/"');
    expect(markup).toContain("min-h-touch");
  });

  it("GatedContent có viền nét đứt và biểu tượng ổ khóa ẩn khỏi trình đọc màn hình", () => {
    const markup = html(
      <GatedContent title="Thông tin nội bộ" description="Cần đăng nhập để đọc toàn văn." />,
    );
    expect(markup).toContain("border-dashed");
    expect(markup).toContain("Thông tin nội bộ");
    expect(markup).toContain('aria-hidden="true"');
  });
});

describe("Dialog & ConfirmDialog", () => {
  it("open=false không kết xuất phần tử nào; open=true kết xuất dialog bo 12 px (rounded-lg) kèm aria-modal", () => {
    expect(
      html(
        <Dialog open={false} onClose={() => {}} title="Ẩn">
          Nội dung
        </Dialog>,
      ),
    ).toBe("");

    const markup = html(
      <Dialog open onClose={() => {}} title="Tạo lại mã mời" description="Mã cũ sẽ hết hiệu lực.">
        <p>Chi tiết</p>
      </Dialog>,
    );
    expect(markup).toContain("<dialog");
    expect(markup).toContain('aria-modal="true"');
    expect(markup).toContain("rounded-lg");
    expect(markup).toContain("shadow-lg");
    expect(markup).toContain("Tạo lại mã mời");
    expect(markup).toContain("Mã cũ sẽ hết hiệu lực.");
  });

  it.each(["OK", "Đồng ý", "Xác nhận", "Có", "Yes", "Tiếp tục", "Lưu", "   "])(
    "chặn nhãn xác nhận chung chung '%s' cho hộp thoại không thể hoàn tác",
    (vagueLabel) => {
      expect(isGenericConfirmLabel(vagueLabel)).toBe(true);
      expect(() => assertActionSpecificConfirmLabel(vagueLabel)).toThrow(/nêu rõ hậu quả/);
      expect(() =>
        html(
          <ConfirmDialog
            open
            irreversible
            onClose={() => {}}
            onConfirm={() => {}}
            title="Khóa bảng điểm?"
            description="Không thể sửa sau khi khóa."
            confirmLabel={vagueLabel}
          />,
        ),
      ).toThrow(/nêu rõ hậu quả/);
    },
  );

  it("chấp nhận nhãn rõ hậu quả cho ConfirmDialog irreversible, hiện huy hiệu cảnh báo ở tiêu đề và ưu tiên focus nút Hủy", () => {
    const markup = html(
      <ConfirmDialog
        open
        irreversible
        onClose={() => {}}
        onConfirm={() => {}}
        title="Khóa bảng điểm?"
        description={
          <>
            Sau khi khóa, <strong>không ai sửa được điểm</strong> của 32 thí sinh. Việc này không
            hoàn tác được.
          </>
        }
        confirmLabel="Khóa bảng điểm"
      />,
    );

    expect(markup).toContain("Khóa bảng điểm?");
    expect(markup).toContain('data-confirm-icon="alert"');
    expect(markup).toContain("<strong>không ai sửa được điểm</strong>");
    expect(markup).toContain("Khóa bảng điểm</button>");
    expect(markup).toContain('data-dialog-initial-focus=""');
    expect(markup).toContain("bg-danger");
  });

  it("vô hiệu hóa nút Hủy (aria-disabled=true kèm lý do Đang xử lý) khi ConfirmDialog đang loading", () => {
    const markup = html(
      <ConfirmDialog
        open
        irreversible
        loading
        onClose={() => {}}
        onConfirm={() => {}}
        title="Khóa bảng điểm?"
        description="Sau khi khóa sẽ không thể tự sửa điểm."
        confirmLabel="Khóa bảng điểm"
      />,
    );

    const cancelButtonMatch = /<button[^>]*>Hủy<\/button>/.exec(markup)?.[0];
    expect(cancelButtonMatch).toBeDefined();
    expect(cancelButtonMatch).toContain('aria-disabled="true"');
    expect(cancelButtonMatch).toContain('disabled=""');
    expect(markup).toContain("Đang xử lý");

    const confirmButtonMatch = /<button[^>]*>[\s\S]*?Khóa bảng điểm<\/button>/.exec(markup)?.[0];
    expect(confirmButtonMatch).toBeDefined();
    expect(confirmButtonMatch).toContain('aria-disabled="true"');
    expect(confirmButtonMatch).toContain('aria-busy="true"');
  });

  it("môi trường production chỉ ghi console.error thay vì ném lỗi làm gãy render", () => {
    vi.stubEnv("NODE_ENV", "production");
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() =>
      html(
        <ConfirmDialog
          open
          irreversible
          onClose={() => {}}
          onConfirm={() => {}}
          title="Khóa điểm?"
          description="Không thể sửa."
          confirmLabel="Đồng ý"
        />,
      ),
    ).not.toThrow();
    expect(errorSpy).toHaveBeenCalledOnce();
    expect(errorSpy.mock.calls[0]?.[0]).toMatch(/nêu rõ hậu quả/);
  });
});

describe("CountdownTimer & hàm thuần countdown (T-038)", () => {
  it("bù chính xác độ lệch đồng hồ máy khách dựa trên serverTime", () => {
    const serverMs = Date.parse("2026-12-12T12:00:00.000Z");
    // Máy khách chạy nhanh hơn máy chủ 15 phút:
    const skewedClientAtMount = Date.parse("2026-12-12T12:15:00.000Z");
    const deadlineMs = Date.parse("2026-12-12T12:05:00.000Z");

    const offset = computeServerOffsetMs(serverMs, skewedClientAtMount);
    expect(
      computeRemainingSeconds({
        deadlineMs,
        serverOffsetMs: offset,
        clientNowMs: skewedClientAtMount,
      }),
    ).toBe(300);

    // Sau 40 giây thực tế trôi qua trên máy khách -> còn đúng 260 giây
    expect(
      computeRemainingSeconds({
        deadlineMs,
        serverOffsetMs: offset,
        clientNowMs: skewedClientAtMount + 40_000,
      }),
    ).toBe(260);
  });

  it("phân tách 4 trạng thái normal / warning (< 72 giờ) / critical (60 giây cuối) / expired kèm các ô số", () => {
    const safe = describeCountdown(5 * 86_400 + 4 * 3600 + 12 * 60, { label: "Hạn đăng ký" });
    expect(safe.tone).toBe("normal");
    expect(safe.statusLabel).toBe("Còn xa");
    expect(safe.segments).toEqual([
      { value: "05", unit: "ngày" },
      { value: "04", unit: "giờ" },
      { value: "12", unit: "phút" },
    ]);
    expect(safe.visualText).toBe("Còn 5 ngày 04:12");
    expect(safe.spokenText).toBe("Hạn đăng ký: còn 5 ngày 4 giờ 12 phút");

    const at72h = describeCountdown(DEADLINE_WARNING_SECONDS);
    expect(at72h.tone).toBe("normal");

    const under72h = describeCountdown(2 * 86_400 + 5 * 3600 + 12 * 60, { label: "Hạn nộp bài" });
    expect(under72h.tone).toBe("warning");
    expect(under72h.statusLabel).toBe("Dưới 72 giờ");
    expect(under72h.segments).toEqual([
      { value: "02", unit: "ngày" },
      { value: "05", unit: "giờ" },
      { value: "12", unit: "phút" },
    ]);
    expect(under72h.spokenText).toBe("Hạn nộp bài: Cảnh báo sắp hết hạn, còn 2 ngày 5 giờ 12 phút");

    const sessionNormal = describeCountdown(75, { mode: "session", label: "Phiên thảo luận" });
    expect(sessionNormal.tone).toBe("normal");
    expect(sessionNormal.statusLabel).toBe("Đang diễn ra");
    expect(sessionNormal.segments).toEqual([
      { value: "01", unit: "phút" },
      { value: "15", unit: "giây" },
    ]);

    const sessionFinal60 = describeCountdown(45, { mode: "session", label: "Phiên thảo luận" });
    expect(sessionFinal60.tone).toBe("critical");
    expect(sessionFinal60.statusLabel).toBe("60 giây cuối");
    expect(sessionFinal60.segments).toEqual([{ value: "45", unit: "giây" }]);
    expect(sessionFinal60.spokenText).toBe("Phiên thảo luận: Cảnh báo sắp hết hạn, còn 45 giây");

    const expiredSession = describeCountdown(0, { mode: "session", label: "Phiên thảo luận" });
    expect(expiredSession.tone).toBe("expired");
    expect(expiredSession.statusLabel).toBe("Đã hết giờ");
    expect(expiredSession.segments).toEqual([]);
    expect(expiredSession.spokenText).toBe("Phiên thảo luận: Đã hết giờ");
  });

  it("chỉ đổi mốc aria-live=polite theo mỗi phút, 30 giây cuối, 10 giây cuối và hết giờ (không đổi từng giây)", () => {
    const keysBetween59And31 = new Set<string>();
    for (let s = 59; s >= 31; s -= 1) {
      keysBetween59And31.add(describeCountdown(s, { mode: "session" }).milestoneKey);
    }
    expect([...keysBetween59And31]).toEqual(["m:1"]);

    const keysBetween30And11 = new Set<string>();
    for (let s = 30; s >= 11; s -= 1) {
      keysBetween30And11.add(describeCountdown(s, { mode: "session" }).milestoneKey);
    }
    expect([...keysBetween30And11]).toEqual(["s:30"]);

    const keysBetween10And1 = new Set<string>();
    for (let s = 10; s >= 1; s -= 1) {
      keysBetween10And1.add(describeCountdown(s, { mode: "session" }).milestoneKey);
    }
    expect([...keysBetween10And1]).toEqual(["s:10"]);

    expect(describeCountdown(120, { mode: "session" }).milestoneKey).toBe("m:2");
    expect(describeCountdown(119, { mode: "session" }).milestoneKey).toBe("m:2");
    expect(describeCountdown(61, { mode: "session" }).milestoneKey).toBe("m:2");
    expect(describeCountdown(60, { mode: "session" }).milestoneKey).toBe("m:1");
    expect(describeCountdown(0, { mode: "session" }).milestoneKey).toBe("expired");
  });

  // Mô phỏng từng giây từ `start` về 0 và chỉ giữ chuỗi mà vùng aria-live="polite" thực sự phát
  // (giá trị đầu khi kết xuất không được đọc; chỉ khi chuỗi đổi mới được thông báo).
  function announcementsWhileCountingDown(start: number): string[] {
    const options = { mode: "session" as const, label: "Phiên thảo luận" };
    let previous = describeCountdown(start, options).milestoneAnnouncement;
    const announced: string[] = [];
    for (let s = start - 1; s >= 0; s -= 1) {
      const current = describeCountdown(s, options).milestoneAnnouncement;
      if (current !== previous) announced.push(current);
      previous = current;
    }
    return announced;
  }

  it("chạy trọn 75 giây về 0: chỉ phát 4 thông báo theo mốc 1 phút, 30 giây, 10 giây, hết giờ", () => {
    expect(announcementsWhileCountingDown(75)).toEqual([
      "Phiên thảo luận: Cảnh báo, còn 1 phút",
      "Phiên thảo luận: Cảnh báo, còn 30 giây cuối",
      "Phiên thảo luận: Cảnh báo, còn 10 giây cuối",
      "Phiên thảo luận: Đã hết giờ",
    ]);
  });

  it("chạy trọn 33 giây cuối về 0: chỉ phát 3 thông báo theo mốc 30 giây, 10 giây, hết giờ", () => {
    expect(announcementsWhileCountingDown(33)).toEqual([
      "Phiên thảo luận: Cảnh báo, còn 30 giây cuối",
      "Phiên thảo luận: Cảnh báo, còn 10 giây cuối",
      "Phiên thảo luận: Đã hết giờ",
    ]);
  });

  it("kết xuất 3 ô số ngày/giờ/phút nền vàng cam cho trạng thái dưới 72 giờ kèm role=timer và aria-live=polite", () => {
    expect(computeRemainingPercent(36 * 3600, 72 * 3600)).toBe(50);

    const markup = html(
      <CountdownTimer
        label="Hạn nộp bài"
        serverTime="2026-12-12T00:00:00.000Z"
        deadline="2026-12-14T05:12:00.000Z"
        totalDurationSeconds={7 * 86_400}
        tickIntervalMs={0}
      />,
    );

    expect(markup).toContain('role="timer"');
    expect(markup).toContain('data-tone="warning"');
    expect(markup).toContain("Dưới 72 giờ");
    expect(markup).toContain('data-countdown-segment="ngày"');
    expect(markup).toContain('data-countdown-segment="giờ"');
    expect(markup).toContain('data-countdown-segment="phút"');
    expect(markup).toContain(
      '<span class="sr-only">Hạn nộp bài: Cảnh báo sắp hết hạn, còn 2 ngày 5 giờ 12 phút</span>',
    );
    expect(markup).toContain('dateTime="2026-12-14T05:12:00.000Z"');
    expect(markup).toContain("bg-warning-subtle");
    expect(markup).toContain("bg-warning-strong");
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain('aria-atomic="true"');
    expect(markup).not.toContain("tabindex");
  });

  it("60 giây cuối hiển thị nền đỏ, vòng tiến độ co dần tắt hiệu ứng khi reduced-motion và hỗ trợ focusable", () => {
    const markup = html(
      <CountdownTimer
        mode="session"
        label="Phiên thảo luận"
        focusable
        serverTime="2026-12-12T13:00:00.000Z"
        deadline="2026-12-12T13:00:45.000Z"
        tickIntervalMs={0}
      />,
    );

    expect(markup).toContain('data-tone="critical"');
    expect(markup).toContain('role="timer" tabindex="0"');
    expect(markup).toContain("60 giây cuối");
    expect(markup).toContain("bg-danger-subtle");
    expect(markup).toContain('data-countdown-ring-progress=""');
    expect(markup).toContain("motion-reduce:transition-none");
    expect(markup).toContain(
      '<span class="sr-only">Phiên thảo luận: Cảnh báo sắp hết hạn, còn 45 giây</span>',
    );
  });

  it("thẻ đã hết hạn dùng nền chìm làm mờ, có badge Đã hết hạn và đặt nút hành động ngoài role=timer", () => {
    const markup = html(
      <CountdownTimer
        label="Cuộc thi tuần 7"
        serverTime="2026-12-12T10:00:00.000Z"
        deadline="2026-12-12T09:00:00.000Z"
        action={<button type="button">Xem kết quả</button>}
        tickIntervalMs={0}
      />,
    );

    expect(markup).toContain('data-tone="expired"');
    expect(markup).toContain("bg-surface-sunken");
    expect(markup).toContain("Đã hết hạn");
    expect(markup).toContain("Xem kết quả");
    expect(markup).toContain('<span class="sr-only">Cuộc thi tuần 7: Đã hết hạn</span>');
  });

  it("hiện chữ 'Còn' làm tiền tố thời gian trên màn hình ở mọi trạng thái còn thời gian và dùng huy hiệu rounded-sm không viền", () => {
    const normalMarkup = html(
      <CountdownTimer
        serverTime="2026-12-12T00:00:00.000Z"
        deadline="2026-12-17T04:12:00.000Z"
        statusLabel="Đang mở"
        tickIntervalMs={0}
      />,
    );
    expect(visibleTextOf(normalMarkup)).toContain("Còn 05 ngày 04 giờ 12 phút");

    const warningMarkup = html(
      <CountdownTimer
        serverTime="2026-12-12T00:00:00.000Z"
        deadline="2026-12-13T00:00:00.000Z"
        tickIntervalMs={0}
      />,
    );
    expect(visibleTextOf(warningMarkup)).toBe("Dưới 72 giờ Còn 01 ngày 00 giờ 00 phút");

    const sessionNormalMarkup = html(
      <CountdownTimer
        mode="session"
        serverTime="2026-12-12T13:00:00.000Z"
        deadline="2026-12-12T13:01:15.000Z"
        tickIntervalMs={0}
      />,
    );
    expect(visibleTextOf(sessionNormalMarkup)).toContain("Còn 01 phút 15 giây");

    const criticalNoActionMarkup = html(
      <CountdownTimer
        mode="session"
        serverTime="2026-12-12T13:00:00.000Z"
        deadline="2026-12-12T13:00:45.000Z"
        tickIntervalMs={0}
      />,
    );
    expect(visibleTextOf(criticalNoActionMarkup)).toBe("60 giây cuối Còn 45 giây");

    const criticalWithActionMarkup = html(
      <CountdownTimer
        mode="session"
        serverTime="2026-12-12T13:00:00.000Z"
        deadline="2026-12-12T13:00:45.000Z"
        action={<button type="button">Chạy lại 60 giây</button>}
        tickIntervalMs={0}
      />,
    );
    expect(visibleTextOf(criticalWithActionMarkup)).toBe(
      "60 giây cuối Còn 45 giây Chạy lại 60 giây",
    );

    const expiredMarkup = html(
      <CountdownTimer
        serverTime="2026-12-12T10:00:00.000Z"
        deadline="2026-12-12T09:00:00.000Z"
        tickIntervalMs={0}
      />,
    );
    expect(visibleTextOf(expiredMarkup)).not.toContain("Còn");

    for (const sample of [normalMarkup, warningMarkup, criticalNoActionMarkup, expiredMarkup]) {
      const badgeTag = /<span data-countdown-badge=""[^>]*>/.exec(sample)?.[0];
      expect(badgeTag).toBeDefined();
      expect(badgeTag).toContain("rounded-sm");
      expect(badgeTag).not.toContain("rounded-full");
      expect(badgeTag).not.toContain("border");
    }
  });
});
