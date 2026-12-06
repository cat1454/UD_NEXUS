# T-006 · Đặc tả thuật toán ghép phòng, sự kiện Socket.IO & Bảng ca kiểm thử Phiên ghép đội ẩn danh

Tài liệu rà soát kỹ thuật cho **Task `T-006` (Issue `#6`)** — làm hợp đồng triển khai và kiểm thử đơn vị/tích hợp cho các task `T-030`, `T-034`, `T-035`, `T-036`, `T-067`–`T-071`, `T-098`–`T-100`.

- **Quy tắc liên quan:** `QT1`, `QT3`, `QT4`, `QT5`, `QT6`, `QT11`, `QT12`.
- **Chức năng liên quan:** `N01`, `N02`, `N03`, `N04` (kèm đồng bộ kênh `N06`, `N07`).
- **Hợp đồng tham chiếu:** [Tab 1](01-phan-tich-yeu-cau.md), [Tab 2 API & Socket.IO](02-tai-lieu-api.md), [Tab 3 CSDL](03-thiet-ke-csdl.md), [CONTRACT.md](data/CONTRACT.md).

---

## 1. Thuật toán ghép phòng xác định (`packages/core`)

Hàm thuần `matchDropSession(registrations, seed)` chạy trên Worker khi phiên chuyển `COLLECTING → MATCHING` (mục tiêu hoàn tất **≤ 30 giây** với 1.000 nhận định, hoàn toàn xác định theo `drop_sessions.random_seed`, không dùng AI/LLM theo ADR-05).

### 1.1. Đầu vào hợp lệ
Chỉ đưa vào hàng đợi ghép các bản ghi `drop_registrations` thỏa đồng thời:
1. `filter_status = 'ACCEPTED'` **và `confirmed_at IS NOT NULL`** (đã qua Cổng lọc nhận định theo quy tắc `T-036`: độ dài `40–250` ký tự, không trùng lặp, không chép nguyên đề `prompt_snapshot`, không chứa ngôn từ vi phạm, SĐT, email, liên kết cá nhân; và đã xác nhận tham gia qua `confirm = true` ở `API-46`/`API-47` trong cửa sổ `COLLECTING`). Bản nháp chỉ lưu trước 20:00 (`confirmed_at IS NULL`) mà không xác nhận sẽ bị bỏ qua.
2. Tài khoản của người đăng ký (`drop_registrations.user_id`) đang ở `account_status = 'ACTIVE'` và đã chấp thuận `CHAT_HISTORY` (`QT12`).
3. Với `kind = 'TEAM'`: đội vẫn ở trạng thái `RECRUITING`, còn chỗ (`member_count < max_team_size`), và người đăng ký vẫn là `LEADER` của đội (bắt buộc thỏa điều kiện mục 2). Khi khởi tạo `drop_participants` cho phòng, chỉ thêm các thành viên đội đang ở `account_status = 'ACTIVE'` và đã chấp thuận `CHAT_HISTORY` (`QT12`); thành viên bị đình chỉ hoặc chưa chấp thuận sẽ không được đưa vào phòng nhưng không chặn Trưởng nhóm gặp ứng viên.

### 1.2. Thứ tự ghép và quy tắc phá hòa
Sử dụng bộ sinh số giả ngẫu nhiên xác định `PRNG(random_seed)` để gán khóa phá hòa ổn định `tieKey` cho từng đăng ký trước khi sắp xếp:

