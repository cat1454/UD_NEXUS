# 12 · Vận hành toàn hệ thống UD_NEXUS

Tài liệu mô tả hệ thống vận hành từ lúc mở một đơn vị tổ chức đến khi lưu trữ cuộc thi: ai làm gì, hệ thống tự làm gì, và khi có sự cố thì ai xử lý.

Đối chiếu với nhánh `develop` tại commit `54799da` và danh sách issue ngày 22/12/2026. Bản nháp, chờ nhóm và đại diện Đoàn – Hội ĐHĐN duyệt.

**Cách đọc cột Tình trạng**

| Nhãn | Nghĩa |
|---|---|
| **Có** | Issue đã đóng, mã đã vào `develop`. Chưa có nghĩa là đã chạy trên production |
| **Đang làm** | Còn issue mở, có thể mới xong một phần |
| **Kế hoạch** | Task mới theo góp ý của thầy (T-419 đến T-440), chưa có mã |

---

## 1. Hệ thống làm gì

UD_NEXUS là nền tảng **hỗ trợ** tổ chức cuộc thi, lập đội và nghiên cứu khoa học cho sinh viên Đại học Đà Nẵng (ĐHĐN). Nền tảng không thay đơn vị tổ chức ra quyết định.

Bốn nguyên tắc vận hành:

1. **Đơn vị tổ chức tự chủ.** Ban Tổ chức (BTC) đặt thể lệ, chọn giám khảo và công bố kết quả. Quản trị ĐHĐN không sửa được điểm.
2. **Liên trường là tùy chọn.** BTC bật khi cuộc thi cần. *Hiện mặc định vẫn là 2 trường; T-419 đổi mặc định thành không bắt buộc.*
3. **Sinh viên dùng miễn phí.** Doanh nghiệp muốn theo dõi hoặc tìm dự án để đầu tư thì trả phí *(kế hoạch)*.
4. **Danh tính và điểm được bảo vệ.** Ghép đội và Bảng tin dùng bí danh, điểm chi tiết không công khai.

## 2. Ai tham gia

### 2.1. Cây đơn vị *(kế hoạch: T-430 đến T-433)*

```mermaid
flowchart TD
    subgraph CAY["Cây đơn vị"]
        D["Đoàn ĐHĐN"] --> DT["Đoàn trường"]
        H["Hội Sinh viên ĐHĐN"] --> HT["Hội Sinh viên trường"]
        DT --> C1["CLB do Đoàn quản lý"]
        HT --> C2["CLB do Hội quản lý"]
    end
    QT["Quản trị ĐHĐN<br/>vận hành hệ thống, ngoài cây"] -.->|"hỗ trợ, duyệt khi cần"| CAY
```

Nguyên tắc: **duyệt một cấp, xem nhiều cấp, không sửa hộ.**

- **Một cấp trên trực tiếp.** CLB tự chọn Đoàn trường hoặc Hội Sinh viên trường của trường mình; hệ thống không áp quy định riêng theo trường.
- **Đoàn và Hội ngang cấp.** Hai bên không duyệt và không xem số liệu nội bộ của nhau. Người làm ở cả hai được cấp hai vai trò.
- **Quản trị ĐHĐN nằm ngoài cây.** Đây là vai trò vận hành hệ thống, không phải cấp trên của Đoàn hay Hội.
- **Không cố định số cấp**, vì có đơn vị nằm dưới một tổ chức trung gian, ví dụ Đoàn Cơ quan ĐHĐN.

| Việc | Cấp trên trực tiếp | Cấp cao hơn | Quản trị ĐHĐN |
|---|---|---|---|
| Duyệt, trả lại hồ sơ đơn vị | Có | Không | Không |
| Xem cuộc thi và thống kê | Có | Có | Có |
| Duyệt từng cuộc thi | Không, chỉ nhận thông báo | Không | Không |
| Sửa cuộc thi, điểm, kết quả | Không | Không | Không |

