// Chọn MỘT dải trạng thái cho bản đăng ký Phiên ghép đội theo mức ưu tiên:
// đã ghép phòng > đang ghép > tạm hoãn / chưa ghép được > đã xác nhận > nháp. Cờ ưu tiên phiên sau được
// gộp vào câu của dải, không tách thành khung riêng.
import { DROP_STATEMENT_MAX, DROP_STATEMENT_MIN, type DraftEvaluation } from "./registration-model";

export type RegistrationBannerKind =
  "matched" | "matching" | "postponed" | "unmatched" | "confirmed" | "draft";

export type RegistrationBannerTone = "success" | "info" | "warning" | "danger" | "muted";

export interface RegistrationBanner {
  readonly kind: RegistrationBannerKind;
  readonly tone: RegistrationBannerTone;
  readonly title: string;
  readonly body: string;
}

export interface RegistrationBannerInput {
  readonly status: string;
  readonly roomId: string | null;
  readonly hasRegistration: boolean;
  readonly confirmedAtText: string | null;
  readonly priorityNextSession: boolean;
  readonly unmatched: boolean;
  /** Giờ hết hạn xác nhận dạng HH:mm. */
  readonly confirmByText: string;
  readonly registrationOpen: boolean;
}

export function pickRegistrationBanner(input: RegistrationBannerInput): RegistrationBanner | null {
  if (input.roomId) {
    return {
      kind: "matched",
      tone: "success",
      title: "Đã ghép phòng",
      body: "Đang đưa bạn vào phòng thảo luận 8 phút. Nếu chưa tự chuyển, bấm nút bên dưới.",
    };
  }
  if (input.status === "MATCHING" && input.hasRegistration) {
    return {
      kind: "matching",
      tone: "info",
      title: "Đang ghép phòng…",
      body: "Thường mất dưới 30 giây. Giữ nguyên màn hình, bạn sẽ được đưa vào phòng tự động.",
    };
  }
  if (input.status === "POSTPONED") {
    return {
      kind: "postponed",
      tone: "warning",
      title: "Phiên tạm hoãn vì chưa đủ người để ghép",
      body: input.priorityNextSession
        ? "Bạn được ưu tiên ghép ở phiên tiếp theo."
        : "Bạn có thể đăng ký phiên kế tiếp của cuộc thi.",
    };
  }
  if (input.unmatched) {
    return {
      kind: "unmatched",
      tone: "muted",
      title: "Lần này chưa ghép được phòng",
      body: input.priorityNextSession
        ? "Bạn được ưu tiên ở đợt bổ sung hoặc phiên kế tiếp."
        : "Hãy quay lại phiên kế tiếp để tiếp tục ghép đội.",
    };
  }
  const priority = input.priorityNextSession ? " Bạn đang được ưu tiên ghép ở phiên này." : "";
  if (input.confirmedAtText && input.registrationOpen) {
    return {
      kind: "confirmed",
      tone: "success",
      title: `Đã xác nhận lúc ${input.confirmedAtText}`,
      body: `Hệ thống mở phòng ngay khi hết 2 phút đầu (${input.confirmByText}).${priority}`,
    };
  }
  if (input.hasRegistration && input.registrationOpen) {
    return {
      kind: "draft",
      tone: "info",
      title: "Bạn đã lưu nháp",
      body: `Bấm Xác nhận tham gia trước ${input.confirmByText} để được ghép phòng.${priority}`,
    };
  }
  return null;
}

export type StepState = "done" | "current" | "upcoming";

export interface RegistrationStep {
  readonly key: "role" | "statement" | "confirm";
  readonly label: string;
  readonly state: StepState;
}

/** Ba bước Tư cách → Nhận định → Xác nhận; bước hiện tại là bước đầu tiên chưa xong. */
export function registrationSteps(input: {
  readonly hasRegistration: boolean;
  readonly statementStarted: boolean;
  readonly statementReady: boolean;
  readonly confirmed: boolean;
}): RegistrationStep[] {
  const done = [
    input.hasRegistration || input.statementStarted || input.confirmed,
    input.statementReady || input.confirmed,
    input.confirmed,
  ];
  const currentIndex = done.findIndex((value) => !value);
  const labels = [
    { key: "role", label: "Tư cách" },
    { key: "statement", label: "Nhận định" },
    { key: "confirm", label: "Xác nhận" },
  ] as const;
  return labels.map((item, index) => ({
    ...item,
    state: done[index] ? "done" : index === currentIndex ? "current" : "upcoming",
  }));
}

/** Bộ đếm "128/250 · tối thiểu 40". */
export function statementCounterText(count: number): string {
  return `${count}/${DROP_STATEMENT_MAX} · tối thiểu ${DROP_STATEMENT_MIN}`;
}

/** Nhận định đủ độ dài và qua bộ lọc sơ bộ. */
export function isStatementReady(evaluation: DraftEvaluation): boolean {
  return (
    evaluation.reasons.length === 0 && !evaluation.tooLong && evaluation.count >= DROP_STATEMENT_MIN
  );
}
