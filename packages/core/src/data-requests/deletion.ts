// Xóa tài khoản theo yêu cầu (U04, QT12, T-046): lý do từ chối dùng chung Web, Worker.

/** Trách nhiệm còn dở khiến yêu cầu xóa bị từ chối. */
export type AccountDeletionBlocker = "TEAM_LEADER" | "RESEARCH_LEAD";

export const ACCOUNT_DELETION_BLOCKERS: Readonly<
  Record<AccountDeletionBlocker, { readonly message: string; readonly hint: string }>
> = {
  TEAM_LEADER: {
    message: "Bạn đang là Trưởng nhóm của một đội còn thành viên khác.",
    hint: "Chuyển quyền Trưởng nhóm hoặc rút đội trước khi xóa tài khoản.",
  },
  RESEARCH_LEAD: {
    message: "Bạn đang là chủ nhiệm của một đề tài NCKH chưa đóng.",
    hint: "Chờ đề tài đóng rồi gửi lại yêu cầu xóa tài khoản.",
  },
};
