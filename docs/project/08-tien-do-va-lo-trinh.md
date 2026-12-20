# 08 · Tiến độ UD_NEXUS đến demo 09/01/2027

**14/12/2026 · Còn 7 ngày đến MVP, 26 ngày đến demo.** Quỹ của Phú trong W2 (15–21/12) tăng từ 60 lên **100 giờ**. Cả nhóm có 190 giờ để xử lý 174 giờ việc mở, gồm cả tồn W1 và Realtime. Sau khi nhận 9 task (30 giờ), Phú có **79,5/100 giờ**, còn 20,5 giờ cho review, sửa lỗi và phát sinh.

**Ưu tiên ngày 15/12** là xử lý PR khung ứng dụng và bắt đầu T-032 → T-044 để Phú làm tiếp chuỗi mời giám khảo, phân công, chấm và xếp hạng. Giữ T-071 trong W2. Nếu tốc độ đóng task vẫn như tuần vừa qua, MVP có thể xong khoảng **26/12**, muộn 5 ngày.

## 1. Còn bao nhiêu để đạt từng mốc?

| Mốc | Hạn | Task đã đóng | Tỷ lệ theo task | Giờ còn mở riêng từng mốc | Giờ còn mở cộng dồn |
|---|---|---:|---:|---:|---:|
| M1 · Thiết kế | 07/12/2026 | 8/8 | 100% | 0 | 0 |
| M2 · MVP | 21/12/2026 | 26/72 | 36,1% | 159,5 | 159,5 |
| M3 · Mở rộng và Realtime | 04/01/2027 | 4/70 | 5,7% | 231,5 | 391 |
| M4 · Ổn định và demo | 09/01/2027 | 0/12 | 0% | 40 | 431 |
| **Toàn dự án** | | **38/162** | **23,5%** | **431** | |

Theo giờ ước lượng, nhóm đã đóng **117/548 giờ (21,4%)**. Riêng W1 còn 14 task (49,5 giờ) đến hạn hôm nay. W2 còn 36 task (124,5 giờ). Tổng hai tuần còn 174 giờ, gồm 159,5 giờ M2 và 14,5 giờ M3. Các con số này đã bao gồm phần tồn W1.

| Mốc | Đã đóng | Có PR mở | Chưa thấy PR mở, đủ phụ thuộc | Chưa thấy PR mở, còn phụ thuộc mở |
|---|---:|---:|---:|---:|
| M1 | 8 | 0 | 0 | 0 |
| M2 | 26 | 4 | 8 | 34 |
| M3 | 4 | 2 | 6 | 58 |
| M4 | 0 | 0 | 1 | 11 |
| **Tổng** | **38** | **6** | **15** | **103** |

