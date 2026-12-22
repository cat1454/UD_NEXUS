// Xóa tài khoản theo yêu cầu (U04, QT12, T-046): lý do từ chối dùng chung Web, Worker.

/**
 * Trách nhiệm còn dở khiến yêu cầu xóa bị từ chối. Trưởng nhóm tự chuyển quyền được bằng API-27; chưa có API
 * chuyển chủ nhiệm đề tài nên lối đi duy nhất là Quản trị viên. Có API mới thì sửa câu gợi ý ở đây.
 */
export type AccountDeletionBlocker = "TEAM_LEADER" | "RESEARCH_LEAD";

export const ACCOUNT_DELETION_BLOCKERS: Readonly<
  Record<AccountDeletionBlocker, { readonly message: string; readonly hint: string }>
> = {
  TEAM_LEADER: {
    message: "Bạn đang là Trưởng nhóm của một đội còn thành viên khác.",
    hint: "Chuyển quyền Trưởng nhóm cho thành viên khác rồi gửi lại yêu cầu. Nếu chưa chuyển được, liên hệ Quản trị viên Đại học Đà Nẵng để được hỗ trợ.",
  },
  RESEARCH_LEAD: {
    message: "Bạn đang là chủ nhiệm của một đề tài NCKH chưa đóng.",
    hint: "Liên hệ Quản trị viên Đại học Đà Nẵng để bàn giao đề tài, rồi gửi lại yêu cầu xóa tài khoản.",
  },
};