1. **Pha 1 — Ghép phòng Đội–ứng viên (`TEAM_CANDIDATE`) trước:**
   - Sắp xếp danh sách đăng ký `TEAM` theo: `(has_priority DESC, created_at ASC, tieKey ASC)`.
   - Với mỗi đội `T` (có tập trường hiện hữu `U(T)` và mảng cần tìm `T.primary_axis`, dự phòng `T.secondary_axis`):
     - Tìm ứng viên `INDIVIDUAL` chưa ghép có điểm khớp cao nhất theo thứ tự ưu tiên giảm dần:
       1. `cand.primary_axis == T.primary_axis` **và** `cand.university_id ∉ U(T)` (đúng mảng chính + khác trường hiện có của đội).
       2. `cand.primary_axis == T.primary_axis` **và** `cand.university_id ∈ U(T)` (đúng mảng chính + cùng trường).
       3. `cand.secondary_axis == T.primary_axis` **và** `cand.university_id ∉ U(T)` (dự phòng mảng phụ + khác trường).
       4. `cand.primary_axis == T.secondary_axis` (nếu đội có `secondary_axis`) **và** `cand.university_id ∉ U(T)`.
     - Phá hòa giữa các ứng viên cùng bậc: `(cand.has_priority DESC, cand.created_at ASC, cand.tieKey ASC)`.
     - Nếu tìm được ứng viên `C`: tạo phòng `TEAM_CANDIDATE` gồm Trưởng nhóm đội `T` (`side = 'TEAM'`, `is_decider = true`), các thành viên hiện hữu khác của đội `T` đủ điều kiện `ACTIVE` + đã chấp thuận `CHAT_HISTORY` (`side = 'TEAM'`, `is_decider = false`), và ứng viên `C` (`side = 'CANDIDATE'`, `is_decider = true`).
     - Nếu không tìm được ứng viên phù hợp: giữ đội `T` ở danh sách chưa ghép để gắn cờ ưu tiên đợt sau (`has_priority = true`).

2. **Pha 2 — Ghép phòng 1-1 (`ONE_ON_ONE`) cho các cá nhân còn lại:**
   - Sắp xếp các `INDIVIDUAL` còn lại theo `(has_priority DESC, created_at ASC, tieKey ASC)`.
   - Lần lượt lấy người đầu tiên `A` chưa ghép, chọn đối tác `B` chưa ghép (không thuộc danh sách chặn bí danh/vi phạm đang hiệu lực) theo thứ tự ưu tiên:
     1. `B.university_id != A.university_id` **và** `B.primary_axis != A.primary_axis` (khác trường + khác mảng tư duy).
     2. `B.university_id != A.university_id` **và** `B.primary_axis == A.primary_axis` (khác trường + cùng mảng).
     3. `B.university_id == A.university_id` **và** `B.primary_axis != A.primary_axis` (cùng trường + khác mảng).
     4. `B.university_id == A.university_id` **và** `B.primary_axis == A.primary_axis` (phương án cuối để không bỏ rơi người chơi khi còn từ 2 người trở lên).
   - Phá hòa cùng bậc: `(B.has_priority DESC, B.created_at ASC, B.tieKey ASC)`.
   - Tạo phòng `ONE_ON_ONE` với `A` và `B` đều có `side = 'SOLO'`, `is_decider = true`.

3. **Pha 3 — Kết phiên ghép & xử lý người/đội lẻ:**
   - Nếu tổng số phòng tạo được **≥ 1**: chuyển `drop_sessions.status = 'DISCUSSING'`, ghi `matched_at`, đặt `discussion_ends_at = now + 8 phút`, `choice_ends_at = discussion_ends_at + 90 giây`.
   - Nếu tổng số phòng tạo được **= 0**: chuyển `drop_sessions.status = 'POSTPONED'`, `postponed_reason = 'NO_ROOM_MATCHED'`.
   - Mọi cá nhân hoặc đội không được ghép nhận cờ `has_priority = true` cho đợt bổ sung `20:05` hoặc phiên kế tiếp của cùng cuộc thi.