| Tình huống | Cách xử lý | Khi nào làm |
|---|---|---|
| Cấp trên chưa xử lý hồ sơ | Nhắc Chủ trì cấp trên một lần khi còn 3 ngày; quá 15 ngày thì hệ thống tự duyệt | T-543 |
| Cấp trên bị tạm dừng | Hồ sơ đang chờ không tự duyệt; mở lại thì tính lại 15 ngày. Đơn vị bên dưới không bị khóa theo | T-543 |
| Tạm dừng một đơn vị | Quản trị ĐHĐN thực hiện, có lý do. Không tạo hay phát hành cuộc thi mới; cuộc thi đang chạy vẫn tiếp tục | T-543 |
| CLB chuyển từ Đoàn sang Hội hoặc ngược lại | Đơn vị mới đồng ý, Quản trị ĐHĐN xác nhận. Cuộc thi cũ vẫn thuộc CLB | Sau demo |

Hạn 15 ngày tính từ lần gửi hồ sơ gần nhất. Danh sách đơn vị cấp ĐHĐN và cấp trường chờ đại diện Đoàn – Hội ĐHĐN xác nhận ở T-431.

**Hiện tại** hệ thống chưa có quan hệ cấp trên – cấp dưới và chưa có loại đơn vị "Hội Sinh viên". Mọi hồ sơ đều do Quản trị ĐHĐN duyệt.

### 2.2. Vai trò

| Vai trò | Được cấp khi nào | Làm được gì | Không được làm |
|---|---|---|---|
| Khách | Không cần đăng nhập | Xem cuộc thi, kết quả công khai, trích đoạn Bảng tin | Nộp bài, bình luận |
| Sinh viên | Đăng nhập và có định danh trường | Lập đội, nộp bài, ghép đội, đăng Bảng tin, làm đề tài | Xem điểm chi tiết của đội khác |
| Trưởng nhóm | Tạo đội | Mời hoặc loại thành viên, nộp bài chính thức, rút đội | Nộp sau hạn |
| BTC – Chủ trì | Thuộc đơn vị đã duyệt; sẽ có thêm Chủ trì theo từng cuộc thi *(kế hoạch)* | Phát hành và lưu trữ cuộc thi, quản lý thành viên BTC, cùng mọi việc của Cộng tác viên | Can thiệp cuộc thi của đơn vị khác |
| BTC – Cộng tác viên | Chủ trì mời | Soạn cuộc thi, phân công giám khảo, lập và công bố kết quả | Phát hành, lưu trữ cuộc thi; mời hoặc thu hồi thành viên BTC |
| Giám khảo | Nhận lời mời theo từng cuộc thi | Chấm bài được phân công | Chấm đội có xung đột lợi ích |
| Trưởng Ban giám khảo | BTC phân công theo vòng *(đang làm)* | Xác nhận kết quả dự thảo | Sửa điểm giám khảo đã khóa |
| Cố vấn | Nhận lời mời theo từng cuộc thi | Mở khung giờ, góp ý cho đội | Chấm đội mình từng cố vấn |
| Giảng viên hướng dẫn | Chủ nhiệm đề tài mời | Đồng ý hoặc trả lại đề cương | Duyệt thay đơn vị chủ trì |
| Quản trị ĐHĐN | Hiện gán bằng dữ liệu ban đầu; T-434 thêm chức năng cấp quyền | Duyệt đơn vị, tên miền email, kiểm duyệt, nhật ký | Sửa điểm; tự có quyền BTC |

Một người giữ được nhiều vai trò, ví dụ là sinh viên ở cuộc thi này và cố vấn ở cuộc thi khác. Quyền luôn xét theo phạm vi đang thao tác.

## 3. Toàn cảnh một mùa thi

```mermaid
flowchart LR
    A["1. Duyệt đơn vị"] --> B["2. Tạo và phát hành cuộc thi"]
    B --> C["3. Tìm đồng đội, lập đội"]
    C --> D["4. Soạn và nộp bài"]
    D --> E["5. Phân công, chấm điểm"]
    E --> F["6. Dự thảo và công bố"]
    F -->|"Còn vòng sau"| D
    F --> G["7. Lưu trữ, thống kê"]
    F --> H["8. Bảng tin hoặc nghiên cứu"]
```

## 4. Vận hành từng bước

### 4.1. Đăng nhập và định danh

1. Người dùng đăng nhập bằng Google. Hệ thống không lưu mật khẩu.
2. Hệ thống xác định trường theo một trong ba cách:

| Cách | Kết quả |
|---|---|
| Đăng nhập bằng email trường nằm trong danh sách tên miền | Xác minh ngay |
| Nhập email trường, nhận mã 6 số. Mã sống 10 phút, sai tối đa 5 lần | Xác minh khi mã đúng |
| Khai báo trường và mã số sinh viên | Chờ BTC hoặc Quản trị ĐHĐN xác minh |

3. Người dùng đồng ý điều khoản dữ liệu trước khi dùng chức năng cần dữ liệu cá nhân.
4. Sinh viên vào Bảng tin, vai trò khác vào không gian làm việc của mình.
5. Bấm **logo hoặc tên UD_NEXUS** để về Trang chủ. Trang chủ hiện đội của mình, hạn nộp gần nhất và cuộc thi đang mở *(kế hoạch: T-420)*.

Phiên đăng nhập của sinh viên kéo dài 7 ngày kể từ lần dùng gần nhất, tối đa 30 ngày. Tài khoản Quản trị, cán bộ và thành viên BTC hết phiên sau 30 phút không thao tác, tối đa 12 giờ.

**Tình trạng:** Có. Trang chủ sau đăng nhập là kế hoạch.

### 4.2. Mở đơn vị tổ chức

1. Đoàn, Hội cấp ĐHĐN và Ban/Đơn vị tương đương do Quản trị ĐHĐN cấp, có hiệu lực ngay; người phụ trách nhận lời mời qua email rồi thành Chủ trì. Đơn vị từ cấp trường trở xuống tự gửi hồ sơ: trường, loại đơn vị, đơn vị quản lý trực tiếp, đầu mối, minh chứng.
2. Chủ trì đơn vị quản lý trực tiếp xem hồ sơ và chọn một trong ba quyết định, luôn kèm lý do:
   - **Duyệt:** đơn vị được tạo cuộc thi.
   - **Yêu cầu bổ sung:** đơn vị sửa rồi gửi lại.
   - **Từ chối:** hồ sơ kết thúc.
3. Quyết định được ghi nhật ký và báo cho người đại diện.
4. Chủ trì mời thêm thành viên BTC.

| Tình huống | Cách xử lý |
|---|---|
| Hồ sơ chờ quá 15 ngày | Hệ thống tự duyệt, nhật ký ghi hệ thống thực hiện |
| Hồ sơ cũ chưa có đơn vị quản lý | Quản trị ĐHĐN gắn đơn vị quản lý; hạn 15 ngày tính từ lúc gắn |
| Tránh tự duyệt | Không duyệt đơn vị mà mình là đại diện hoặc thành viên |

**Tình trạng:** Đã có duyệt theo cây đơn vị (T-432) và tự duyệt sau 15 ngày (T-543).

### 4.3. Tạo và phát hành cuộc thi

1. BTC chọn một trong ba biểu mẫu rồi nhập thể lệ, lĩnh vực, các vòng, hạn nộp, từ 3 đến 5 tiêu chí chấm, số người mỗi đội và lịch ghép đội.
2. BTC chọn có yêu cầu liên trường hay không.
3. Chủ trì phát hành. Hệ thống chặn nếu đơn vị chưa được duyệt hoặc cấu hình còn thiếu.
4. Cuộc thi xuất hiện trên Cổng cuộc thi. Khách xem được mà không cần đăng nhập.
5. BTC mời giám khảo và cố vấn.

**Ban Tổ chức của từng cuộc thi** *(kế hoạch: T-435 đến T-440)*

1. Chủ trì đơn vị tạo cuộc thi và chỉ định Chủ trì cuộc thi.
2. Chủ trì cuộc thi mời Cộng tác viên qua email. Người được mời đăng nhập đúng email đó để nhận lời mời.
3. Cộng tác viên chỉ làm việc trong cuộc thi được giao.
4. Chỉ Chủ trì được phát hành, công bố kết quả và lưu trữ. Cộng tác viên soạn cấu hình, phân công giám khảo và lập dự thảo.
5. Mỗi cuộc thi luôn còn ít nhất một Chủ trì, nên có hai để dự phòng.

