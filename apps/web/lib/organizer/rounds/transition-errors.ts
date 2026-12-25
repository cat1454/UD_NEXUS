// Vì sao chưa chuyển được trạng thái vòng (API-87): mỗi nguyên nhân có câu riêng nói rõ việc cần làm, thay
// cho câu chung "tải lại dữ liệu" vốn không giúp được Ban tổ chức.
import { ApiError } from "@ud-nexus/core";

const BLOCKS = {
  COMPETITION_NOT_PUBLISHED: {
    message: "Cuộc thi chưa phát hành hoặc đã qua giai đoạn nhận bài.",
    hint: "Phát hành cuộc thi trước khi mở vòng.",
  },
  ROUND_NOT_STARTED: {
    message: "Chưa tới giờ mở vòng.",
    hint: "Chờ tới giờ mở đã đặt cho vòng này rồi thử lại.",
  },
  PREVIOUS_ROUND_NOT_DONE: {
    message: "Vòng trước chưa kết thúc hoặc chưa công bố kết quả.",
    hint: "Công bố kết quả và kết thúc vòng trước, rồi mở vòng này.",
  },
  NO_ADVANCED_TEAM: {
    message: "Vòng trước không có đội nào được vào vòng này.",
    hint: "Kiểm tra lại danh sách đội đi tiếp trong kết quả vòng trước.",
  },
  DEADLINE_NOT_REACHED: {
    message: "Chưa tới hạn nộp bài nên chưa đóng nhận bài được.",
    hint: "Chờ hết hạn nộp của vòng rồi đóng nhận bài.",
  },
  COMPETITION_NOT_JUDGEABLE: {
    message: "Cuộc thi không ở giai đoạn có thể chấm bài.",
    hint: "Kiểm tra trạng thái cuộc thi ở đầu trang.",
  },
  LINKS_NOT_READY: {
    message: "Còn bài có liên kết đang chờ kiểm tra hoặc chưa mở công khai.",
    hint: "Chờ hệ thống kiểm tra xong, hoặc chờ đội sửa liên kết trong thời hạn rồi thử lại.",
  },
  FILES_NOT_READY: {
    message: "Còn bài có tệp chưa kiểm tra xong.",
    hint: "Chờ vài phút để hệ thống kiểm tra tệp rồi thử lại.",
  },
  SUBMISSION_INCOMPLETE: {
    message: "Còn bài thiếu phiên bản nộp chính thức.",
    hint: "Mở mục Theo dõi đội để xem bài bị thiếu, rồi báo quản trị viên hệ thống.",
  },
  PREVIOUS_ROUNDS_UNPUBLISHED: {
    message: "Còn vòng trước chưa kết thúc hoặc chưa công bố kết quả.",
    hint: "Công bố kết quả và kết thúc các vòng trước, rồi chấm vòng cuối.",
  },
  RESULTS_NOT_PUBLISHED: {
    message: "Chưa công bố kết quả nên chưa kết thúc vòng được.",
    hint: "Mở Kết quả vòng để công bố, rồi quay lại kết thúc vòng.",
  },
} as const;

export type RoundBlockReason = keyof typeof BLOCKS;

export function roundBlockedError(reason: RoundBlockReason): ApiError {
  return new ApiError("CONFLICT", { ...BLOCKS[reason], details: { reason } });
}