### 1.3. Quy tắc phòng thảo luận & lựa chọn cuối phiên (`QT5`, `QT6`)
- **Bí danh:** mỗi `drop_participants` được cấp bí danh duy nhất trong phòng (`UNIQUE (room_id, alias)`), ví dụ *Cú Công nghệ*, *Sáo Kinh doanh*; mọi payload REST (`API-50`) và Socket.IO (`WS-02`, `WS-05`, `WS-08`) tuyệt đối không chứa `userId` (của đối phương), `full_name`, `email`, `school_email`, `university_id`, `student_code`.
- **Bảo lưu 60 giây & kết thúc sớm (`ENDED_EARLY`):**
  - Mất kết nối đặt `disconnected_at = now`, phát `WS-08 participant_left {alias, reconnectDeadline: now + 60s}`.
  - Kết nối lại trong ≤ 60 giây: xóa `disconnected_at`, phát `WS-08 participant_rejoined`.
  - Quá 60 giây: đặt `left_at = now`. Phòng chỉ chuyển `ENDED_EARLY` (phát `WS-12 room_ended_early {reason: 'PEER_LEFT'}`) nếu người rời là **`is_decider = true`** (tức 1 trong 2 người ở phòng `ONE_ON_ONE`, hoặc **Trưởng nhóm** hay **Ứng viên** ở phòng `TEAM_CANDIDATE`). Thành viên thường của đội (`is_decider = false`) rời phòng **không** làm đóng phòng.
- **Câu hỏi gợi mở khi im lặng 90 giây:** bộ hẹn giờ của phòng kiểm tra mốc tin nhắn `kind = 'USER'` gần nhất; nếu > 90 giây không có tin `USER`, Worker/Realtime chèn 1 bản ghi `drop_messages` với `kind = 'SYSTEM_PROMPT'`, `participant_id = NULL`, tăng `prompt_cursor`, phát `WS-05` & `WS-06`.
- **Lựa chọn cuối phiên (`REVEAL > SAVE_CONNECTION > END`):**
  - Chỉ đúng 2 bản ghi `is_decider = true` được phép chọn qua `API-51` (chính thức) hoặc `WS-10` (cả hai gọi cùng hàm idempotent `submitDropChoice`).
  - Không bên nào thấy lựa chọn của bên kia trong suốt 1,5 phút; hết giờ mà chưa chọn mặc định tính là `END`.
  - Kết quả = `min(choice_A, choice_B)` theo thứ tự `REVEAL (2) > SAVE_CONNECTION (1) > END (0)`:
    - `2` (`REVEAL` + `REVEAL`): phòng `ONE_ON_ONE` → `TEAM_FORMED` (tạo đội `RECRUITING`, `source = 'DROP_SESSION'`, chép Thẻ tổng kết làm bản nháp đầu); phòng `TEAM_CANDIDATE` → `CANDIDATE_JOINED` (thêm ứng viên vào đội, tính lại `teams.status` theo `QT3`). Chỉ lúc này `WS-11` / `API-52` mới trả `revealedMembers`.
    - `1` (ít nhất một bên `SAVE_CONNECTION`, bên kia `REVEAL` hoặc `SAVE_CONNECTION`): `CONNECTION_SAVED` → tạo `saved_connections` thời hạn 7 ngày (ẩn danh, route `/saved-connections/[id]`).
    - `0` (một hoặc hai bên `END`): `ENDED` → không lập đội, không mở kênh; mỗi người vẫn nhận `TakeawayCard` riêng tư (chỉ gồm đề bài, nhận định của chính mình và các ý đã ghim ẩn danh).

---

## 2. Rà soát hợp đồng Socket.IO (`/drop`, `/connections`, `/notifications`, `/editor`)