| | Hiện tại | Kế hoạch |
|---|---|---|
| Phạm vi quyền | Mọi cuộc thi của đơn vị | Từng cuộc thi; Chủ trì đơn vị vẫn có quyền trên mọi cuộc thi của đơn vị |
| Công bố kết quả | Chủ trì và Cộng tác viên | Chỉ Chủ trì |
| Email riêng của cuộc thi | Chưa có | Chỉ để liên hệ, không đăng nhập và không có quyền |

Mọi người trong BTC đăng nhập bằng tài khoản cá nhân, để nhật ký ghi đúng người thao tác và thu hồi được từng người.

**Chia nhóm cuộc thi** *(kế hoạch: T-421, T-422)*: Cổng có hai tab **Đang diễn ra** và **Đã tổ chức**. Mỗi tab gom nhóm được theo đơn vị, lĩnh vực hoặc năm.

**Tình trạng:** Có, trừ phần chia nhóm và quyền theo từng cuộc thi.

### 4.4. Tìm đồng đội và lập đội

Sinh viên có bốn đường vào đội:

| Đường | Phù hợp khi | Cách hoạt động | Tình trạng |
|---|---|---|---|
| **Mã mời** | Đã quen nhau | Trưởng nhóm gửi mã, mặc định dùng trong 7 ngày | Có |
| **Đội đang tuyển** | Muốn chọn đội công khai | Đội đăng tin, sinh viên nộp đơn, Trưởng nhóm duyệt | Kế hoạch: T-423 đến T-426 |
| **Phiên ghép đội** | Muốn gặp người mới qua ý tưởng | Thảo luận ẩn danh lúc 20:00, xem [mục 5](#5-vận-hành-phiên-ghép-đội) | Có; giao diện đăng ký cả đội đang làm (T-115) |
| **Bảng tin** | Hợp nhau qua bài đăng | Mở kênh ẩn danh, cả hai đồng ý mới lộ danh tính | Có kênh trao đổi; lập đội từ kênh đang làm (T-123) |

**Luồng đội đang tuyển**

```mermaid
sequenceDiagram
    participant L as Trưởng nhóm
    participant H as Hệ thống
    participant S as Sinh viên
    L->>H: Đăng tin: mảng cần, số người, hạn nhận đơn
    S->>H: Tìm đội theo cuộc thi, mảng, trường
    S->>H: Nộp đơn kèm lời giới thiệu
    H->>L: Báo có đơn mới
    L->>H: Nhận hoặc từ chối
    H->>H: Kiểm lại chỗ trống, hạn đăng ký, định danh, đội hiện có
    H->>S: Báo kết quả
```

- Sinh viên được nộp đơn vào nhiều đội. Khi một đội nhận, các đơn khác trong cùng cuộc thi tự hủy.
- Mỗi sinh viên chỉ ở **một đội trong một cuộc thi**.
- Tin tự đóng khi đội đủ người, đội rút hoặc cuộc thi hết hạn đăng ký.
- Danh sách công khai không hiện tên, email hay mã số sinh viên của thành viên.

**Trạng thái đội:** *Đang tuyển* → *Đủ điều kiện* khi đủ người và đủ số trường nếu BTC yêu cầu. Đội mất điều kiện thì quay về *Đang tuyển*. Trưởng nhóm được rút đội trước lần nộp chính thức.

### 4.5. Soạn và nộp bài

1. Cả đội cùng soạn. Hệ thống tự lưu, giữ các phiên bản và khóa ô đang có người sửa trong 60 giây, có gia hạn khi người đó vẫn đang gõ.
2. Đội tải PDF lên, mỗi tệp tối đa 20 MB, và thêm liên kết công khai cho slide, ảnh, video. PDF có nội dung chạy được bị từ chối ngay.
3. Trước khi nộp, hệ thống kiểm tra số người, điều kiện liên trường nếu có, mục bắt buộc, tệp và liên kết.
4. **Chỉ Trưởng nhóm** nộp chính thức. Được nộp lại trước hạn; bản cuối cùng được chấm.
5. Hạn nộp tính theo giờ máy chủ. Mỗi vòng BTC được gia hạn một lần 24 giờ, chậm nhất 2 giờ sau hạn.
6. Trước khi chấm, hệ thống kiểm lại liên kết. Liên kết hỏng thì đội có 24 giờ để sửa riêng liên kết đó.

**Tình trạng:** Có.

### 4.6. Phân công và chấm điểm

1. Giám khảo nhận lời mời và khai xung đột lợi ích.
2. BTC phân công. Hệ thống loại người có xung đột hoặc từng cố vấn cho đội.
3. Mỗi bài có **ít nhất hai giám khảo** thì mới mở chấm.
4. Giám khảo chấm theo tiêu chí, lưu nháp rồi nộp. Nộp xong thì điểm bị khóa.
5. Cần sửa điểm đã khóa thì BTC mở lại, bắt buộc nêu lý do và có nhật ký.

**Tình trạng:** Có. Trưởng Ban giám khảo xác nhận kết quả đang làm (T-334 đến T-340).

### 4.7. Tổng hợp và công bố

1. Hệ thống tính trung bình. Nếu bằng điểm thì so từng tiêu chí theo thứ tự ưu tiên; vẫn bằng thì BTC quyết định và ghi lý do.
2. BTC lập **kết quả dự thảo**: đạt giải, đi tiếp hoặc dừng bước. Sinh viên chưa thấy.
3. Với cuộc thi áp dụng Hội đồng, Trưởng Ban giám khảo xác nhận dự thảo *(đang làm)*.
4. BTC công bố ngay hoặc hẹn giờ. Kết quả, thành tích hồ sơ, nhật ký và thông báo được ghi cùng lúc; một phần lỗi thì không phần nào được công bố.

| Người xem | Thấy gì |
|---|---|
| Mọi người | Đội đạt giải và đội đi tiếp |
| Thành viên đội | Điểm và nhận xét của đội mình |
| Đội dừng bước | Kết quả riêng, tự chọn đưa dự án lên Bảng tin hoặc lưu kín |

**Tình trạng:** Có. Chứng nhận đang làm (T-118).

### 4.8. Lưu trữ và thống kê

**Lưu trữ.** Sau khi công bố, Chủ trì chuyển cuộc thi sang lưu trữ. Dữ liệu không bị xóa. Tab **Đã tổ chức** cho xem lại thông tin cơ bản *(kế hoạch: T-421, T-422)*: tên, đơn vị, lĩnh vực, thời gian, thể lệ, số đội, số sinh viên, số trường và giải đã công bố.

**Thống kê** *(kế hoạch: T-427, T-428, mở rộng phần đang làm T-129)*

| Theo | Số liệu |
|---|---|
| Năm | Số cuộc thi, đội, sinh viên, bài nộp, giải, tỷ lệ đội có nộp bài |
| Đơn vị tổ chức | Cùng số liệu, tính riêng từng đơn vị |
| Trường tham gia | Đội, sinh viên và giải của từng trường |

- Quản trị ĐHĐN xem toàn bộ. Đơn vị cấp trên xem các đơn vị trực thuộc. BTC xem đơn vị mình.
- Không tính cuộc thi nháp và phiên ghép đội thử.
- Đội nhiều trường được tính cho từng trường nhưng chỉ tính một lần trong tổng chung. Vì vậy cộng các trường có thể lớn hơn tổng.
- Xuất được Excel khớp số liệu trên màn hình.

## 5. Vận hành Phiên ghép đội

Mỗi phiên có đợt chính lúc 20:00 và đợt bổ sung lúc 20:05.

| Giờ | Hệ thống | Người dùng |
|---|---|---|
| Trước phiên | Nhận đăng ký, lọc nhận định quá ngắn, trùng lặp hoặc có thông tin liên hệ | Viết nhận định về đề bài, chọn mảng mạnh |
| 19:45 | Nhắc lịch *(chưa có: mã mới khai báo loại thông báo, chưa có phần gửi)* | – |
| 20:00 – 20:02 | Nhận và xác nhận người tham gia | Vào phiên, xác nhận nhận định |
| 20:02, trong 30 giây | Ghép phòng: hai cá nhân, hoặc một đội với một ứng viên | Chờ |
| 8 phút tiếp theo | Mở phòng ẩn danh, đưa câu hỏi do BTC soạn sẵn | Thảo luận |
| 90 giây cuối | Mở lựa chọn | Chọn **Lập đội**, **Giữ kết nối** hoặc **Kết thúc** |
| Hết giờ | Lấy lựa chọn thấp hơn của hai bên | Nhận kết quả |

- Cả hai chọn Lập đội và còn đủ điều kiện thì đội được tạo, hoặc ứng viên vào đội.
- Kết quả là Giữ kết nối thì có kênh trao đổi ẩn danh trong 7 ngày.
- Danh tính chỉ mở khi cả hai cùng đồng ý. Hệ thống không báo ai đã từ chối.
- Ai chưa được ghép thì được ưu tiên ở đợt sau.
- Một bên rời phòng quá 60 giây thì phòng kết thúc sớm.

**Trực phiên thật**

| Giờ | Việc | Người |
|---|---|---|
| 19:30 | Kiểm tra sức khỏe hệ thống, dung lượng đĩa, số đăng ký | TV1 |
| 20:00 – 20:15 | Theo dõi kết nối, ghép phòng, đợt bổ sung | TV1 |
| Từ 20:15 | Xử lý báo cáo vi phạm | TV3 hoặc người trực kiểm duyệt |
| 20:30 | Ghi số phòng và số đội được lập | TV1, TV2 |

Khi demo, BTC hoặc Quản trị mở **phiên thử** ngay lập tức; phiên này không tính vào thống kê.

## 6. Các luồng ngoài cuộc thi

### 6.1. Bảng tin

1. Sinh viên đăng ý tưởng hoặc dự án dưới bí danh, người khác bình luận.
2. Chủ bài hoặc người bình luận gửi yêu cầu kết nối. Yêu cầu hết hạn sau 72 giờ.
3. Bên kia đồng ý thì mở kênh riêng 72 giờ. Mỗi bài có tối đa 5 kênh đang mở.
4. Cả hai cùng chọn xem danh tính thì mới thấy tên nhau, muộn nhất 24 giờ sau khi kênh hết hạn.

**Tình trạng:** Đang làm phần giao diện còn lại (T-127).

### 6.2. Cố vấn

Cố vấn mở khung giờ, đội đặt lịch theo hạn mức, trao đổi rồi xem góp ý. Người đã cố vấn cho đội thì không được chấm đội đó.

**Tình trạng:** Đang làm phần đặt lịch (T-094).

### 6.3. Nghiên cứu khoa học

```mermaid
flowchart LR
    A["Nháp"] --> B["Chờ giảng viên"]
    B -->|"Đồng ý"| C["Chờ đơn vị duyệt"]
    B -->|"Trả lại"| A
    C -->|"Yêu cầu sửa"| A
    C -->|"Duyệt"| D["Đang thực hiện"]
    D -->|"Nộp tổng kết"| E["Chờ nghiệm thu"]
    E --> F["Đã đóng"]
```

- Dự án thi chuyển được thành đề cương nghiên cứu. Đề tài nghiệm thu đạt chuyển được thành đội thi nháp.
- Chỉ chuyển tên và tóm tắt. Tệp, điểm và nhận xét không tự đi theo.

**Tình trạng:** Đang làm. Đã có API cho các bước đầu, chưa có trang giao diện trên `develop`. Còn mở: duyệt tại đơn vị, nghiệm thu, tra cứu, chuyển từ dự án thi và giao diện (T-156, T-158, T-159, T-162 đến T-166).

### 6.4. Doanh nghiệp *(kế hoạch)*

Doanh nghiệp là **khách hàng trả phí**, không phải một cấp quản lý trong cây đơn vị.

| Gói | Doanh nghiệp nhận được |
|---|---|
| Miễn phí | Cuộc thi và kết quả công khai, giống khách |
| Theo dõi | Danh mục dự án đã được đội cho phép chia sẻ, bộ lọc và cập nhật |
| Đối tác | Thêm yêu cầu gặp đội, đồng hành hoặc tài trợ cuộc thi |

**Luồng dự kiến**

1. Doanh nghiệp đăng ký và được Quản trị ĐHĐN xác minh pháp nhân, người đại diện.
2. Doanh nghiệp chọn gói, ký thỏa thuận và thanh toán.
3. Đội tự chọn dự án được chia sẻ và có thể rút lại.
4. Doanh nghiệp gửi yêu cầu gặp. Chỉ khi đội đồng ý thì hai bên mới nhận thông tin liên hệ.
5. Hai bên tự ký thỏa thuận đầu tư. UD_NEXUS không giữ tiền đầu tư.

**Giới hạn:** không bán dữ liệu cá nhân, điểm hay hồ sơ sinh viên; nhà tài trợ không tác động đến kết quả chấm.

**Phạm vi v1.0:** chỉ có trang giới thiệu gói (T-429), chưa có tài khoản doanh nghiệp và chưa thu tiền. Các bước 1–4 cần nhóm chốt giá, pháp nhân thu tiền và hợp đồng trước khi soạn task.

## 7. Kiểm duyệt và dữ liệu cá nhân

### 7.1. Xử lý vi phạm

1. Người dùng báo cáo nội dung. Mỗi tài khoản được tính một báo cáo cho một nội dung.
2. Đủ 3 báo cáo từ 3 tài khoản thì nội dung tự ẩn và hệ thống giữ bằng chứng.
3. Quản trị ĐHĐN xem xét rồi bác báo cáo hoặc kết luận vi phạm.
4. Chế tài tăng dần: cảnh cáo → hạn chế chức năng ẩn danh 7 ngày → khóa tài khoản.
5. Người bị xử lý được khiếu nại một lần cho mỗi quyết định.

Quản trị chỉ xem được danh tính sau bí danh khi nhập lý do, và lần xem đó được ghi nhật ký.

**Tình trạng:** Có phần xử lý phía máy chủ. Màn hình hàng đợi kiểm duyệt đang làm (T-109).

### 7.2. Vòng đời dữ liệu

| Dữ liệu | Thời gian giữ |
|---|---|
| Tin nhắn trong phòng và kênh | 90 ngày, trừ tin đang bị báo cáo |
| Bằng chứng vi phạm | Ẩn danh hoặc xóa nội dung chậm nhất 180 ngày sau khi xử lý xong |
| Bản sao dữ liệu người dùng yêu cầu | Tệp giữ 7 ngày, liên kết tải dùng trong 24 giờ |
| Dữ liệu cuộc thi | Lưu trữ, không xóa khi còn liên kết với đội hoặc kết quả |
| Tài khoản yêu cầu xóa | Ẩn danh phần cần giữ để không làm sai lịch sử cuộc thi |

**Tình trạng:** Có phần xử lý phía máy chủ. Giao diện quyền dữ liệu cá nhân đang làm (T-187).

## 8. Hệ thống tự làm gì

```mermaid
flowchart LR
    U["Trình duyệt"] --> P["Proxy"]
    P --> W["Web<br/>trang và API"]
    P --> R["Realtime<br/>phòng và kênh"]
    W --> DB[("PostgreSQL")]
    R --> DB
    K["Worker<br/>việc nền"] --> DB
    W --> Q[("Redis")]
    R --> Q
    K --> Q
    W --> F[("Kho tệp")]
    K --> F
    K --> M["Email"]
```

| Khi nào | Việc tự động |
|---|---|
| Mỗi 5 giây | Gửi thông báo đang chờ |
| Quét định kỳ | Mở và ghép phiên, chốt kết quả phòng, đóng kênh hết hạn, công bố kết quả đã hẹn giờ, xử lý yêu cầu xóa tài khoản |
| 02:00 | Sao lưu cơ sở dữ liệu có mã hóa, sau khi cài lịch trên máy chủ |
| 02:30 | Xóa tin nhắn và bằng chứng quá hạn |
| Khi khởi động lại | Worker quét bù việc bị lỡ |

Thông báo lỗi được thử lại tối đa 10 lần. Hết lượt thì chuyển sang trạng thái lỗi để người trực xử lý.

## 9. Vận hành kỹ thuật

### 9.1. Môi trường và phát hành

| Môi trường | Dùng để | Cập nhật |
|---|---|---|
| Máy cá nhân | Lập trình, dữ liệu mẫu | Tự chạy |
| Staging | Nhóm và BTC dùng thử | Tự động khi merge vào `develop` |
| Production `nexus.udn.vn` | Cuộc thi thật | Triển khai thủ công theo phiên bản trên `main` |

**Production chưa được tiếp nhận xong (T-114).** Tên miền đã cấp. Máy chủ, proxy, đăng nhập Google bản chính thức và nơi sao lưu ngoài máy chủ vẫn còn trong danh sách cần làm.

### 9.2. Lịch trực

| Tần suất | Việc | Người |
|---|---|---|
| Mỗi ngày | Xem cảnh báo, thông báo gửi lỗi, bản sao lưu đêm qua | TV1 |
| Mỗi ngày | Hồ sơ đơn vị chờ duyệt, báo cáo vi phạm | Quản trị ĐHĐN |
| Trước hạn nộp bài | Kiểm tra dung lượng, quét tệp, sẵn sàng gia hạn | TV1 và BTC |
| Trước khi phát hành | Sao lưu, chạy kiểm thử, thử trên staging | TV1 |
| Mỗi tháng | Thử khôi phục bản sao lưu, rà soát người có quyền quản trị | TV1 và Quản trị ĐHĐN |

*Lịch trực ngày và tháng là đề xuất, cần nhóm xác nhận.*

### 9.3. Khi có sự cố

| Sự cố | Xử lý ngay |
|---|---|
| Lỗi trước 20:00 | Hoãn phiên, báo người đăng ký, giữ quyền ưu tiên cho đợt sau |
| Lỗi sát hạn nộp | BTC gia hạn 24 giờ, chậm nhất 2 giờ sau hạn |
| Công bố kết quả lỗi | Hệ thống giữ dự thảo; kiểm tra nguyên nhân rồi công bố lại |
| Bản mới gây lỗi | Quay về phiên bản trước; nếu dữ liệu không tương thích thì khôi phục bản sao lưu |
| Nghi lộ dữ liệu | Khóa tài khoản liên quan, giữ nhật ký, báo TV1 và đầu mối ĐHĐN |

Mỗi sự cố có một issue ghi thời gian, ảnh hưởng, nguyên nhân và cách ngăn lặp lại.

## 10. Còn thiếu gì để vận hành thật

| Ưu tiên | Việc | Mã |
|---|---|---|
| 1 | Tiếp nhận máy chủ production, đăng nhập Google chính thức, sao lưu ngoài máy chủ | T-114 |
| 1 | Màn hình kiểm duyệt cho Quản trị | T-109 |
| 1 | Gửi lời nhắc trước phiên 15 phút; kế hoạch trực phiên đang coi là đã có | Chưa có mã task |
| 1 | Diễn tập với ít nhất 20 người và kiểm thử chấp nhận | T-135, T-137 |
| 2 | Đội tuyển thành viên | T-423 đến T-426 |
| 2 | Lưu trữ, chia nhóm, thống kê | T-421, T-422, T-427, T-428 |
| 2 | Cây đơn vị và phân cấp quyền | T-430 đến T-434 |
| 2 | Ban Tổ chức theo từng cuộc thi | T-435 đến T-439 |
| 3 | Trang chủ, liên trường tùy chọn, trang giới thiệu doanh nghiệp, email liên hệ cuộc thi | T-419, T-420, T-429, T-440 |

## 11. Câu hỏi cần chốt

| Câu hỏi | Người trả lời | Ảnh hưởng |
|---|---|---|
| Danh sách đơn vị cấp ĐHĐN và cấp trường gồm những đơn vị nào? | Đại diện Đoàn – Hội ĐHĐN | T-431 |
| Có cần chức năng tạm dừng đơn vị không? | Nhóm | Sau demo |
| Ai là Quản trị ĐHĐN khi vận hành thật? | ĐHĐN | Duyệt đơn vị, kiểm duyệt |
| Ai thu phí doanh nghiệp và mức giá bao nhiêu? | Nhóm và ĐHĐN | Mục 6.4 |
| Ai trực hệ thống sau ngày 09/01/2027? | Nhóm và ĐHĐN | Mục 9.2 |

## Nguồn trong dự án

- Quy tắc QT1–QT17 và trạng thái: [Phân tích yêu cầu](../design/01-phan-tich-yeu-cau.md)
- Triển khai, sao lưu, trực phiên: [05 · Triển khai và vận hành](05-trien-khai.md)
- Danh sách task: [02 · Tasks](02-tasks.md). T-419 đến T-440 là các task theo góp ý của thầy.
