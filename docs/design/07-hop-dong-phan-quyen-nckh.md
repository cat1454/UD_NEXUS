# T-151 · Hợp đồng phân quyền NCKH & Lab-to-Market

Tài liệu chốt cho task `T-151` (issue #151). Đây là chuẩn để cài đặt và kiểm thử chuỗi task NCKH `T-152`–`T-166`.

- **Chức năng:** `R01`–`R10` (sheet *Đề tài. UD_NEXUS ĐHĐN* của [đặc tả](../../UD_NEXUS_Dac-ta-de-tai.xlsx)).
- **Quy tắc:** `QT13`–`QT17`. Định danh và trạng thái tài khoản lấy từ `QT1`.
- **Nguồn đối chiếu:** [Tab 1](01-phan-tich-yeu-cau.md) (QT, làm rõ số 18 và vòng đời 1.4.9), [Tab 2](02-tai-lieu-api.md) (`API-135`–`API-149`, `API-155`–`API-157`), [Tab 3](03-thiet-ke-csdl.md) (6 bảng `research_*`, cột `teams.project_summary`), [Tab 5](05-thiet-ke-ui.md) (`SC-42`–`SC-47`), [CONTRACT.md](data/CONTRACT.md), [ADR-17](../project/06-tradeoff.md).

Khi tài liệu này lệch với `data/api.json` hoặc `data/db.json`, JSON là nguồn đúng. Sửa JSON trước rồi cập nhật tài liệu này. `build_sheet.py --check` báo lỗi khi tài liệu nhắc mã endpoint không tồn tại hoặc thiếu endpoint NCKH trong ma trận.

## 1. Định nghĩa chủ thể

| Chủ thể | Cách xác định trong CSDL |
|---|---|
| Sinh viên có định danh trường | `users.system_role = STUDENT`, `account_status = ACTIVE` và đã có `university_id` theo `QT1` (email trường, OTP email trường, hoặc đã khai báo Trường + MSSV) |
| Chủ nhiệm | `research_projects.lead_id`; luôn là sinh viên có định danh trường |
| Người được mời | Dòng `research_members` có `user_id` của người gọi, `status = PENDING` |
| Cộng sự | Dòng `research_members` có `user_id` của người gọi, `status = ACCEPTED` |
| GVHD của đề tài | `research_projects.advisor_id` (`system_role = STAFF`, `ACTIVE`) **và** đề tài đã từng gửi: `status <> 'DRAFT'` hoặc đã có dòng `research_decisions` |
| Cán bộ đơn vị chủ trì | Dòng `organizer_members` (cả `LEAD` và `COLLABORATOR`) của `research_projects.unit_id` đã `APPROVED`, còn hiệu lực (`revoked_at IS NULL`) **và** GVHD đã từng đồng ý: có dòng `research_decisions` với `stage = 'ADVISOR'`, `approved = true`. Chủ nhiệm, cộng sự và GVHD của đề tài không có tư cách này với chính đề tài đó |
| Trưởng nhóm / thành viên đội | `team_members.role = LEADER` / `MEMBER` của `teamId` |
| Người ngoài | Đã đăng nhập nhưng không thuộc nhóm nào ở trên với hồ sơ đang gọi |

Cán bộ đã bị thu hồi khỏi đơn vị (`revoked_at` có giá trị) mất ngay mọi quyền NCKH của đơn vị đó: xem hồ sơ, tải báo cáo, duyệt và nghiệm thu. GVHD hoặc cán bộ được gán khi đề tài còn là bản nháp chưa từng gửi được coi là **người ngoài**. Khi hồ sơ bị trả về `DRAFT` sau đó, họ vẫn giữ quyền xem để theo dõi phần sửa.

Thứ tự kiểm tra ở mọi endpoint: phiên (`401 UNAUTHENTICATED`) → tài khoản (`403 ACCOUNT_SUSPENDED`) → CSRF với `POST`/`PATCH` (`403 CSRF_INVALID`) → phạm vi hồ sơ (`404 NOT_FOUND`) → đầu vào (`400 VALIDATION_ERROR`) → trạng thái (`409`). Kiểm phạm vi trước kiểm đầu vào để người ngoài không dò được hồ sơ bằng thông báo lỗi.

## 2. Đối chiếu `QT13`–`QT17` với chủ thể và trạng thái

| QT | Chủ thể | Trạng thái trước | Trạng thái sau | Ràng buộc bắt buộc | Ca vi phạm |
|---|---|---|---|---|---|
| `QT13` (`R01`, `R02`, `R08`) | Chủ nhiệm, người được mời, cộng sự; GVHD và cán bộ khi xem | Tạo: sinh viên có định danh trường. Sửa, tìm ứng viên, mời, trả lời lời mời: đề tài `DRAFT`; lời mời `PENDING`. Mời lại: dòng cũ `DECLINED`/`EXPIRED` đã qua thời gian chờ | Tạo: đề tài `DRAFT`. Mời hoặc mời lại: `PENDING`. Trả lời: `ACCEPTED`/`DECLINED`. Gửi thuyết minh: lời mời `PENDING` → `EXPIRED` | Đúng 1 `lead_id` là sinh viên. `UNIQUE(project_id, user_id)`: mời lại cập nhật dòng cũ, không tạo dòng mới. Thời gian chờ mời lại là tham số môi trường (mặc định 24 giờ tính từ `updated_at`). Tối đa 5 sinh viên, tính cả chủ nhiệm; `API-137` và `API-138` khóa dòng đề tài rồi mới đếm. Chỉ `ACCEPTED` mới đọc được hồ sơ. `API-138` kiểm `status = PENDING` và đề tài `DRAFT` trong cùng câu lệnh cập nhật. GVHD, cán bộ chỉ xem khi tới lượt (mục 1) | Tài khoản `STAFF` tạo đề tài → `403 FORBIDDEN`. Chưa định danh → `403 STUDENT_IDENTITY_REQUIRED`. Người ngoài đọc hồ sơ hoặc trả lời lời mời của người khác → `404 NOT_FOUND`. Sửa hoặc mời khi khác `DRAFT`, mời người đang `PENDING`/`ACCEPTED`, mời lại trước thời gian chờ, trả lời lời mời đã xử lý hoặc `EXPIRED`, mời hoặc nhận lời khi đề tài đủ người → `409 CONFLICT` |
| `QT14` (`R03`, `R04`, `R05`) | Chủ nhiệm, GVHD của đề tài, cán bộ đơn vị chủ trì | Gửi: `DRAFT`. GVHD xử lý: `AWAITING_ADVISOR`. Đơn vị xử lý: `AWAITING_UNIT` | Gửi: `AWAITING_ADVISOR`. GVHD đồng ý: `AWAITING_UNIT`, từ chối: `DRAFT`. Đơn vị duyệt: `ACTIVE`, trả về: `DRAFT` | Khi khác `DRAFT`, CSDL bắt buộc có `advisor_id`, `unit_id`, `question`, `objective`, `method`; `API-139` kiểm thêm 5 trường văn bản có nội dung sau khi bỏ khoảng trắng. Mọi lần gửi lại đều đi qua `AWAITING_ADVISOR`. Mỗi GVHD tối đa 2 đề tài ở `AWAITING_UNIT`, `ACTIVE`, `AWAITING_ACCEPTANCE`. `research_decisions` lưu mọi lần duyệt/trả (`reason` bắt buộc khi trả). Khóa dòng đề tài (`SELECT … FOR UPDATE`) và ghi quyết định trong cùng giao dịch | Thiếu trường hoặc `reason`, gửi cho GVHD đã đủ đề tài → `400 VALIDATION_ERROR`. GVHD đồng ý khi đã đủ đề tài → `409 CONFLICT`. GVHD khác hoặc cán bộ đơn vị khác → `404 NOT_FOUND`. Đơn vị duyệt khi chưa qua GVHD, xử lý lần 2 → `409 CONFLICT` |
| `QT15` (`R06`, `R07`, `R08`) | Chủ nhiệm, cán bộ đơn vị chủ trì; người đọc báo cáo theo `API-155` | Nộp báo cáo: `ACTIVE`. Ghi nghiệm thu: `AWAITING_ACCEPTANCE` | Nộp: `AWAITING_ACCEPTANCE`. Nghiệm thu `PASS`/`FAIL` kèm `comment`: `CLOSED` | Tệp theo quy tắc tải tệp chung (tối đa 20 MB, kiểm chữ ký tệp), lưu ở vùng riêng của đề tài (`research_reports.object_key` `UNIQUE`). `research_reports.project_id` `UNIQUE` và `research_acceptances.report_id` `UNIQUE` chặn nộp hoặc nghiệm thu 2 lần. Chuyển trạng thái trong cùng giao dịch với khóa dòng | Nộp khi chưa `ACTIVE` hoặc lần 2 → `409 CONFLICT`. Tệp sai định dạng/quá lớn → `400 INVALID_FILE_TYPE` / `400 FILE_TOO_LARGE`. Cán bộ khác đơn vị → `404 NOT_FOUND`. Thiếu `outcome`/`comment` → `400 VALIDATION_ERROR`. Nghiệm thu khi chưa `AWAITING_ACCEPTANCE` hoặc lần 2 → `409 CONFLICT` |
| `QT16` (`R09`, `R10`) | Chủ nhiệm (`API-146`), Trưởng nhóm (`API-147`), thành viên mới ở hồ sơ đích | `TO_COMPETITION`: đề tài `CLOSED` và `outcome = PASS`, cuộc thi `PUBLISHED` đang nhận đăng ký. `TO_RESEARCH`: đội `RECRUITING` hoặc `ELIGIBLE`, dù đã hay chưa đạt giải | `TO_COMPETITION`: đội mới `RECRUITING`, `source = RESEARCH`, chỉ có chủ nhiệm làm `LEADER`. `TO_RESEARCH`: đề tài mới `DRAFT`, Trưởng nhóm làm `lead_id`, chưa có GVHD và đơn vị | Chỉ sao chép tên (`teams.name` ↔ `research_projects.title`) và tóm tắt (`teams.project_summary` ↔ `research_projects.summary`) tại thời điểm tạo. Không chép thành viên; thành viên phải được mời lại. Tệp, điểm, nhận xét và liên kết nguồn kiểm quyền theo từng hồ sơ | Đề tài chưa `CLOSED + PASS`, cuộc thi không nhận đăng ký, đội `WITHDRAWN` → `409 CONFLICT`. Chủ nhiệm đã có đội trong cuộc thi → `409 ALREADY_IN_TEAM`. Đội cũ chưa có tóm tắt và không gửi `projectSummary` → `400 VALIDATION_ERROR`. Thành viên đích đọc tệp/điểm nguồn → `404 NOT_FOUND` |
| `QT17` (`R09`, `R10`) | Chủ nhiệm (`API-146`), Trưởng nhóm (`API-147`) | Chưa có hoặc đã có dòng `research_competition_links` cho cặp nguồn–đích | Lần tạo đầu: `201` kèm ID đích. Gửi lại hoặc yêu cầu đến sau: `200` kèm cùng ID | Hai chỉ mục duy nhất có điều kiện: `UNIQUE(project_id, competition_id) WHERE direction = 'TO_COMPETITION'` và `UNIQUE(team_id) WHERE direction = 'TO_RESEARCH'`. Khóa ngoại ghép `(team_id, competition_id) → teams(id, competition_id)`. Tạo hồ sơ đích, tư cách trưởng nhóm và liên kết trong 1 giao dịch. Kiểm quyền → tìm liên kết đã có → mới kiểm đầu vào tạo mới. Khi đụng khóa duy nhất: hoàn tác toàn bộ lần tạo thua, đọc lại hồ sơ thắng và trả `200` | Hai yêu cầu song song tạo 2 hồ sơ hoặc 2 liên kết, hay trả `500`. Người không có quyền gọi lại trên cặp đã có vẫn nhận lỗi quyền, không nhận ID đích |

`TO_RESEARCH` tạo đề tài với Trưởng nhóm làm chủ nhiệm, nên Trưởng nhóm cũng phải là sinh viên có định danh trường. Điều này luôn đúng vì đội thi chỉ gồm sinh viên.

## 3. Máy trạng thái

### 3.1. Đề tài (`research_projects.status`)

Khớp vòng đời 1.4.9 ở Tab 1. Không cập nhật trạng thái ngoài các cạnh dưới đây.

```mermaid
stateDiagram-v2
    [*] --> DRAFT: API-135 tạo mới · API-147 từ đội thi
    DRAFT --> AWAITING_ADVISOR: API-139 đủ thuyết minh, GVHD, đơn vị
    AWAITING_ADVISOR --> AWAITING_UNIT: API-140 GVHD đồng ý
    AWAITING_ADVISOR --> DRAFT: API-140 GVHD từ chối kèm lý do
    AWAITING_UNIT --> ACTIVE: API-141 đơn vị duyệt
    AWAITING_UNIT --> DRAFT: API-141 đơn vị trả về kèm lý do
    ACTIVE --> AWAITING_ACCEPTANCE: API-142 nộp báo cáo tổng kết
    AWAITING_ACCEPTANCE --> CLOSED: API-143 kết luận PASS hoặc FAIL
```

Chỉ đề tài `CLOSED` có `research_acceptances.outcome = PASS` mới gọi được `API-146`. Lệnh này tạo đội thi mới và không đổi trạng thái đề tài.

### 3.2. Lời mời (`research_members.status`)

```mermaid
stateDiagram-v2
    [*] --> PENDING: API-137 mời khi đề tài DRAFT
    PENDING --> ACCEPTED: API-138 accept = true
    PENDING --> DECLINED: API-138 accept = false
    PENDING --> EXPIRED: API-139 chủ nhiệm gửi thuyết minh
    DECLINED --> PENDING: API-137 mời lại sau thời gian chờ
    EXPIRED --> PENDING: API-137 mời lại sau thời gian chờ
```

`API-139` chuyển mọi lời mời `PENDING` sang `EXPIRED` trong cùng giao dịch với việc đổi trạng thái đề tài, và ghi sự kiện Outbox để báo cho người được mời. Mời lại chỉ làm được khi đề tài đã quay về `DRAFT`.

Mỗi lần chuyển bước ghi thông báo Outbox trong cùng giao dịch (ADR-48): gửi thuyết minh báo GVHD; GVHD đồng ý báo nhóm và cán bộ đơn vị, trả lại chỉ báo nhóm; đơn vị duyệt hoặc trả báo nhóm và GVHD; nộp báo cáo báo cán bộ đơn vị; nghiệm thu báo nhóm và GVHD. Nhóm gồm chủ nhiệm và cộng sự `ACCEPTED`. Cán bộ thuộc nhóm hoặc là GVHD không nhận với tư cách cán bộ. Thông báo không chép lý do hoặc nhận xét.

## 4. Ma trận phân quyền

Ô ghi kết quả khi người gọi đã đăng nhập, tài khoản `ACTIVE`, CSRF hợp lệ. Quy ước chung ở mục 1 áp dụng cho mọi ô. Cột GVHD và cán bộ chỉ áp dụng khi họ đã tới lượt theo mục 1; trước đó họ là người ngoài.

### 4.1. Endpoint gắn với một đề tài

| Mã | Endpoint | Người ngoài | Người được mời (`PENDING`) | Cộng sự (`ACCEPTED`) | Chủ nhiệm | GVHD của đề tài | Cán bộ đơn vị chủ trì |
|---|---|---|---|---|---|---|---|
| `API-136` | `PATCH /research-projects/{id}` | `404` | `404` | `404` | `200` khi `DRAFT`; `409` nếu khác | `404` | `404` |
| `API-148` | `GET /research-projects/{id}/candidates` | `404` | `404` | `404` | `200` khi `DRAFT` (chỉ `userId`, `displayName`, `universityId`; gồm cả người `DECLINED`/`EXPIRED` đã qua thời gian chờ); `409` nếu khác | `404` | `404` |
| `API-137` | `POST /research-projects/{id}/invitations` | `404` | `404` | `404` | `201` khi `DRAFT`, kể cả mời lại; `409` nếu khác `DRAFT`, người đó đang `PENDING`/`ACCEPTED` hoặc chưa hết thời gian chờ | `404` | `404` |
| `API-138` | `PATCH /research-projects/{id}/invitations/{inviteId}` | `404` | `200` khi lời mời `PENDING` của chính mình và đề tài `DRAFT`; `409` nếu đã xử lý, `EXPIRED` hoặc đề tài đã rời `DRAFT` | `409` với lời mời của mình (đã xử lý); `404` với lời mời của người khác | `404` | `404` | `404` |
| `API-139` | `POST /research-projects/{id}/submit` | `404` | `404` | `404` | `200` `DRAFT → AWAITING_ADVISOR`, trả `expiredInvitations`; `400` thiếu mục; `409` nếu khác `DRAFT` | `404` | `404` |
| `API-140` | `POST /research-projects/{id}/advisor-decision` | `404` | `404` | `404` | `404` | `200` khi `AWAITING_ADVISOR`; `400` thiếu `reason`; `409` nếu khác | `404` |
| `API-141` | `POST /research-projects/{id}/unit-decision` | `404` | `404` | `404` | `404` | `404` | `200` khi `AWAITING_UNIT`; `400` thiếu `reason`; `409` nếu khác |
| `API-142` | `POST /research-projects/{id}/report` | `404` | `404` | `404` | `201` `ACTIVE → AWAITING_ACCEPTANCE`; `400` tệp sai/quá lớn; `409` nếu khác `ACTIVE` hoặc đã nộp | `404` | `404` |
| `API-155` | `GET /research-projects/{id}/report` | `404` | `404` | `200` | `200` | `200` | `200` |
| `API-143` | `POST /research-projects/{id}/acceptance` | `404` | `404` | `404` | `404` | `404` | `201` `AWAITING_ACCEPTANCE → CLOSED`; `400` thiếu `outcome`/`comment`; `409` nếu khác hoặc đã nghiệm thu |
| `API-145` | `GET /research-projects/{id}` | `404` | `404` (xem tóm tắt qua `API-149`) | `200`; ẩn liên kết đội thi nếu không đọc được đội đó | `200` | `200` từ lần gửi đầu, kể cả khi bị trả về `DRAFT` | `200` từ khi GVHD đồng ý lần đầu, kể cả khi bị trả về `DRAFT` |
| `API-146` | `POST /research-projects/{id}/competition-drafts` | `404` | `404` | `404` | `201` khi `CLOSED + PASS`; `200` nếu đã có; `409` / `409 ALREADY_IN_TEAM` | `404` | `404` |

`API-155` trả `404` cả khi đề tài chưa nộp báo cáo. Báo cáo chỉ có từ `ACTIVE`, lúc đó GVHD và cán bộ đều đã tới lượt. Khi trả tệp, đặt `Content-Disposition: attachment` và `X-Content-Type-Options: nosniff`.

### 4.2. Endpoint gắn với một đội thi

| Mã | Endpoint | Người ngoài đội | Thành viên (`MEMBER`) | Trưởng nhóm (`LEADER`) |
|---|---|---|---|---|
| `API-147` | `POST /teams/{teamId}/research-draft` | `404` | `403 NOT_TEAM_LEADER` | `201` khi đội `RECRUITING`/`ELIGIBLE`; `200` nếu đã có; `400` thiếu tóm tắt với đội cũ; `409` nếu `WITHDRAWN` |

### 4.3. Endpoint không gắn hồ sơ

| Mã | Endpoint | Sinh viên chưa có định danh trường | Sinh viên có định danh trường | Tài khoản `STAFF` |
|---|---|---|---|---|
| `API-135` | `POST /research-projects` | `403 STUDENT_IDENTITY_REQUIRED` | `201 {id, status: DRAFT}`, người gọi thành chủ nhiệm; `400` thiếu `title`/`summary` | `403 FORBIDDEN` (kiểm vai trò trước định danh) |
| `API-144` | `GET /research-projects` | `200` theo phạm vi (thường rỗng) | `200` gồm đề tài mình chủ nhiệm hoặc là cộng sự `ACCEPTED`; không gồm lời mời `PENDING` | `200` gồm đề tài mình hướng dẫn đã từng gửi và đề tài của đơn vị mình mà GVHD đã từng đồng ý |
| `API-149` | `GET /me/research-invitations` | `200` lời mời `PENDING` của chính phiên (thường rỗng) | `200` lời mời `PENDING` của chính phiên; không cấp quyền đọc hồ sơ | `200` (thường rỗng) |
| `API-156` | `GET /research-projects/units` | `200` chỉ đơn vị `APPROVED` | `200` chỉ đơn vị `APPROVED` | `200` chỉ đơn vị `APPROVED` |
| `API-157` | `GET /research-projects/advisors` | `200` chỉ `STAFF` + `ACTIVE`, không trả email | `200` như cột trước | `200` như cột trước |

### 4.4. Đề tài gợi ý của giảng viên (ADR-58)

Đề tài gợi ý chưa phải hồ sơ NCKH. Quyền theo người đăng và người gửi đơn; người khác nhận `404`.

| Mã | Endpoint | Sinh viên | Giảng viên đăng đề tài | Giảng viên khác |
|---|---|---|---|---|
| `API-208` | `GET /research-topics` | `200` đề tài đang mở và đơn của mình | `200` thêm đề tài mình đăng và số đơn chờ | `200` đề tài đang mở |
| `API-209` | `POST /research-topics` | `403` | `201` | `201` (thành người đăng) |
| `API-210` | `PATCH /research-topics/{id}` | `404` | `200`; `409` khi đã đóng | `404` |
| `API-211` | `GET /research-topics/{id}/applications` | `404` | `200`, không có email và MSSV | `404` |
| `API-212` | `POST /research-topics/{id}/applications` | `201`; `403 STUDENT_IDENTITY_REQUIRED` khi chưa có định danh trường; `409` khi đã đóng hoặc đã có đơn chưa rút | `403` | `403` |
| `API-213` | `PATCH /research-topics/{id}/applications/{applicationId}` | `404` | `200`; `409` khi đơn đã xử lý, đủ giới hạn hướng dẫn hoặc sinh viên không còn đủ điều kiện | `404` |
| `API-214` | `DELETE /research-topics/{id}/applications/{applicationId}` | `200` với đơn của mình đang chờ; `404` với đơn của người khác | `404` | `404` |

## 5. Ca kiểm thử bắt buộc

Mỗi QT có ít nhất 1 ca hợp lệ và 1 ca vi phạm. Ca có hai yêu cầu song song phải chạy bằng test tích hợp với PostgreSQL thật (`Promise.all`), không giả lập khóa. Ca có thời gian chờ dùng đồng hồ giả lập.

| Mã ca | QT | Kịch bản | Kết quả bắt buộc |
|---|---|---|---|
| `NCKH-TC-01` | `QT13` | Tài khoản email cá nhân chưa xác minh OTP và chưa khai báo Trường + MSSV gọi `API-135`; tài khoản `STAFF` có định danh trường cũng gọi `API-135` | Lần lượt `403 STUDENT_IDENTITY_REQUIRED` và `403 FORBIDDEN`; không tạo dòng `research_projects` |
| `NCKH-TC-02` | `QT13` | Chủ nhiệm mời B (`API-137`). Trước khi B trả lời, B gọi `API-145`; C (người ngoài) gọi `API-138` trên lời mời của B. Sau đó B gọi `API-138` với `accept = true` rồi gọi lại `API-145` | B và C nhận `404`; sau khi B chấp nhận, lời mời thành `ACCEPTED` và B đọc được `API-145` (`200`) |
| `NCKH-TC-03` | `QT13` | Đề tài đã `AWAITING_ADVISOR`; chủ nhiệm gọi `API-136` và `API-137` | Cả hai `409 CONFLICT`; dữ liệu đã gửi giữ nguyên |
| `NCKH-TC-04` | `QT13` | B từ chối lời mời. Chủ nhiệm gọi `API-137` mời lại B sau 1 giờ, rồi sau 24 giờ; `API-148` gọi ở cả hai thời điểm | Sau 1 giờ: `409 CONFLICT` kèm `details.availableAt`, `API-148` không có B. Sau 24 giờ: `API-148` có B, `API-137` trả `201` với cùng `inviteId`, dòng cũ chuyển `PENDING`; bảng vẫn 1 dòng cho cặp này |
| `NCKH-TC-05` | `QT13` | B và C có lời mời `PENDING`; chủ nhiệm gửi đề tài (`API-139`). Sau đó B gọi `API-149` và `API-138` | `API-139` trả `expiredInvitations = 2`, cả hai lời mời thành `EXPIRED` và có 2 sự kiện Outbox trong cùng giao dịch. `API-149` của B không còn lời mời này; `API-138` trả `409 CONFLICT` |
| `NCKH-TC-06` | `QT13` | Chủ nhiệm chọn GVHD G và đơn vị U khi đề tài còn `DRAFT` chưa từng gửi; G và cán bộ của U gọi `API-145`, `API-144`. Chủ nhiệm gửi; G đồng ý; đơn vị trả về `DRAFT`; G và cán bộ gọi lại | Trước khi gửi: cả hai nhận `404` và danh sách không có đề tài. Sau khi gửi: G nhận `200`, cán bộ vẫn `404`. Sau khi G đồng ý và kể cả khi bị trả về `DRAFT`: cả hai nhận `200` |
| `NCKH-TC-07` | `QT14` | Chủ nhiệm gọi `API-139` khi `question` chỉ có khoảng trắng, `advisorId` rỗng và `unitId` trỏ đơn vị chưa `APPROVED` | `400 VALIDATION_ERROR`, `details` liệt kê 3 trường kèm `hint`; đề tài giữ `DRAFT`, lời mời `PENDING` giữ nguyên |
| `NCKH-TC-08` | `QT14` | Đề tài `AWAITING_ADVISOR`: (a) một GVHD khác gọi `API-140`; (b) cán bộ đơn vị chủ trì gọi `API-141` | (a) `404 NOT_FOUND`; (b) `404 NOT_FOUND` vì GVHD chưa từng đồng ý nên cán bộ chưa tới lượt |
| `NCKH-TC-09` | `QT14` | GVHD trả về kèm `reason` → chủ nhiệm sửa, gửi lại → GVHD đồng ý → đơn vị trả về kèm `reason` → chủ nhiệm gửi lại → cán bộ gọi `API-141` | Lần gửi cuối về `AWAITING_ADVISOR`, không lên thẳng `AWAITING_UNIT`; `API-141` của cán bộ lúc này trả `409 CONFLICT`; `research_decisions` có đủ 3 dòng theo thứ tự thời gian |
| `NCKH-TC-10` | `QT14` | Hai yêu cầu `API-141` (1 duyệt, 1 trả về) gửi song song khi `AWAITING_UNIT` | Đúng 1 yêu cầu `200`, yêu cầu còn lại `409 CONFLICT`; chỉ thêm 1 dòng `research_decisions` cho bước `UNIT` |
| `NCKH-TC-11` | `QT15` | Chủ nhiệm gọi `API-142` khi `AWAITING_UNIT`; sau đó khi đã `AWAITING_ACCEPTANCE` gọi lần 2 | Cả hai `409 CONFLICT`; chỉ có tối đa 1 dòng `research_reports` |
| `NCKH-TC-12` | `QT15` | Đề tài `AWAITING_ACCEPTANCE` của đơn vị A: (a) cán bộ đơn vị B gọi `API-143`; (b) cán bộ từng thuộc đơn vị A nhưng đã bị thu hồi (`revoked_at` có giá trị) gọi `API-143` và `API-155`; (c) GVHD đồng thời là Chủ trì đơn vị A gọi `API-141` rồi `API-143`; (d) cán bộ đơn vị A còn hiệu lực ghi `PASS` kèm `comment`, rồi gọi lần 2 | (a), (b), (c) `404 NOT_FOUND`; (d) lần 1 `201`, đề tài `CLOSED`; lần 2 `409 CONFLICT` |
| `NCKH-TC-13` | `QT16` | Chủ nhiệm gọi `API-146` khi đề tài `CLOSED` với `outcome = FAIL`, và khi đề tài đang `ACTIVE` | Cả hai `409 CONFLICT`; không tạo đội |
| `NCKH-TC-14` | `QT16` | Đề tài `CLOSED + PASS` có 2 cộng sự và 1 báo cáo; chủ nhiệm gọi `API-146` vào cuộc thi X rồi mời sinh viên D vào đội mới. D gọi `API-145` và `API-155` của đề tài nguồn | Đội mới chỉ có tên và tóm tắt được chép, `source = RESEARCH`, 1 thành viên `LEADER`; D nhận `404` ở cả hai endpoint |
| `NCKH-TC-15` | `QT16` | Đội cũ có `project_summary = NULL`: Trưởng nhóm gọi `API-147` không gửi `projectSummary`, rồi gọi lại có `projectSummary` | Lần 1 `400 VALIDATION_ERROR`, không đổi dữ liệu. Lần 2 `201`: ghi `teams.project_summary`, tạo đề tài `DRAFT` và liên kết trong cùng giao dịch |
| `NCKH-TC-16` | `QT16` | Đội `ELIGIBLE` đã bị loại (`competition_results.outcome = ELIMINATED`) và đội `WITHDRAWN` cùng gọi `API-147` | Đội bị loại nhận `201` (`R10`); đội `WITHDRAWN` nhận `409 CONFLICT` |
| `NCKH-TC-17` | `QT17` | Chủ nhiệm gửi 2 yêu cầu `API-146` song song cho cùng `(projectId, competitionId)` | Đúng 1 đội và 1 dòng `research_competition_links`; một yêu cầu `201`, một `200`, cùng `teamId` |
| `NCKH-TC-18` | `QT17` | Sau khi `API-147` thành công, Trưởng nhóm gọi lại với body `{}`; một `MEMBER` của đội và một người ngoài đội cũng gọi | Trưởng nhóm nhận `200` với `projectId` cũ; `MEMBER` nhận `403 NOT_TEAM_LEADER`; người ngoài nhận `404 NOT_FOUND` |
| `NCKH-TC-19` | `QT13` | Đề tài có chủ nhiệm, 3 cộng sự và 2 lời mời `PENDING`; hai người được mời cùng gọi `API-138` với `accept = true`. Sau đó chủ nhiệm gọi `API-137` | Đúng một `200`, một `409 CONFLICT`; `API-137` trả `409 CONFLICT` |
| `NCKH-TC-20` | `QT14` | GVHD đang hướng dẫn 1 đề tài gọi `API-140` đồng ý hai đề tài song song. Sau đó chủ nhiệm khác gửi đề tài cho GVHD này | Đúng một `200`, một `409 CONFLICT`; `API-139` trả `400 VALIDATION_ERROR` ở `advisorId`; GVHD vẫn trả lại đề tài được |

## 6. Quyết định đã chốt

TV1 chốt ngày 07/12/2026, ghi ở làm rõ số 18 (Tab 1) và [ADR-17](../project/06-tradeoff.md).

1. **Chỉ sinh viên làm chủ nhiệm.** `API-135` trả `403 FORBIDDEN` với tài khoản `STAFF`. Giảng viên tham gia với vai trò GVHD hoặc cán bộ đơn vị, tránh một người vừa làm chủ nhiệm vừa duyệt.
2. **Người duyệt chỉ thấy hồ sơ khi tới lượt.** GVHD thấy đề tài từ lần gửi đầu; cán bộ đơn vị thấy từ khi GVHD đồng ý lần đầu. Cả hai vẫn thấy khi hồ sơ bị trả về. Điều kiện tính từ `status` và `research_decisions`, không thêm cột.
3. **Lời mời `PENDING` hết hiệu lực khi gửi thuyết minh.** Thêm giá trị `EXPIRED`; `API-139` đổi trạng thái lời mời và báo người được mời trong cùng giao dịch. Không chuyển sang `DECLINED` vì người được mời không hề từ chối.
4. **Được mời lại người đã từ chối hoặc có lời mời hết hạn,** sau thời gian chờ mặc định 24 giờ (tham số môi trường). `API-137` cập nhật dòng cũ về `PENDING`, giữ khóa `UNIQUE(project_id, user_id)`.
5. **Tên đội tạo từ đề tài tự rút gọn và thêm số** (TV1 chốt ngày 22/12/2026, T-161). Tên đề tài tối đa 255 ký tự, tên đội tối đa 120 và không trùng trong cuộc thi. `API-146` cắt tên dài kèm `…`, trùng thì thêm ` (2)`, ` (3)`..., tổng không quá 120 ký tự. Không trả lỗi vì đề tài `CLOSED` không sửa tên được.
6. **Giới hạn theo Quyết định 3226/QĐ-ĐHĐN** (TV1 chốt ngày 24/12/2026, ADR-56). Mỗi GVHD tối đa 2 đề tài cùng lúc, mỗi đề tài tối đa 5 sinh viên tính cả chủ nhiệm. Đổi được bằng `RESEARCH_ADVISOR_MAX_PROJECTS` và `RESEARCH_PROJECT_MAX_STUDENTS`.
7. **GVHD không tự duyệt, không tự nghiệm thu** (TV1 giao sửa ngày 25/12/2026). GVHD kiêm cán bộ đơn vị nhận `404` ở `API-141`, `API-143`. Nếu GVHD là cán bộ duy nhất của đơn vị thì chặn sớm: `API-139` trả `400` ở `unitId`, `API-140` trả `409` khi đồng ý, để đề tài không kẹt ở bước không ai duyệt được.
