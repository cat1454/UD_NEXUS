## Nội dung

<!-- 1 PR = 1 issue (nhánh chuẩn: <loại>/<số-task>-<mô-tả-tiếng-Anh>). Viết tối thiểu 1–2 câu tóm tắt PR này làm gì và vì sao. -->

Closes #

**Task:** T-
**Chức năng / quy tắc liên quan:** <!-- ví dụ U05, QT3 -->

## Cách kiểm tra

<!-- Ghi rõ từng bước để người review tự kiểm tra trên máy cá nhân hoặc staging (lệnh chạy, đường dẫn, tài khoản thử...). -->

1. 
2. 

## Ảnh chụp minh chứng (Bắt buộc)

<!-- Kéo-thả trực tiếp ít nhất 1 ảnh chụp vào đây (CI sẽ chặn merge nếu thiếu ảnh!):
- Với PR có giao diện (FE / Full-stack): ảnh chụp màn hình thực tế (375 px cho SV hoặc 1280 px cho BTC/GK/Admin).
- Với PR Backend / Hạ tầng / Tài liệu: ảnh chụp kết quả chạy pass bộ test trên terminal, Swagger/Postman response hoặc bản xem trước tài liệu. -->



## Quy tắc Review chéo & Approve

<!-- Hệ thống tự động gắn người review và chặn merge qua workflow `pr-gate`:
- Chỉ 3 thành viên được quyền review & approve: Phú (@cat1454 · TV1), Tuyền (@lacachua · TV2), Ngọc (@hmngoc476 · TV3).
- PR của Thư (@ntthuw · TV4): bắt buộc Tuyền (@lacachua) review chéo + Phú (@cat1454) approve chốt.
- PR của Đạt (@tranhuudat1809-tech · TV5): bắt buộc Ngọc (@hmngoc476) review chéo + Phú (@cat1454) approve chốt.
- PR của Tuyền (@lacachua · TV2): bắt buộc Ngọc (@hmngoc476) review chéo + Phú (@cat1454) approve chốt.
- PR của Ngọc (@hmngoc476 · TV3): bắt buộc Tuyền (@lacachua) review chéo + Phú (@cat1454) approve chốt.
- PR của Phú (@cat1454 · TV1): bắt buộc Tuyền (@lacachua) hoặc Ngọc (@hmngoc476) review chéo & approve. -->

## Definition of Done

- [ ] Đạt tiêu chí hoàn thành trong issue và tự kéo trạng thái issue sang **In review**
- [ ] Tên nhánh đúng chuẩn `<loại>/<số-task>-<mô-tả-tiếng-Anh>`, commit bằng đúng tài khoản GitHub đã khai
- [ ] Có test (đơn vị / tích hợp / E2E); QT liên quan có ca hợp lệ và ca vi phạm
- [ ] CI xanh (`plan-check`, `pr-body-and-image`, `pr-cross-review`)
- [ ] Đầu vào kiểm tra bằng Zod; lỗi có hướng dẫn khắc phục (`hint`)
- [ ] Không có bí mật, không có `console.log` gỡ lỗi
- [ ] Giao diện (nếu có): đạt WCAG 2.2 AA (axe), chạy tốt ở màn hình 375 px
- [ ] OpenAPI cập nhật; quyết định kỹ thuật mới đã ghi vào `docs/project/06-tradeoff.md`