| Kiểm mục | Quy định chốt | Tham chiếu |
|---|---|---|
| Xác thực bắt tay | Đọc cookie HTTP-only `ud_session`, kiểm `auth_sessions` chưa thu hồi và `account_status = ACTIVE` (`QT1`); từ chối bắt tay nếu không hợp lệ. | `WS-01`, `QT1`, `N14` |
| Chuẩn `kind` tin nhắn | `WS-05 message_created` dùng đúng 3 giá trị DB: `USER`, `SYSTEM_PROMPT`, `SYSTEM_NOTICE` (hai loại hệ thống đều hiển thị nhãn `'Hệ thống'`). | `WS-05`, `db.json`, `QT6` |
| Idempotency gửi tin | `WS-04` và `WS-14` bắt buộc `clientMsgId` (UUID); trùng `clientMsgId` trả lại `messageId` cũ, không nhân bản bản ghi. | `WS-04`, `WS-14` |
| Dual-path `API-51` & `WS-10` | Cả REST `PUT /drop-rooms/{roomId}/choice` và Socket `submit_choice` gọi chung 1 dịch vụ `submitDropChoice`; từ chối `CHOICE_WINDOW_CLOSED` sau `choice_ends_at`, `FORBIDDEN` với thành viên không phải `is_decider`. | `API-51`, `WS-09`, `WS-10` |
| Kênh Bảng tin khi `EXPIRED` | `WS-13 join_channel` vẫn cho phép tham gia ở chế độ chỉ đọc trong 24 giờ gia hạn chọn Xem danh tính để nhận `WS-16 channel_status_changed (REVEALED/CLOSED)`; `WS-14 send_channel_message` trả `CONNECTION_NOT_OPEN`. | `WS-13`, `WS-14`, `WS-16`, `QT6` |
| Correlation ID & tải đỉnh | Mọi sự kiện gắn `correlationId` vào log có cấu trúc (`N13`); chạy sau Redis adapter chịu tải 1.000 kết nối đồng thời, p95 < 500 ms (`T-087`). | `N03`, `N13`, `T-087` |

---

## 3. Bảng 20 ca kiểm thử chuẩn cho 2 kiểu phòng và Socket.IO (`T-006`)

*(Tiêu chí hoàn thành của Issue `#6`: tối thiểu 15 ca kiểm thử dạng bảng cho 2 kiểu phòng — bộ dưới đây cung cấp **20 ca** phủ đầy đủ thuật toán ghép phòng, Cổng lọc, vòng đời Socket.IO, bảo mật ẩn danh và lựa chọn cuối phiên.)*

