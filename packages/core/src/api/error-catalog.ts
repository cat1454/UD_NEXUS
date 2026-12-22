// Danh mục mã lỗi REST dùng chung cho Web, Realtime và Worker.
// Nguồn chuẩn: Tab 2 "Mã lỗi nghiệp vụ" (docs/design/data/api.json). Thông điệp và gợi ý ở đây
// phải khớp thiết kế; `errors.test.ts` so khớp từng mã. Khi thiết kế thêm hoặc đổi mã, sửa cả hai nơi.
// Mã nào thiết kế chưa ghi "Gợi ý" thì hint được bổ sung tại đây (T-012) để mọi lỗi đều có hướng dẫn.
// Hint viết hoa chữ đầu vì giao diện hiển thị riêng; tên trường trong details (vd. retryAfterSeconds)
// được ApiError thay bằng giá trị thật khi có.

export interface ErrorCatalogEntry {
  readonly status: number;
  readonly message: string;
  readonly hint: string;
}

export const ERROR_CATALOG = {
  COMMENT_TAG_REQUIRED: {
    status: 400,
    message: "Bình luận phải gắn một trong 4 nhãn định hướng phản biện.",
    hint: "Chọn nhãn trước khi gửi.",
  },
  CONTENT_FILTERED: {
    status: 400,
    message: "Nội dung chứa số điện thoại, liên kết cá nhân hoặc ngôn từ không phù hợp.",
    hint: "Xóa phần bị đánh dấu rồi gửi lại.",
  },
  EMAIL_NOT_VERIFIED_BY_PROVIDER: {
    status: 400,
    message: "Nhà cung cấp chưa xác minh thư điện tử này.",
    hint: "Xác minh email trong tài khoản Google rồi thử lại.",
  },
  PAYLOAD_TOO_LARGE: {
    status: 413,
    message: "Nội dung yêu cầu vượt giới hạn.",
    hint: "Giảm dung lượng dữ liệu rồi thử lại.",
  },
  FILE_TOO_LARGE: {
    status: 400,
    message: "Tệp vượt 20 MB hoặc bài nộp đã đủ 5 tệp.",
    hint: "Nén tệp hoặc xóa bớt tệp cũ.",
  },
  INVALID_FILE_TYPE: {
    status: 400,
    message: "Tệp không đúng định dạng cho phép (nội dung thật không khớp đuôi tệp).",
    hint: "Chỉ tải PDF, PPTX, PNG, JPG.",
  },
  LINK_DOMAIN_NOT_ALLOWED: {
    status: 400,
    message: "Tên miền không thuộc danh sách cho phép hoặc chuyển hướng ra ngoài danh sách.",
    hint: "Dùng Google Drive/Docs, Figma, GitHub.",
  },
  OIDC_STATE_MISMATCH: {
    status: 400,
    message: "Phiên đăng nhập không khớp hoặc đã quá hạn.",
    hint: "Bấm Đăng nhập lại từ đầu.",
  },
  OTP_INVALID_OR_EXPIRED: {
    status: 400,
    message: "Mã OTP 6 số không đúng hoặc đã hết hạn (10 phút).",
    hint: "Kiểm tra lại mã hoặc yêu cầu gửi mã mới.",
  },
  OTP_MAX_ATTEMPTS: {
    status: 400,
    message: "Bạn đã nhập sai mã OTP quá 5 lần nên mã đã bị hủy.",
    hint: "Yêu cầu gửi mã OTP mới.",
  },
  SCHOOL_EMAIL_DOMAIN_NOT_ALLOWED: {
    status: 400,
    message: "Tên miền thư điện tử chưa thuộc danh sách chính thức của các trường Đại học Đà Nẵng.",
    hint: "Kiểm tra lại đuôi email trường hoặc chuyển sang khai báo Trường + MSSV.",
  },
  VALIDATION_ERROR: {
    status: 400,
    message: "Dữ liệu gửi lên không hợp lệ.",
    hint: "Xem danh sách trường lỗi trong details và sửa lại.",
  },
  UNAUTHENTICATED: {
    status: 401,
    message: "Bạn chưa đăng nhập hoặc phiên đã hết hạn.",
    hint: "Đăng nhập lại.",
  },
  ACCOUNT_SUSPENDED: {
    status: 403,
    message: "Tài khoản đang bị khóa.",
    hint: "Gửi khiếu nại nếu bạn cho rằng quyết định chưa đúng.",
  },
  ANON_RESTRICTED: {
    status: 403,
    message: "Tài khoản đang bị hạn chế tính năng ẩn danh 7 ngày.",
    hint: "Xem thời điểm hết hạn trong thông báo chế tài.",
  },
  CONSENT_REQUIRED: {
    status: 403,
    message: "Cần đồng ý điều khoản xử lý dữ liệu cá nhân cho mục đích này.",
    hint: "Mở màn hình chấp thuận và xác nhận.",
  },
  CSRF_INVALID: {
    status: 403,
    message: "Thiếu hoặc sai mã chống giả mạo yêu cầu.",
    hint: "Tải lại trang rồi thử lại.",
  },
  FORBIDDEN: {
    status: 403,
    message: "Bạn không có quyền thực hiện thao tác này.",
    hint: "Kiểm tra lại vai trò của bạn hoặc liên hệ BTC/Quản trị viên nếu cần cấp quyền.",
  },
  NOT_TEAM_LEADER: {
    status: 403,
    message: "Chỉ Trưởng nhóm được thực hiện thao tác này.",
    hint: "Nhờ Trưởng nhóm thực hiện hoặc chuyển quyền Trưởng nhóm cho bạn.",
  },
  STUDENT_IDENTITY_REQUIRED: {
    status: 403,
    message: "Tài khoản email cá nhân phải khai báo Trường thành viên và Mã số sinh viên trước.",
    hint: "Cập nhật trong Hồ sơ.",
  },
  UNIT_NOT_APPROVED: {
    status: 403,
    message: "Đơn vị tổ chức chưa được Quản trị viên Đại học Đà Nẵng phê duyệt.",
    hint: "Hoàn thiện hồ sơ đơn vị và chờ duyệt.",
  },
  NOT_FOUND: {
    status: 404,
    message: "Không tìm thấy tài nguyên hoặc bạn không thuộc phạm vi được xem.",
    hint: "Kiểm tra lại đường dẫn hoặc quay về trang danh sách.",
  },
  RESULTS_NOT_PUBLISHED: {
    status: 404,
    message: "Kết quả chưa được công bố.",
    hint: "Chờ BTC công bố kết quả; nếu đã hẹn giờ, xem thời điểm công bố trong details.",
  },
  ALIAS_BLOCKED: {
    status: 409,
    message: "Không thể tương tác vì một trong hai bên đã chặn bí danh.",
    hint: "Bỏ chặn bí danh nếu bạn là người đã chặn.",
  },
  ALREADY_IN_TEAM: {
    status: 409,
    message: "Bạn đã thuộc một đội của cuộc thi này.",
    hint: "Rời đội cũ trước khi gia nhập đội khác.",
  },
  APPEAL_ALREADY_SUBMITTED: {
    status: 409,
    message: "Mỗi quyết định chế tài chỉ được khiếu nại một lần.",
    hint: "Theo dõi kết quả khiếu nại trong trung tâm thông báo.",
  },
  CHOICE_WINDOW_CLOSED: {
    status: 409,
    message: "Đã hết thời gian lựa chọn cuối phiên hoặc cuối kênh.",
    hint: "Xem kết quả hiện tại của phiên hoặc kênh.",
  },
  COI_CONFLICT: {
    status: 409,
    message: "Giám khảo có xung đột lợi ích hoặc từng cố vấn đội này nên không được chấm.",
    hint: "BTC phân công giám khảo khác.",
  },
  CONFLICT: {
    status: 409,
    message: "Trạng thái hiện tại không cho phép thao tác này.",
    hint: "Tải lại dữ liệu.",
  },
  CONNECTION_LIMIT_REACHED: {
    status: 409,
    message: "Bài đăng đã có tối đa 5 kênh đang mở.",
    hint: "Chờ một kênh đóng rồi gửi lại yêu cầu.",
  },
  CONNECTION_NOT_OPEN: {
    status: 409,
    message:
      "Kênh trao đổi chưa mở, đã hết hạn hoặc đã đóng. Mở yêu cầu Kết nối mới nếu cả hai vẫn muốn trao đổi.",
    hint: "Tải lại danh sách kênh để xem trạng thái mới nhất.",
  },
  CONNECTION_REQUEST_EXISTS: {
    status: 409,
    message: "Đã có yêu cầu hoặc kênh kết nối giữa bạn và người này trên bài đăng.",
    hint: "Mở kênh hoặc yêu cầu đang có thay vì tạo mới.",
  },
  DATA_REQUEST_PENDING: {
    status: 409,
    message: "Đã có yêu cầu dữ liệu cùng loại đang xử lý.",
    hint: "Chờ yêu cầu hiện tại xử lý xong.",
  },
  DEADLINE_PASSED: {
    status: 409,
    message: "Đã quá hạn chót theo giờ máy chủ.",
    hint: "Liên hệ BTC nếu cần xem xét gia hạn.",
  },
  DOMAIN_EXISTS: {
    status: 409,
    message: "Tên miền đã có trong danh sách.",
    hint: "Sửa tên miền hiện có thay vì thêm mới.",
  },
  DROP_REGISTRATION_CLOSED: {
    status: 409,
    message: "Phiên ghép đội đã đóng nhận đăng ký hoặc chỉnh sửa.",
    hint: "Đăng ký Phiên ghép đội lần sau.",
  },
  EXTENSION_ALREADY_USED: {
    status: 409,
    message: "Vòng thi đã dùng hết số lần gia hạn 24 giờ cho phép.",
    hint: "Liên hệ Quản trị viên nếu cần xử lý ngoại lệ.",
  },
  INTER_SCHOOL_REQUIRED: {
    status: 409,
    message: "Đội chưa đáp ứng điều kiện quy mô hoặc liên trường (QT3).",
    hint: "Mời thêm thành viên từ trường khác.",
  },
  INVITATION_INVALID: {
    status: 409,
    message: "Lời mời không còn hiệu lực (đã dùng, hết hạn hoặc bị thu hồi).",
    hint: "Đề nghị BTC gửi lời mời mới.",
  },
  INVITE_CODE_EXPIRED: {
    status: 409,
    message: "Mã mời hoặc đường dẫn mời đã hết hạn hoặc bị thay.",
    hint: "Xin Trưởng nhóm mã mới.",
  },
  INVITE_CODE_INVALID: {
    status: 409,
    message: "Mã mời không đúng.",
    hint: "Kiểm tra lại 6 ký tự dạng XXX-XXX.",
  },
  LINK_FIX_WINDOW_CLOSED: {
    status: 409,
    message: "Đã hết 24 giờ được phép sửa đường dẫn.",
    hint: "Liên hệ BTC nếu đường dẫn vẫn chưa truy cập được.",
  },
  LINK_NOT_PUBLIC: {
    status: 409,
    message: "Đường dẫn chưa ở chế độ công khai hoặc yêu cầu đăng nhập.",
    hint: "Bật 'Bất kỳ ai có đường liên kết đều xem được' rồi kiểm tra lại.",
  },
  MENTOR_QUOTA_EXCEEDED: {
    status: 409,
    message: "Đội đã dùng hết số buổi cố vấn của vòng này.",
    hint: "Chờ vòng tiếp theo hoặc liên hệ BTC.",
  },
  MIN_JUDGES_REQUIRED: {
    status: 409,
    message: "Mỗi bài dự thi cần tối thiểu 2 giám khảo hợp lệ.",
    hint: "Phân công thêm giám khảo không có xung đột lợi ích.",
  },
  PREFLIGHT_FAILED: {
    status: 409,
    message: "Bài nộp chưa qua danh sách kiểm tra tiền nộp.",
    hint: "Xem từng mục chưa đạt trong details.",
  },
  REPORT_DUPLICATE: {
    status: 409,
    message: "Bạn đã báo cáo nội dung này.",
    hint: "Theo dõi trạng thái báo cáo trong trung tâm thông báo.",
  },
  RESOURCE_IN_USE: {
    status: 409,
    message: "Không thể xóa vì còn đội thi, bài dự thi hoặc điểm liên kết (QT12).",
    hint: "Lưu trữ thay vì xóa.",
  },
  RESULTS_ALREADY_PUBLISHED: {
    status: 409,
    message: "Kết quả vòng thi đã được công bố.",
    hint: "Tải lại trang để xem kết quả đã công bố.",
  },
  ROUND_NOT_OPEN: {
    status: 409,
    message: "Vòng thi chưa mở hoặc đã đóng.",
    hint: "Xem lịch vòng thi trên trang chi tiết cuộc thi.",
  },
  SCHOOL_EMAIL_TAKEN: {
    status: 409,
    message: "Email trường này đã được dùng để xác minh cho một tài khoản khác.",
    hint: "Đăng nhập bằng tài khoản Google đã liên kết trước đó hoặc liên hệ BTC.",
  },
  SCORE_LOCKED: {
    status: 409,
    message: "Bảng điểm đã khóa.",
    hint: "Đề nghị BTC mở khóa kèm lý do.",
  },
  SCORES_NOT_FINALIZED: {
    status: 409,
    message: "Điểm của vòng chưa chốt nên chưa thể công bố kết quả.",
    hint: "Khóa lại các bảng điểm đã mở, lưu lại Kết quả Dự thảo rồi công bố hoặc hẹn giờ lại.",
  },
  SCORING_INCOMPLETE: {
    status: 409,
    message: "Còn bảng điểm chưa khóa nên chưa thể tổng hợp kết quả.",
    hint: "Xem danh sách bảng điểm chưa khóa và nhắc giám khảo hoàn tất.",
  },
  SLOT_HAS_BOOKING: {
    status: 409,
    message: "Khung giờ đã có đội đăng ký nên không thể xóa.",
    hint: "Liên hệ đội đã đăng ký để đổi khung giờ trước khi xóa.",
  },
  TEAM_FULL: {
    status: 409,
    message: "Đội đã đủ số thành viên tối đa của cuộc thi.",
    hint: "Liên hệ đội khác hoặc tạo đội mới.",
  },
  TEAM_NOT_RECRUITING: {
    status: 409,
    message: "Chỉ đội đang tìm thêm thành viên và còn chỗ mới đăng ký phòng Đội–ứng viên.",
    hint: "Bật trạng thái tìm thành viên và kiểm tra số chỗ còn trống của đội.",
  },
  VERSION_LIMIT_REACHED: {
    status: 409,
    message: "Hồ sơ đã đạt giới hạn phiên bản.",
    hint: "Giữ bản cục bộ để tránh mất nội dung.",
  },
  VERSION_CONFLICT: {
    status: 409,
    message: "Dữ liệu đã được người khác cập nhật.",
    hint: "Tải phiên bản mới nhất; bản của bạn đã được lưu thành phiên bản khôi phục.",
  },
  STATEMENT_REJECTED: {
    status: 422,
    message:
      "Nhận định chưa qua Cổng lọc (quá ngắn, trùng lặp, chép đề bài hoặc chứa thông tin định danh).",
    hint: "Sửa theo lý do trong details trước khi phiên bắt đầu.",
  },
  FIELD_LOCKED: {
    status: 423,
    message: "Trường này đang được thành viên khác chỉnh sửa.",
    hint: "Chờ khóa tự giải phóng (tối đa 60 giây).",
  },
  RATE_LIMITED: {
    status: 429,
    message: "Thao tác quá nhanh.",
    hint: "Thử lại sau retryAfterSeconds giây.",
  },
  INTERNAL_ERROR: {
    status: 500,
    message: "Lỗi hệ thống.",
    hint: "Thử lại; nếu lặp lại hãy gửi correlationId cho BTC.",
  },
  SERVICE_NOT_READY: {
    status: 503,
    message: "Dịch vụ chưa sẵn sàng (CSDL, Redis hoặc hàng đợi không khả dụng).",
    hint: "Thử lại sau ít phút.",
  },
} as const satisfies Record<string, ErrorCatalogEntry>;

export type ErrorCode = keyof typeof ERROR_CATALOG;