Phân loại theo [kế hoạch](plan.json), [Issues](https://github.com/cat1454/UD_NEXUS/issues) và dòng `Closes` trong [PR mở](https://github.com/cat1454/UD_NEXUS/pulls). Mỗi task chỉ tính một lần. Phụ thuộc mở nghĩa là còn ít nhất một issue trong `depends` chưa đóng. Người phụ trách có thể đã làm một phần ở máy cá nhân. Hãy hỏi giờ còn thực tế trước khi đổi người.

### W1 · 25/39 task đã đóng, còn 49,5 giờ

Trong 129 giờ W1, nhóm đã đóng 79,5 giờ (61,6%). Bảng dưới ghi người xử lý theo [điều chỉnh #257](https://github.com/cat1454/UD_NEXUS/issues/257). Giữ nguyên người làm bốn PR hiện có.

| Trạng thái | Người xử lý | Task và bước tiếp theo | Giờ |
|---|---|---|---:|
| Đủ phụ thuộc | Phú | T-032 Outbox mở đường cho T-044. T-025 đăng ký đơn vị mở T-026 và góp phần mở T-059 | 8 |
| Đủ phụ thuộc | Ngọc | T-024 máy trạng thái và T-028 nhật ký kiểm toán. Ưu tiên T-024 để làm T-059 sau T-025 | 7 |
| Có PR | Thư, Tuyền | T-018 (#246) cần review. T-022 (#245) còn là bản nháp | 7,5 |
| Có PR | Phú, Ngọc | T-039 (#248) mở khung giao diện. T-152 (#254) mở luồng đề tài | 7,5 |
| Chờ API | Phú | T-019 chờ T-018, sau đó T-042 chờ T-019 | 5,5 |
| Chờ giao diện | Phú | T-040 chờ T-039. T-041 cần cả T-018 và T-039 | 7 |
| Chờ đăng ký | Ngọc | T-026 thẩm định chờ T-025 | 3 |
| Chờ schema | Tuyền | T-153 thuyết minh chờ T-152 | 4 |

**Tổng W1** gồm 4 task đủ phụ thuộc (15 giờ), 4 task có PR (15 giờ) và 6 task chờ (19,5 giờ). Trong 9 task chuyển cho Phú, 5 task thuộc W1 (T-019, T-025, T-040, T-041, T-042, tổng 16,5 giờ) và 4 task thuộc W2 (13,5 giờ).

### Sáu PR cần rà soát

| PR | Task | Giờ gốc | Việc được mở tiếp khi đủ phụ thuộc |
|---|---|---:|---|
| [#248](https://github.com/cat1454/UD_NEXUS/pull/248) | T-039 · Khung ứng dụng | 3,5 | Đăng nhập T-040, cổng T-041, đội T-052 |
| [#246](https://github.com/cat1454/UD_NEXUS/pull/246) | T-018 · API cổng cuộc thi | 3,5 | Chi tiết T-019 và giao diện T-041 |
| [#245](https://github.com/cat1454/UD_NEXUS/pull/245) | T-022 · Gia nhập đội **(bản nháp)** | 4 | Tuyền hoàn thiện bản nháp trước khi review, sau đó T-052 và T-053 |
| [#254](https://github.com/cat1454/UD_NEXUS/pull/254) | T-152 · Schema đề tài | 4 | Thuyết minh T-153 và tuyển cộng sự T-154 |
| [#239](https://github.com/cat1454/UD_NEXUS/pull/239) | T-067 · Đăng ký phiên | 4 | Kiểm tra luồng đăng ký với Worker T-068 đã đóng |
| [#253](https://github.com/cat1454/UD_NEXUS/pull/253) | T-070 · Phòng realtime | 4 | Bảo lưu kết nối và câu hỏi gợi mở T-071 |

## 2. Phân công để giữ mốc MVP

Áp dụng quỹ mới riêng cho W2. Bốn thành viên còn lại giữ quỹ theo [phân công gốc](03-phan-cong.md). Tải dưới đây gồm toàn bộ việc đến hạn 21/12, kể cả 14,5 giờ Realtime của Phú. Sáu PR đang mở giữ nguyên tác giả và được tính đủ giờ trong cột “Sau chuyển”.

| Thành viên | Quỹ W2 | Trước chuyển | Chuyển (+ nhận / − giao) | Sau chuyển | Dư (+) / thiếu (−) | Nếu 6 PR đã xong |
|---|---:|---:|---:|---:|---:|---:|
| Phú · TV1 | 100 | 49,5 | +30 | 79,5 | 20,5 | 68 |
| Tuyền · TV2 | 30 | 38 | 0 | 38 | −8 | 34 |
| Ngọc · TV3 | 30 | 46,5 | −17,5 | 29 | 1 | 25 |
| Thư · TV4 | 15 | 22 | −9,5 | 12,5 | 2,5 | 9 |
| Đạt · TV5 | 15 | 18 | −3 | 15 | 0 | 15 |
| **Tổng giờ** | **190** | **174** | **0** | **174** | **16** | **151** |

**Tuyền giữ T-055 và T-057** theo phân công gốc. Tải 38 giờ vượt quỹ W2 8 giờ theo ước lượng ban đầu. Nếu T-022 đã xong, tải còn 34 giờ. Cần đối chiếu phần đã làm khi họp để đánh giá khả năng hoàn thành T-058 và T-074 đúng hạn.

### 9 task chuyển cho Phú trong báo cáo W2

Trong 9 task chuyển cho Phú, **T-025 có thể bắt đầu ngay** (4 giờ). Tám task còn lại (26 giờ) gồm bốn task W1 chờ API và giao diện ở bảng trên, cùng T-061–064 chờ lần lượt T-044 → T-061 → T-062 → T-063.

Ưu tiên theo số task W1–W2 còn mở phụ thuộc trực tiếp hoặc gián tiếp vào từng việc. Mỗi task phía sau chỉ đếm một lần trong mỗi chuỗi. Các chuỗi có thể trùng nhau nên không cộng các số này. Ba điểm nghẽn **T-032 (18), T-044 (17), T-039 (9)** đã thuộc Phú. T-018, T-022 và T-152 đã có PR nên giữ người đang làm.

| Chuyển từ | Task Phú nhận | Giờ | Tác động và cách bàn giao |
|---|---|---:|---|
| Ngọc | T-061 → T-062 → T-063 → T-064 | 13,5 | Lần lượt ảnh hưởng 13, 11, 10 và 6 task. Phú nối T-044 đến T-065. Báo Thư khi xong T-061 và báo nhóm giao diện khi xong T-063 |
| Ngọc | T-025 đăng ký đơn vị | 4 | 7 task phụ thuộc. Làm sớm song song với T-024 của Ngọc để mở T-026 và T-059 |
| Thư | T-019 API chi tiết, T-041 danh sách, T-042 chi tiết | 9,5 | T-019 mở T-042 sau khi xong T-018. T-041 chờ T-018 và T-039. Phú nhận trọn phần tích hợp để Thư giữ T-018, T-050, T-154 và T-185 |
| Đạt | T-040 đăng nhập và chấp thuận | 3 | Chờ T-039. Bàn giao màn hình đã kiểm tra tiếp cận để Đạt chạy T-081 |

**Tránh dồn hàng chờ vào Phú.** T-024 còn ảnh hưởng 5 task nhưng Ngọc có thể làm ngay song song với Phú. Ngọc giữ T-026, T-028, T-059, T-060, T-076 và T-077. Đạt giữ T-079, T-080 và E2E. T-041 và T-042 có thể chờ khi chuỗi chấm thi cần xử lý. Tối đa hai việc đang làm mỗi người, kể cả PR cần sửa. Chốt giờ đã làm với người bàn giao trước khi bắt đầu để tránh làm trùng.

Phú còn 65 giờ MVP và 14,5 giờ Realtime trước khi trừ PR. Giữ T-069 và T-071 đúng W2, làm T-071 sau T-070. W3 giữ 116,5/150 giờ, Phú 46/60 giờ. Phân công điều chỉnh ở đây chưa được đồng bộ vào `plan.json` hay GitHub.

### Chuỗi quyết định thời điểm chạy E2E

Chuỗi phụ thuộc mở dài nhất tới [T-081](https://github.com/cat1454/UD_NEXUS/issues/81) cần **35 giờ** nối tiếp theo ước lượng, chưa tính chờ review. Bắt đầu T-032 ngay khi có chỗ làm việc. Nếu một mắt xích trễ hơn một ngày, TV1 điều phối lại theo [quy trình xử lý trễ](04-phuong-phap.md).

```mermaid
flowchart LR
    A["032 Outbox"] --> B["044 Thông báo"] --> C["061 Mời giám khảo"]
    C --> D["062 Phân công"] --> E["063 Chấm điểm"] --> F["064 Xếp hạng"]
    F --> G["065 Công bố"] --> H["066 Kết quả lớp 2"] --> I["078 Giao diện"] --> J["081 E2E"]
    G --> K["073 Kết quả lớp 1"] --> I
```

Đạt kiểm tra cả các nhánh song song trước khi chạy T-081. Còn 11 đầu vào trực tiếp mở, gồm T-040, T-052, T-058, T-065, T-074, T-077, T-078 và T-183–186. T-043 đã đóng.

## 3. Lịch kiểm tra đến ngày demo

| Ngày | Ai theo dõi | Kết quả cần thấy khi họp |
|---|---|---|
| 14–15/12 | Phú và cả nhóm | Rà sáu PR, bàn giao 9 task. Phú ưu tiên T-032, T-025 rồi T-044. Ngọc làm T-024, Thư chốt T-018, Tuyền chốt T-022, Đạt làm T-079 |
| 16–17/12 | Phú, Ngọc và Tuyền | Phú bắt đầu T-061 ngay khi T-044 xong. Tuyền làm T-055 để mở T-074 và hoàn tất cả T-055, T-057 trước T-058. Ngọc triển khai T-026 và T-059–060 |
| 18–19/12 | Phú và nhóm giao diện | Phú chốt T-062–064, T-040 và cổng T-019/041/042. Ngọc, Tuyền, Thư, Đạt tích hợp T-077, T-183, T-185, T-186 theo từng API. Phú làm T-184 sau T-065. Rà T-153–154 |
| 20–21/12 | Đạt và Phú | Kiểm tra hai lớp kết quả, chạy T-081 trên CI, đối chiếu staging và ca kiểm thử quy tắc trước khi chốt M2 |
| 22–28/12 | Phú và nhóm | Kiểm tra hai kiểu phòng, mất kết nối, lựa chọn cuối phiên, kiểm duyệt, Bảng tin, tải tệp, cố vấn và luồng xét duyệt NCKH |
| 29/12–04/01 | Phú, Tuyền và nhóm | Hoàn tất Lab-to-Market, E2E hai kiểu phòng T-116, tải, bảo mật, khôi phục và production. Tính cả ngày nghỉ 01/01 trong quỹ 125 giờ |
| 05–08/01 | Phú và Đạt | Phát hành T-131, diễn tập T-135, nghiệm thu T-137/165/166, sửa lỗi và chạy thử kịch bản T-140 |
| 09/01 | Cả nhóm | Demo bản đã diễn tập, chuẩn bị sẵn slide và video dự phòng |

### Bằng chứng cần có trước khi đóng mốc

- **M1 đã đóng** trên [GitHub Milestones](https://github.com/cat1454/UD_NEXUS/milestones?state=closed), đủ 8 issue. Xem [điều kiện nghiệm thu từng mốc](01-milestones.md).
- **M2 còn mở.** [CI của develop](https://github.com/cat1454/UD_NEXUS/actions/runs/49242131234) đã đạt ở `b933660`. [Bộ E2E](../../apps/web/e2e/) hiện có kiểm tra cơ bản, giao diện, tiếp cận và header bảo mật. T-081 vẫn cần chạy từ đăng nhập giả lập qua lập đội, nộp bài, khai báo xung đột, phân công, chấm và khóa điểm đến xem cả hai lớp kết quả.
- **Staging cần xác nhận lại.** T-048 đã đóng. [Lần triển khai 11/12](https://github.com/cat1454/UD_NEXUS/actions/runs/48801976027) thành công, [lần ứng với b933660](https://github.com/cat1454/UD_NEXUS/actions/runs/49242131238) còn chờ khi lấy số liệu. Phú kiểm tra trạng thái triển khai và phiên bản đang chạy trước buổi nghiệm thu.
- **Quy tắc M2.** Trong các tệp `*.test.ts` có nhắc trực tiếp QT1, QT2, QT3, QT9. Chưa thấy nhãn QT7, QT8, QT10 trong tập tệp này. Đạt đối chiếu tên và kết quả từng ca hợp lệ, vi phạm cho cả bảy quy tắc. Tìm theo nhãn chưa đủ kết luận độ bao phủ.
- **M3 còn mở.** Cần đối chiếu 65 chức năng, hai loại ca cho QT1–QT17, báo cáo 1.000 kết nối WebSocket với p95 tin nhắn dưới 500 ms, không còn lỗi bảo mật Critical/High, biên bản khôi phục và hướng dẫn vận hành production.
- **M4 còn mở.** Cần v1.0.0 trên production, biên bản nghiệm thu theo mục 7 đặc tả, diễn tập với ít nhất 20 người và chạy trọn kịch bản demo một lần.

## 4. Ba kịch bản về đích

Từ 08/12 đến lúc chốt ngày 14/12, nhóm đóng 30 task tương đương 96 giờ ước lượng. Dự báo lấy giờ mở cộng dồn chia cho tốc độ tuần, nhân 7 và làm tròn lên theo ngày từ cuối 14/12. Giả định nhóm ưu tiên mốc gần nhất và làm đều. Đây là dự báo khối lượng, chưa bảo đảm ngày nghiệm thu.

| Kịch bản | MVP | Xong M3 | Xong M4 | Điều kiện và rủi ro |
|---|---|---|---|---|
| Giữ 96 giờ/tuần | 26/12 | 12/01 | 15/01 | Trễ lần lượt 5, 8 và 6 ngày. Báo nhóm ngay nếu chưa tăng được tốc độ |
| Cân bằng người, tận dụng PR đang làm | 21/12 | 06/01 | 08/01 | W2 đóng đủ 174 giờ gốc gồm 23 giờ từ sáu PR và 151 giờ còn lại. Sau đó giả định đạt 100 giờ/tuần. M3 lấn hai ngày diễn tập, cần ưu tiên kiểm thử sớm để kịp demo 09/01 |
| Giữ đủ từng hạn | 21/12 | 04/01 | 09/01 | Sau W2 như trên, đóng tiếp 217 giờ trong W3–W4 (116,5 và 100,5), rồi 40 giờ W5. Phải xác nhận đủ bằng chứng ở từng mốc |

Để đóng 431 giờ trong 26 ngày cần trung bình **116 giờ/tuần**, tăng khoảng **21%**. Riêng đến 04/01 cần hơn **130 giờ/tuần** tính từ 15/12. Quỹ W2–W4 là 465 giờ cho 391 giờ mở, dư 74 giờ trước review và sửa lỗi. Quỹ W5 không bù được việc trễ M3 nếu vẫn giữ hạn 04/01.

## 5. Cập nhật trong buổi họp

- [ ] TV1 ghi ngày, commit `develop`, kết quả CI và staging. Đối chiếu 162 mã `issue` trong kế hoạch với GitHub, loại PR và issue ngoài kế hoạch khỏi tổng task.
- [ ] Mỗi người báo task vừa đóng, giờ còn thực tế, PR cần review, phụ thuộc đang chờ và người hỗ trợ. Phân biệt giờ ước lượng gốc với giờ còn do thành viên báo.
- [ ] Cộng lại giờ mở theo mốc và người, so với quỹ còn lại. Tính tốc độ bảy ngày gần nhất theo `closed_at` giờ Việt Nam. Cập nhật dự báo và ghi quyết định điều phối.
- [ ] Đạt gắn liên kết kết quả kiểm thử còn thiếu. TV1 chỉ xác nhận mốc khi đủ bằng chứng. Nếu đổi kế hoạch chính thức, làm theo [quy trình GitHub](07-github.md).

| Ngày | Đã đóng | Giờ mở | Thay đổi hoặc quyết định cần chốt |
|---|---:|---:|---|
| 14/12/2026 | 38/162 | 431 | Lần đầu đối chiếu. Phương án ban đầu dùng quỹ 60 giờ cho Phú |
| 14/12/2026 | 38/162 | 431 | Nâng quỹ W2 của Phú lên 100 giờ, chuyển 11 task (38 giờ) và giữ T-071 trong W2 |
| 14/12/2026 | 38/162 | 431 | Điều chỉnh #257 · Tuyền giữ T-055 và T-057. Phú nhận 9 task (30 giờ). Tổng tải nhóm giữ nguyên. |