| Mã ca | Nhóm / Kiểu phòng | Đầu vào & trạng thái ban đầu | Hành động / Sự kiện | Kết quả kỳ vọng (DB / REST / Socket.IO) | QT / Mã lỗi |
|---|---|---|---|---|---|
| **TC-01** | Cổng lọc & xác nhận (`N01`) | Sinh viên A đăng ký `INDIVIDUAL` với nhận định dài 30 ký tự (hoặc chứa SĐT `0905...`); ca phụ: A lưu bản hợp lệ `confirm=false` rồi không xác nhận | Bước 1: `POST API-46` (`confirm=false`); Bước 2: `PATCH API-47` (`confirm=true`, giữ nội dung lỗi) | Bước 1 trả `201` và lưu `drop_registrations` với `filter_status = REJECTED`, `confirmed_at = NULL`, `reject_reason = TOO_SHORT` / `PERSONAL_INFO` (xem ở `API-49`, sửa ở `API-47`). Bước 2 trả `422 STATEMENT_REJECTED`. Bản hợp lệ nhưng `confirmed_at IS NULL` cũng không được đưa vào `matchDropSession`. | `QT4`, `422 STATEMENT_REJECTED` |
| **TC-02** | Cổng lọc (`N01`) | Thành viên thường (không phải Trưởng nhóm) gửi đăng ký `kind = TEAM`; hoặc Trưởng nhóm đăng ký khi đội đã đạt `max_team_size` | `POST API-46` | Thành viên thường nhận `403 NOT_TEAM_LEADER`; đội đủ người nhận `409 TEAM_NOT_RECRUITING` / `409 TEAM_FULL`. | `QT3`, `QT4` |
| **TC-03** | Ghép `ONE_ON_ONE` | 2 cá nhân hợp lệ: A (`DUT`, `TECH_DATA`) và B (`DUE`, `BUSINESS_MODEL`) | Worker chạy `matchDropSession(regs, seed=42)` | Tạo 1 phòng `ONE_ON_ONE` gồm `(A, B)`, cả 2 `side = SOLO`, `is_decider = true`; phiên chuyển `DISCUSSING`. | `QT4`, `N02` |
| **TC-04** | Ghép `ONE_ON_ONE` (ưu tiên khác trường → khác mảng) | 4 cá nhân: A (`DUT`, `TECH_DATA`), B (`DUT`, `BUSINESS_MODEL`), C (`DUE`, `TECH_DATA`), D (`VKU`, `BUSINESS_MODEL`) | Worker chạy ghép phòng | A ghép với D (khác trường + khác mảng) trước B (cùng trường) và C (cùng mảng); cặp còn lại ghép `(B, C)` (khác trường + khác mảng). | `QT4`, `N02` |
| **TC-05** | Ghép `ONE_ON_ONE` (xác định theo `random_seed`) | Tập 20 cá nhân đa trường, chạy `matchDropSession` 2 lần với cùng `seed = 123456` | Gọi hàm thuần 2 lần độc lập | Kết quả danh sách cặp phòng và thứ tự gán giống hệt nhau 100%; đổi `seed = 654321` cho thứ tự phá hòa khác nhưng vẫn giữ nguyên thứ bậc ưu tiên. | `QT4`, `N02` |
| **TC-06** | Ghép `ONE_ON_ONE` (người lẻ & ưu tiên đợt sau) | 3 cá nhân hợp lệ (không có đội); người C có `has_priority = false`, người A & B có `has_priority = true` | Worker chạy ghép phòng | Ghép `(A, B)` thành 1 phòng `ONE_ON_ONE`; C không được ghép → cập nhật `has_priority = true` cho đợt `20:05` hoặc phiên sau (`API-49` trả `priorityNextSession = true`). | `QT4`, `N02` |
| **TC-07** | Phiên bị hoãn (`POSTPONED`) | Chỉ có 1 cá nhân hợp lệ (hoặc chỉ có 1 đội không có ứng viên nào) khi hết 2 phút `COLLECTING` | Worker chạy ghép phòng | Tạo 0 phòng → `drop_sessions.status = POSTPONED`, `postponed_reason = NO_ROOM_MATCHED`; người/đội đăng ký nhận `has_priority = true`. | `QT4` |
| **TC-08** | Ghép `TEAM_CANDIDATE` (ưu tiên trước 1-1 & khác trường) | Đội T (gồm 2 SV `DUT`, cần `BUSINESS_MODEL`) và 3 cá nhân: U1 (`DUT`, `BUSINESS_MODEL`), U2 (`DUE`, `BUSINESS_MODEL`), U3 (`VKU`, `TECH_DATA`) | Worker chạy ghép phòng | Pha 1 ghép Đội T với **U2** (đúng mảng `BUSINESS_MODEL` + khác trường `DUT`) trước U1; Pha 2 ghép `(U1, U3)` thành 1 phòng `ONE_ON_ONE`. | `QT4`, `N02` |
| **TC-09** | Ghép `TEAM_CANDIDATE` (dự phòng `secondary_axis`) | Đội T (`DUT`, cần chính `BUSINESS_MODEL`) và ứng viên U1 (`DUE`, `primary_axis = TECH_DATA`, `secondary_axis = BUSINESS_MODEL`), không còn ứng viên nào có `primary_axis = BUSINESS_MODEL` | Worker chạy ghép phòng | Pha 1 ghép Đội T với U1 qua nhánh dự phòng `secondary_axis` (khác trường); phòng `TEAM_CANDIDATE` có `is_decider = true` cho Trưởng nhóm T và U1, thành viên thường của T có `is_decider = false`. | `QT4`, `N02` |
| **TC-10** | Hiệu năng thuật toán (`N02`) | 1.000 đăng ký hợp lệ (100 đội + 900 cá nhân phân bố 9 trường ĐHĐN) | Chạy benchmark `matchDropSession` | Hoàn tất **≤ 30 giây** (mục tiêu < 1 giây trên Node.js), không trùng `user_id` giữa các phòng, mỗi đội tối đa 1 phòng (`ux_drop_room_team`). | `N02`, `QT4` |
| **TC-11** | Bảo mật bắt tay & chống lộ danh tính (`WS-01`, `WS-02`, `API-50`) | Người dùng ngoài phòng hoặc tài khoản `SUSPENDED` gọi `WS-01 join_room`; thành viên phòng nhận `WS-02 room_state` và `GET API-50` | Kết nối Socket.IO `/drop` & gọi REST | Người ngoài / `SUSPENDED` bị từ chối kết nối; payload `room_state` và `API-50` chỉ chứa `alias`, `side`, `online` — **tuyệt đối không có** `full_name`, `email`, `university_id`, `student_code`. | `QT1`, `QT5` |
| **TC-12** | Chat realtime, idempotency & lọc PII (`WS-04`, `WS-05`) | Phòng `ONE_ON_ONE` đang ở `DISCUSSING`; gửi cùng `clientMsgId` 2 lần; gửi tin chứa SĐT `0912345678` | `emit send_message` | Gửi trùng `clientMsgId` trả cùng `messageId` (1 bản ghi DB). Tin chứa SĐT bị từ chối ack `CONTENT_FILTERED` (kèm đoạn bị đánh dấu) hoặc gắn `pii_flagged` theo cấu hình lọc, không phát lộ SĐT sang đối phương. | `QT5`, `N03` |
| **TC-13** | Câu hỏi gợi mở khi im lặng 90 giây (`WS-05`, `WS-06`) | Phòng đang `DISCUSSING`, không có tin nhắn `kind = USER` trong 91 giây | Bộ hẹn giờ phòng kích hoạt | Chèn 1 bản ghi `drop_messages` với `kind = SYSTEM_PROMPT`, `participant_id = NULL`, tăng `prompt_cursor`; phát `WS-05` (`kind: SYSTEM_PROMPT`) và `WS-06 system_prompt` tới toàn phòng. | `QT6`, `N03` |
| **TC-14** | Bảo lưu 60 giây khi mất kết nối (`WS-08`) | Trong phòng `ONE_ON_ONE`, A mất mạng ở giây thứ 120 và kết nối lại sau 45 giây | Socket disconnect → reconnect | Khi ngắt: đặt `disconnected_at`, phát `WS-08 participant_left {alias, reconnectDeadline}`. Khi vào lại ở giây 45: xóa `disconnected_at`, phát `participant_rejoined`, phòng tiếp tục bình thường và nhận lại đồng bộ `WS-03 server_time`. | `N03` |
| **TC-15** | Kết thúc sớm `ENDED_EARLY` ở phòng 1-1 vs Đội–ứng viên (`WS-08`, `WS-12`) | (a) Phòng `TEAM_CANDIDATE`: thành viên thường của đội (`is_decider = false`) rời > 60 giây; (b) Ứng viên (`is_decider = true`) rời > 60 giây | Quá hạn 60 giây bảo lưu | (a) Phòng **tiếp tục** `DISCUSSING` (không đóng). (b) Phòng chuyển `ENDED_EARLY`, phát `WS-12 room_ended_early {reason: PEER_LEFT}`, không lộ danh tính hay lý do cá nhân. | `QT4`, `QT5`, `N03` |
| **TC-16** | Quyền chọn & tính bất đối xứng ẩn danh (`API-51`, `WS-10`) | Phòng `TEAM_CANDIDATE` ở giai đoạn `CHOOSING`: thành viên thường của đội gửi chọn; Trưởng nhóm gửi `REVEAL` qua `API-51`, sau đó đổi sang `SAVE_CONNECTION` qua `WS-10` trước khi hết 1,5 phút | `PUT API-51` & `emit submit_choice` | Thành viên thường nhận `403 FORBIDDEN`. Trưởng nhóm ghi đè thành công (idempotent, 1 bản ghi `drop_reveal_choices`); đối phương **không nhận được** sự kiện tiết lộ lựa chọn. Gửi sau `choice_ends_at` nhận `409 CHOICE_WINDOW_CLOSED`. | `QT5`, `N04` |
| **TC-17** | Kết quả phòng `ONE_ON_ONE`: cả hai `REVEAL` → `TEAM_FORMED` | Phòng `ONE_ON_ONE` hết 1,5 phút; A chọn `REVEAL`, B chọn `REVEAL` (2 trường khác nhau; và ca phụ 2 người cùng trường) | Worker chốt kết quả phòng | `outcome = TEAM_FORMED`, tạo đội mới `source = DROP_SESSION` (đủ liên trường → `ELIGIBLE`, cùng trường → `RECRUITING` theo `QT3`), chép `TakeawayCard` (các ý `is_pinned = true`) làm bản nháp đầu, phát `WS-11 room_outcome` kèm `teamId` và `revealedMembers`. | `QT3`, `QT5`, `N04` |
| **TC-18** | Kết quả phòng `TEAM_CANDIDATE`: cả hai `REVEAL` → `CANDIDATE_JOINED` | Phòng `TEAM_CANDIDATE` (đội còn 1 chỗ trống) hết 1,5 phút; Trưởng nhóm chọn `REVEAL` ("Mời vào đội"), Ứng viên chọn `REVEAL` ("Vào đội") | Worker chốt kết quả phòng | `outcome = CANDIDATE_JOINED`, thêm Ứng viên vào `team_members` (`role = MEMBER`), tính lại `teams.status` (`RECRUITING → ELIGIBLE` nếu đủ `min_team_size` & `min_universities`) trong cùng transaction; phát `WS-11` kèm danh tính. | `QT3`, `QT5`, `N04` |
| **TC-19** | Kết quả = lựa chọn thấp hơn (`REVEAL` vs `SAVE_CONNECTION`, `SAVE_CONNECTION` vs không chọn) | (a) A chọn `REVEAL`, B chọn `SAVE_CONNECTION`; (b) A chọn `SAVE_CONNECTION`, B không chọn (hết giờ = `END`) | Worker chốt kết quả phòng | (a) `outcome = CONNECTION_SAVED`, mở `saved_connections` 7 ngày (`/saved-connections/[id]`), **không** trả `revealedMembers`. (b) `outcome = ENDED`, không tạo đội/kênh, không báo đối phương đã chọn `END`; mỗi người nhận `TakeawayCard` riêng tư (ẩn danh nội dung người kia). | `QT5`, `N04` |
| **TC-20** | Kênh kết nối 7 ngày & kênh Bảng tin khi `EXPIRED` (`WS-13`–`WS-16`) | (a) Kênh 7 ngày (`SAVED`) hết hạn `expires_at`; (b) Kênh Bảng tin (`FEED`) hết 72 giờ chuyển `EXPIRED` nhưng còn trong cửa sổ 24 giờ chọn Xem danh tính | `WS-13 join_channel`, `WS-14 send_channel_message`, chọn Xem danh tính (`API-65`) | (a) Kênh `SAVED` chuyển `EXPIRED`, gửi tin trả `CONNECTION_NOT_OPEN`. (b) Kênh `FEED` ở `EXPIRED` vẫn cho `join_channel` chỉ đọc để nhận `WS-16 channel_status_changed (REVEALED)` nếu cả hai chọn trong 24 giờ, trong khi `send_channel_message` trả `CONNECTION_NOT_OPEN`. | `QT5`, `QT6`, `N04`, `N06`, `N07` |
