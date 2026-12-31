# Design system UD_NEXUS

Chuẩn giao diện dùng chung cho cả nhóm. Biến CSS nằm trong [`tokens.css`](tokens.css); danh sách màn hình nằm trong [`data/ui.json`](data/ui.json) (Tab 5 của sheet thiết kế); wireframe low-fi nằm trong [`wireframes/`](wireframes/index.html).

## 1. Nguyên tắc

1. **Mobile-first cho sinh viên, desktop-first cho người vận hành.** Khách và Sinh viên chủ yếu dùng điện thoại (khung 375 px). BTC, Giám khảo, Cố vấn, Admin và màn hình soạn/nộp bài làm việc trên máy tính (khung 1280 px).
2. **Ẩn danh là mặc định.** Trong Phiên ghép đội và Bảng tin, không có ảnh đại diện, tên thật hay trường; chỉ có bí danh.
3. **Không chỉ dựa vào màu.** Mọi trạng thái (đếm ngược sắp hết, danh sách kiểm tra tiền nộp, huy hiệu) có biểu tượng và chữ đi kèm.
4. **Lỗi phải chỉ cách sửa.** Hiển thị `message` và `hint` từ API, kèm nút thử lại khi hợp lý.
5. **Không có AI.** Nội dung tự động (câu hỏi gợi mở, nhắc giờ) gắn nhãn "Hệ thống".

## 2. Màu

Tông xanh và vàng lấy theo trang [udn.vn](https://www.udn.vn/) của Đại học Đà Nẵng: xanh tên trường `#0155AE`, xanh đậm `#0A4572`, vàng nhấn `#F6CE2E`.

Tỷ lệ tương phản tính theo công thức WCAG 2.x, so với nền trắng `#FFFFFF` trừ khi ghi khác. Chữ thường cần ≥ 4,5:1; chữ lớn (≥ 24 px, hoặc ≥ 18,66 px đậm) và viền thành phần điều khiển cần ≥ 3:1.

| Token                    | Hex       | Tương phản | Dùng cho                                                     |
| ------------------------ | --------- | ---------: | ------------------------------------------------------------ |
| `--color-primary`        | `#0155AE` |     7,21:1 | Liên kết, nền nút chính (chữ trắng 7,21:1), vòng focus       |
| `--color-primary-hover`  | `#0A4572` |     9,97:1 | Hover nút chính; chữ trên `--color-primary-subtle` (8,89:1)  |
| `--color-primary-subtle` | `#EAF3FD` |          — | Nền chọn, nền huy hiệu thông tin                             |
| `--color-cta`            | `#0A4572` |     9,97:1 | Nút CTA hành động chính, đầu đậm của nền chân trang          |
| `--color-cta-hover`      | `#083657` |    12,53:1 | Hover nút CTA hành động chính                                |
| `--color-footer-end`     | `#0D5A8C` |     7,35:1 | Đầu sáng của nền chân trang, chuyển từ `--color-cta`         |
| `--color-accent`         | `#F6CE2E` |          — | Vàng nhấn: trang trí, hoặc chữ trên `--color-cta` (6,54:1)   |
| `--color-hero-bg`        | `#EAF3FD` |          — | Nền Hero Banner & Header trang chi tiết                      |
| `--color-success`        | `#15803D` |     5,02:1 | Chữ/biểu tượng thành công; 4,79:1 trên `#F0FDF4`             |
| `--color-warning`        | `#92400E` |     7,09:1 | Chữ cảnh báo (đếm ngược < 72 giờ); 6,84:1 trên `#FFFBEB`     |
| `--color-warning-strong` | `#B45309` |     5,02:1 | Viền/biểu tượng cảnh báo                                     |
| `--color-danger`         | `#B91C1C` |     6,47:1 | Lỗi, nút nguy hiểm (chữ trắng 6,47:1); 5,91:1 trên `#FEF2F2` |
| `--color-info`           | `#0E7490` |     5,36:1 | Thông tin trung tính; 5,15:1 trên `#ECFEFF`                  |
| `--color-system`         | `#6D28D9` |     7,10:1 | Nhãn "Hệ thống"; 6,48:1 trên `#F5F3FF`                       |
| `--color-text`           | `#0F172A` |    17,85:1 | Chữ chính                                                    |
| `--color-text-muted`     | `#475569` |     7,58:1 | Chữ phụ; 6,92:1 trên `#F1F5F9`                               |
| `--color-border-control` | `#64748B` |     4,76:1 | Viền ô nhập, checkbox, nút phụ                               |
| `--color-border`         | `#CBD5E1` |     1,48:1 | Chỉ làm đường chia trang trí, **không** làm viền ô nhập      |

Trên nền trang `#F8FAFC`, các màu chữ vẫn ≥ 4,5:1 (thấp nhất là success 4,79:1).

## 3. Kiểu chữ

- Phông: **Plus Jakarta Sans** (variable font, dùng cho tiêu đề `h1–h4` và số nổi bật `.ui-num`) kết hợp **Be Vietnam Pro** (`400, 500, 600, 700` cho thân bài & UI, thiết kế riêng cho tiếng Việt), tự host qua `next/font`, dự phòng `system-ui`. Mã mời và số liệu dùng **JetBrains Mono** (`400, 500, 600`, `--font-mono`).
- Thang cỡ: 12 / 14 / **16 (thân bài, ô nhập)** / 18 / 20 / 24 / 30 px. Ô nhập không nhỏ hơn 16 px để iOS không tự phóng to.
- Giãn dòng 1,6 cho thân bài (chữ có dấu chồng cần dòng thoáng), 1,3 cho tiêu đề.
- Độ đậm: 400, 500, 600, 700. Không viết hoa toàn bộ câu.

## 4. Khoảng cách, bo góc, đổ bóng

- Khoảng cách theo bội số 4 px: 4, 8, 12, 16, 20, 24, 32, 40, 48.
- Bo góc: 4 px (huy hiệu), 8 px (nút, ô nhập, thẻ), 12 px (hộp thoại), tròn hoàn toàn (avatar bí danh, chip).
- Đổ bóng: `sm` cho thẻ, `md` cho menu thả xuống, `lg` cho hộp thoại.

## 5. Breakpoint và bố cục

| Tên        | Từ      | Bố cục                                                      |
| ---------- | ------- | ----------------------------------------------------------- |
| (mặc định) | 0       | Một cột, thanh điều hướng dưới đáy, lề 16 px                |
| `sm`       | 640 px  | Thẻ 2 cột                                                   |
| `md`       | 768 px  | Thanh điều hướng trên, lưới 2–3 cột                         |
| `lg`       | 1024 px | Thanh bên trái cho vai trò quản trị, bố cục 60/40 dùng được |
| `xl`       | 1280 px | Khung chuẩn desktop, nội dung tối đa 1200 px                |

Bố cục **60/40** (rà soát B05, chấm điểm J03): trái 60% xem tài liệu, phải 40% nhận xét/chấm; dưới `lg` chuyển thành hai tab.

## 6. Component

Mỗi component có đủ trạng thái: mặc định, hover, focus (vòng 3 px `--color-focus`, cách 2 px), active, disabled, loading. Vùng bấm tối thiểu 24×24 px; trên di động dùng 44×44 px.

| Component                       | Quy tắc                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Nút**                         | Chính (nền primary, chữ trắng), Phụ (viền `--color-border-control`), Nguy hiểm (nền danger), Văn bản. Loading: giữ nhãn, thêm biểu tượng quay, `aria-busy="true"`, khóa nhấn lặp. Disabled: luôn kèm lý do bên cạnh, không chỉ làm mờ.                                                                                                                                                                                                                                                                     |
| **Ô nhập**                      | Nhãn luôn hiển thị phía trên (không dùng placeholder thay nhãn); viền `--color-border-control`; lỗi hiển thị dưới ô, liên kết `aria-describedby`, viền chuyển danger kèm biểu tượng. Bộ đếm ký tự cho ô 250/300 ký tự.                                                                                                                                                                                                                                                                                     |
| **Ô chọn (`SelectField`)**      | Nhãn phía trên, viền `--color-border-control`, chữ 16 px, vùng bấm ≥ 44 px, mũi tên chevron SVG cách viền phải 14 px (`app/select.css`). Trình duyệt hỗ trợ `appearance: base-select` hiện popup Mẫu A ở Top Layer (bo `--radius-md`, đổ bóng `--shadow-md`, mục chọn nền `--color-primary-subtle` + chữ `--color-primary-hover` + dấu tick); trình duyệt cũ giữ trigger đồng nhất và dùng popup gốc của hệ điều hành. Lỗi liên kết `aria-describedby` giống Ô nhập.                                       |
| **Ô mã mời**                    | Hiển thị `K7X-P3M` cỡ 24 px phông đơn cách; nút Sao chép mã, Sao chép đường dẫn, Tạo lại mã (hộp thoại xác nhận). Ô nhập mã: 1 ô duy nhất (không tách 6 ô), tự chuẩn hóa chữ thường/dấu cách/gạch ngang, `autocomplete="one-time-code"` tắt, `inputmode="text"`.                                                                                                                                                                                                                                           |
| **Thẻ cuộc thi**                | 4 chỉ số: tên, đếm ngược đăng ký, yêu cầu liên trường, giờ Phiên ghép đội kế tiếp. Cả thẻ là một liên kết; nút bên trong (nếu có) tách vùng bấm.                                                                                                                                                                                                                                                                                                                                                           |
| **Huy hiệu trạng thái**         | Một màu cho mỗi nhóm nghĩa, luôn có chữ. Xanh lá (success): ELIGIBLE, SUBMITTED, PUBLISHED, RESULTS_PUBLISHED, ACCEPTED, APPROVED, LOCKED (điểm). Vàng (warning): RECRUITING, LINK_FIX_REQUIRED, PENDING, NEEDS_INFO, STAGED, RESULTS_STAGED. Đỏ (danger): REJECTED, SUSPENDED, AUTO_HIDDEN, ELIMINATED. Xanh dương (info): DRAFT, OPEN, UPCOMING, JUDGING, UNDER_REVIEW. Xám (muted): CLOSED, EXPIRED, ARCHIVED, WITHDRAWN. Nhãn hiển thị bằng tiếng Việt, ví dụ RECRUITING → "Đang tìm thêm thành viên". |
| **Bảng**                        | Tiêu đề dính khi cuộn (không che focus của hàng); hàng chọn được bằng bàn phím; dưới `md` chuyển thành danh sách thẻ.                                                                                                                                                                                                                                                                                                                                                                                      |
| **Đồng hồ đếm ngược**           | Dựa trên `serverTime`. Từ 72 giờ trở lên ghi `Còn 11 ngày`, từ 24 đến 72 giờ ghi `Còn 2 ngày 5 giờ`, dưới 24 giờ ghi `Còn 05:12` (giờ:phút). Dưới 72 giờ (cuộc thi) hoặc 60 giây cuối (phiên): chữ warning + biểu tượng đồng hồ. `aria-live="polite"` chỉ thông báo theo mốc, không đọc từng giây.                                                                                                                                                                                                         |
| **Thông báo lỗi**               | Khối gồm biểu tượng, tiêu đề ngắn, `hint` từ API, nút Thử lại (nếu lỗi tạm thời). Chỉ lỗi hệ thống (5xx) kèm mã tham chiếu nhỏ để báo lỗi. `role="alert"` cho lỗi chặn thao tác. Lỗi thao tác thoáng qua (thao tác quá nhanh, mất mạng) dùng `ActionError`: hiện nổi, không đẩy trang, tự ẩn sau 8 giây hoặc khi hết thời gian chờ, dừng khi rê chuột hoặc focus. Lỗi tải trang, lỗi trong hộp thoại và lỗi cần xử lý nằm tại chỗ.                                                                         |
| **Hộp thoại**                   | Khóa focus bên trong, Esc để đóng, trả focus về nút mở; hộp thoại không thể hoàn tác (công bố kết quả, khóa điểm, xóa tài khoản) yêu cầu nút xác nhận có nhãn rõ hậu quả. Biểu mẫu còn nội dung chưa lưu thì hỏi lại trước khi rời trang (`UnsavedChangesGuard`). Lý do khóa nút chiếm một dòng phía trên các nút, để nút không dịch chỗ khi lý do mất đi.                                                                                                                                                 |
| **Tin nhắn trò chuyện**         | Bí danh + giờ; tin của mình căn phải; tin hệ thống căn giữa, nền `--color-system-subtle`, nhãn "Hệ thống", không có nút trả lời. Menu từng tin: Ghim (phòng ghép đội), Báo cáo, Chặn bí danh.                                                                                                                                                                                                                                                                                                              |
| **Thẻ lựa chọn cuối phiên**     | Nhóm nút radio lớn (≥ 44 px), mỗi lựa chọn có mô tả hậu quả một dòng; không hiển thị lựa chọn của bên kia.                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Danh sách kiểm tra tiền nộp** | Mỗi mục: biểu tượng (✓ / ! / ✕) + chữ trạng thái + hướng dẫn sửa.                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## 7. Chuyển động

- Thời lượng 120–200 ms, chỉ dùng cho phản hồi (hover, mở menu). Không có hoạt ảnh tự chạy quá 5 giây.
- `prefers-reduced-motion: reduce` đặt mọi thời lượng về 0 (đã có trong `tokens.css`).

## 8. Checklist WCAG 2.2 AA cho mỗi màn hình

- [ ] Tương phản chữ ≥ 4,5:1, viền điều khiển ≥ 3:1 (dùng token, không tự đặt màu).
- [ ] Vùng bấm ≥ 24×24 px (SC 2.5.8); 44×44 px trên di động.
- [ ] Focus luôn nhìn thấy và không bị thanh dính, toast, hộp thoại che (SC 2.4.11).
- [ ] Không thao tác nào chỉ làm được bằng kéo thả (SC 2.5.7): xếp lịch, phân công, chấm điểm đều có nút/danh sách.
- [ ] Không bắt nhập lại thông tin đã nhập trong cùng luồng (SC 3.3.7): trường/MSSV khai báo một lần.
- [ ] Trợ giúp (liên kết Hướng dẫn, liên hệ BTC) ở cùng vị trí trên mọi trang (SC 3.2.6).
- [ ] Đăng nhập không cần nhớ mật khẩu (SC 3.3.8 — đạt nhờ OAuth).
- [ ] Trạng thái động (tự lưu, tin nhắn mới, đếm ngược) thông báo qua `aria-live` phù hợp.
- [ ] Kiểm bằng axe không còn lỗi nghiêm trọng; thử bằng bàn phím và trình đọc màn hình (NVDA hoặc VoiceOver).
- [ ] Tương phản cao (`forced-colors`): trạng thái chỉ thể hiện bằng nền vẫn nhìn ra. Mục đang chọn khai báo `aria-selected`, `aria-pressed` hoặc `aria-current`; thanh tiến độ và cột biểu đồ dùng lớp `ui-bar-track`, `ui-bar-fill`; công tắc dùng `ui-switch-track`, `ui-switch-knob` (`globals.css`).

## 9. Dùng với Tailwind

Web dùng Tailwind CSS 4 (cấu hình bằng CSS, không có `tailwind.config.ts`). `apps/web/app/globals.css` nạp `app/tokens.css` (bản sao y nguyên của tệp này; test `components/ui/ui.test.tsx` báo lỗi nếu hai tệp lệch nhau, nên sửa token thì sửa cả hai) rồi ánh xạ token vào theme bằng `@theme inline reference`:

```css
@theme inline reference {
  --color-primary: var(--color-primary); /* → bg-primary, text-primary, border-primary */
  --color-muted: var(--color-text-muted); /* → text-muted */
  --color-hero: var(--color-hero-bg); /* → bg-hero */
  --min-height-target: var(--target-min); /* → min-h-target (24 px) */
  --min-height-touch: var(--target-touch); /* → min-h-touch (44 px) */
  /* … đủ danh sách trong globals.css */
}
```

`inline reference` cho lớp tiện ích đọc thẳng `var(--color-…)` của `tokens.css` mà Tailwind không sinh thêm biến trùng tên. Cỡ chữ (`--text-*`), giãn dòng (`--leading-*`), bo góc (`--radius-*`), đổ bóng (`--shadow-*`) trùng tên biến của Tailwind nên `tokens.css` ghi đè trực tiếp: `rounded-md` là 8 px, `leading-normal` là 1,6. Thời lượng chuyển động dùng cú pháp biến: `duration-(--duration-fast)`.

Breakpoint giữ mặc định Tailwind (`sm` 640, `md` 768, `lg` 1024, `xl` 1280), trùng bảng ở mục 5. Component nền nằm ở `apps/web/components/ui` (Nút, Ô nhập, Thẻ, Huy hiệu trạng thái, Bảng); trang mẫu ở `/design-system`.

## 10. Điều chỉnh sau rà soát T-007 (tham khảo bố cục học thuật tối giản)

- **Hệ thị giác tương phản cao:** Nền chính `#FFFFFF`, Hero Banner / Header chi tiết dùng `--color-hero-bg` (`#EAF3FD`), nút hành động chính dùng `--color-cta` (`#0A4572`, tương phản 9,97:1) để phân tách rõ với liên kết thương hiệu `--color-primary`.
- **Trang danh sách trên desktop (`SC-01`, `SC-42`):** Bố cục 2 cột (cột lọc bên trái 20–25% có ô _Tìm nhanh_ cho danh sách dài + danh sách **Thẻ ngang** bên phải 75–80%) kèm nút chuyển chế độ **`Thẻ` | `Bảng`**; trên di động (`< md`) tự thu gọn về danh sách thẻ 1 cột.
- **Thẻ ngang có thanh tiến trình hạn nộp:** Cột phải thẻ hiển thị đếm ngược + thanh tiến trình siêu mảnh đổi sang sắc thái cảnh báo (`--color-warning-strong`) khi `< 72 giờ`, luôn đi kèm biểu tượng đồng hồ và chữ (WCAG 2.2 SC 1.4.1).
- **Trang chi tiết 65/35 (`SC-02`, `SC-43`):** Header Banner xanh băng nhạt; cột trái 65% trình bày nội dung chuyên sâu, cột phải 35% cố định thẻ CTA và bảng Tóm lược Key–Value.
- **Khối Thông tin nội bộ (Gated Content):** Dùng chung cho các khu vực giới hạn quyền (`SC-04` trích đoạn Khách, `SC-42` lời mời NCKH trước khi chấp nhận, `SC-47` cô lập tệp/điểm nguồn theo QT16) với khung viền nét đứt, biểu tượng ổ khóa, mô tả ngắn lý do và nút hành động tương ứng.

## 11. Quy tắc bổ sung sau review UI ngày 12/12 (T-240)

Áp dụng cho wireframe và cho mọi màn code từ M2. Nếu mục này mâu thuẫn với các mục trên thì theo mục này.

- **Thứ bậc nút.** Mỗi màn có tối đa một nút CTA xanh đậm (`--color-cta`), dành cho hành động quyết định: nộp bài, công bố kết quả, lập đội, xác nhận lựa chọn cuối phiên, ghi kết luận nghiệm thu. Các hành động chính còn lại (tìm kiếm, gửi, lưu, gia nhập, phê duyệt từng mục) dùng nút chính xanh (`--color-primary`). Hành động phụ dùng nút viền hoặc nút văn bản.
- **Nút nguy hiểm có hai biến thể.** Nền đỏ (`--color-danger`, chữ trắng) chỉ dùng cho nút xác nhận cuối cùng trong hộp thoại của thao tác không hoàn tác. Viền đỏ (nền trắng, viền và chữ `--color-danger`) dùng cho nút mở hộp thoại đó hoặc thao tác làm lại được: Rời phòng, Rời kênh, Trả về bản nháp, Khóa tài khoản. Component `Button` trong `apps/web` chưa có biến thể viền đỏ; bổ sung khi màn đầu tiên cần.
- **Màu tím chỉ dành cho "Hệ thống".** `--color-system` chỉ dùng cho tin nhắn và nhãn "Hệ thống". Thẻ phân loại (lĩnh vực, tên cuộc thi, loại cuộc thi) dùng xám trung tính.
- **Huy hiệu trạng thái** theo đúng bảng ở mục 6: nền nhạt, không viền, bo 4 px, luôn có biểu tượng (✓ xanh lá, ⚠ vàng, ✕ đỏ, ⓘ xanh ngọc `--color-info`, • xám) và nhãn tiếng Việt. Không dùng mã trạng thái tiếng Anh (`DRAFT`, `CLOSED`, `ACCEPTED`) làm nhãn. Xanh `--color-primary` không dùng cho huy hiệu.
- **Đếm ngược** luôn có chữ "Còn" và biểu tượng đồng hồ, chữ màu `--color-text`. Dưới 72 giờ (cuộc thi) hoặc 60 giây cuối (phiên) chuyển sang `--color-warning`.
- **Cỡ chữ nhỏ nhất.** Chữ phụ, dòng mô tả và thông tin trên thẻ ≥ 14 px. 12 px chỉ dùng cho nhãn huy hiệu, nhãn thanh điều hướng dưới và nhãn mục viết hoa giãn chữ (ví dụ "HẠN CHÓT" ở cột bên Bảng tin).
- **Thanh điều hướng dưới (di động).** Mục đang chọn có vạch 3 px phía trên và chữ đậm, không chỉ đổi màu.
- **Các mục của thanh dưới (sinh viên).** Tối đa 5 mục, mỗi mục ≥ 44×44 px: Cuộc thi · Đội · Ghép đội · NCKH · Hồ sơ. "Đội" mở Đội của tôi. "Ghép đội" có hai tab con: Phiên 20:00 và Bảng tin ý tưởng (cùng mục đích tìm đồng đội). Thông báo là nút chuông có số chưa đọc ở thanh trên. Desktop (từ md) chỉ hiện biểu tượng của 5 mục ở giữa thanh trên (#360, pipi duyệt ngày 21/12): mỗi mục có tên ẩn cho trình đọc màn hình, chú thích hiện khi rê chuột hoặc focus, `aria-current` và vạch xanh 3 px dưới mục đang mở. Phiên ghép đội dùng biểu tượng đồng hồ để không nhầm với nút Tin nhắn. Vai trò có thanh bên (BTC, Giám khảo, Quản trị) vẫn giữ đủ chữ. Các màn tập trung một việc (phòng thảo luận, kênh trao đổi, soạn bài) ẩn thanh dưới.
- **Ô bắt buộc** đánh dấu bằng `*` đỏ sau nhãn, không ghi chữ "(bắt buộc)". Biểu mẫu chỉ có một ô lý do (ví dụ trả về bản nháp) thì nút gửi vô hiệu cho tới khi ô đó có nội dung, kèm dòng lý do. Biểu mẫu nhập liệu (tạo đội, nhập mã mời, soạn bài) để nút bấm được: bấm khi còn thiếu thì báo lỗi ngay dưới ô và đưa focus tới ô lỗi đầu tiên.
- **Không chọn sẵn quyết định quan trọng.** Lựa chọn cuối phiên, kết luận nghiệm thu, quyết định chấm điểm và mọi lựa chọn làm lộ danh tính đều bắt đầu ở trạng thái chưa chọn.
- **Không để mã kỹ thuật trong giao diện.** Mã API, mã trạng thái, tên trường dữ liệu và mã lỗi HTTP chỉ nằm trong chú thích (`.note`) bên ngoài khung thiết bị của wireframe. Lỗi hiển thị bằng câu tiếng Việt nêu cách sửa và nút xử lý (mục 6, Thông báo lỗi).
- **Trạng thái kết nối realtime** chỉ hiện khi mất kết nối ("Mất kết nối, đang thử lại…"), không hiện khi kết nối bình thường.

## 12. Thanh trên, Tin nhắn và Bảng tin trên máy tính (#360, 21/12)

- **Thanh trên** cao 64 px: logo bên trái (giữ nguyên, không đổi hình, màu, cỡ), 5 biểu tượng ở giữa, bên phải là ba nút tròn 44 px: Tin nhắn, chuông Thông báo, tài khoản. Số chưa đọc trên nút tròn cỡ 12 px nền `--color-danger`; chỉ chuông và Tin nhắn có số.
- **Nút Tin nhắn** mở danh sách thả xuống: nhãn "TIN NHẮN", mỗi dòng là bí danh, nguồn (Bảng tin hoặc Phiên ghép đội), thời gian còn lại; cuối là "Xem tất cả". Bấm một dòng: có khung chat nổi thì mở ở góc dưới, không thì mở trang đầy đủ.
- **Khung chat nổi** phẳng: viền 1 px, bo 8 px phía trên, bóng nhẹ. Cuộc đang thu nhỏ có tin mới thì tự bật lên (không lấy focus), có vạch xanh 3 px trên đầu khung trong 8 giây và câu báo cho trình đọc màn hình.
- **Bảng tin** từ xl: nền trắng toàn trang, ba cột ngăn bằng hai đường kẻ dọc 1 px chạy hết chiều cao, không dùng thẻ nổi. Tiêu đề cột bên là nhãn nhỏ viết hoa giãn chữ. Bài đăng ngăn bằng đường kẻ ngang mảnh, đánh giá gộp thành một dòng chữ. Dưới xl chỉ còn cột giữa.
- **Phần chưa có API** vẫn hiện đủ và báo "Sắp mở" khi bấm, không hiện số giả.

## 13. Giao diện sau đăng nhập và trang chủ khách (28/12)

- **Phạm vi.** `AppShell` gắn `data-ui` lên khung của người đã đăng nhập; `apps/web/app/signed-in.css` đọc thuộc tính này để đổi biến. `tokens.css` giữ nguyên. Khách và trang đăng nhập không có `data-ui`.
- **Sinh viên (`data-ui="student"`): lịch hạn.** Nền trắng, dùng chung cặp phông **Plus Jakarta Sans** + **Be Vietnam Pro**. Danh sách cuộc thi gom theo ngày hết hạn (`DayHeading`: "Ngày mai / Thứ Ba"), mỗi hàng mở đầu bằng ô nhận diện của cuộc thi, tên cuộc thi là chữ lớn nhất. Không dùng thẻ nổi. Trang chủ có dải lịch 21 ngày (`DeadlineStrip`): ô vuông đặc là hạn nộp bài của đội, vòng tròn rỗng là hạn đăng ký, ô vàng là hôm nay.
- **Không gian làm việc (`data-ui="workspace"`): bàn làm việc.** Nền xám xanh, khối trắng, thanh bên trắng dính theo màn hình. Tổng quan Ban tổ chức là danh sách bên trái và cuộc thi đang chọn bên phải; liên kết "Quản trị" nằm ngay trên từng hàng.
- **Màu riêng của cuộc thi.** Ban tổ chức chọn màu ở mục "Giao diện" của trang quản trị (`theme_color`). Chưa chọn thì `competitionColor(id)` (`apps/web/lib/competition-color.ts`) tính màu cố định từ mã cuộc thi. Chữ trên nền tự chuyển trắng hoặc đen để đạt ít nhất 4,5:1 (`competitionSurface`). Màu này không mang nghĩa trạng thái, tên cuộc thi luôn đi kèm.
- **Trang chủ khách.** Khung đầu giữ nguyên. Các khung sau dùng cùng phông và nền xanh nhạt của khung đầu, tiêu đề lớn không kèm nhãn nhỏ phía trên, danh sách ngăn bằng đường kẻ. Vàng `--color-accent` chỉ đặt trên nền `#0a4572`. Mỗi khung vẫn vừa một màn hình máy tính.
- **Ô nhận diện.** `CompetitionLogo` hiện logo Ban tổ chức tải lên, rồi tới ảnh bìa; chưa có ảnh thì ô màu trơn với chữ viết tắt. Không vẽ hoa văn hay biểu trưng tự sinh.
- **Hình giải thưởng.** Mặc định trang chỉ dùng chữ. Ban tổ chức có thể chọn huy chương, cúp (hình phẳng, có số hạng) hoặc tải ảnh thật (`PrizeEmblem`). Vàng, bạc, đồng chỉ dùng khi giải có hạng; hạng lấy từ `medal`, thiếu thì suy từ tên giải (`resolveMedal`).
- **Ảnh đội đạt giải.** `TeamPhoto` hiện ảnh Ban tổ chức tải lên sau khi công bố, khung 3:2. Có ảnh thì ảnh là hình chính và hình giải thưởng thu nhỏ cạnh tên giải; đội chưa có ảnh không dùng ảnh thay thế.
- **Hạng Nhì, hạng Ba.** Có một đội có ảnh thì mọi đội có khung 3:2 cùng cỡ; đội chưa có ảnh hiện hình giải thưởng (hoặc số hạng) trên nền sân khấu, để hạng dưới không lấn hạng trên. Tên giải nằm trên khung. Khung rộng tối đa `54svh` để ảnh, tên đội và trường nằm trong một màn hình laptop.
- **Giải phụ.** Đứng chung mục “Các giải khác”, không gắn huy chương dù tên có chữ “Nhất”.
- **Logo đơn vị tổ chức.** `OrganizerLogo` hiện logo Chủ trì đơn vị tải lên, chưa có thì logo trường. Tên đơn vị luôn đi kèm.
- **Nền sân khấu.** Mảng lớn mang màu cuộc thi (đầu trang kết quả, đầu trang cuộc thi, giải cao nhất, khung hạng chưa có ảnh) dùng `competitionStage`: nền gần đen ngả màu cuộc thi, một vùng sáng phía trên, chữ trắng, tên giải dùng `--stage-accent`. Không tô phẳng cả mảng bằng màu tươi. Vàng pha tối được kéo về sắc đồng, vàng chanh về xanh lá đậm, để không ngả xanh rêu. Ban tổ chức tải được ảnh nền tự thiết kế cho trang kết quả (`StageBackdrop`); ảnh nằm dưới lớp phủ tối `STAGE_SCRIM_ALPHA` để chữ đạt 4,5:1 kể cả khi ảnh trắng. `competitionSurface` (màu phẳng) chỉ dùng cho ô nhỏ như ô viết tắt, dải thẻ.
- **Kết quả công khai.** Đội cao nhất là chữ lớn nhất trang, trên nền sân khấu, kèm lý do được giải và logo trường. Đội đồng giải đứng chung. Giải khác và đội đi tiếp xếp thành bảng tên. Không dựng bục ba ô, không hiện điểm hay thứ hạng (QT10).
- **Cơ cấu giải thưởng.** Giải cao nhất nằm trên nền sân khấu, các giải sau xếp thang với số tiền thẳng cột.
- **Bộ lọc.** Trang danh sách dồn bộ lọc vào cột trái từ `lg` (Bảng tin từ `xl`), bấm là lọc, có số lượng cạnh từng lựa chọn và nút gỡ từng điều kiện. Dưới mức đó, trang Cuộc thi gom vào nút "Bộ lọc". Trang Cuộc thi từ `lg` giữ hàng tìm kiếm dính dưới thanh trên cùng khi cuộn, tiêu đề trôi đi; tìm từ giữa danh sách thì đưa về đầu kết quả. Cột cần nhìn liên tục (bài dự thi khi chấm, danh sách phiên ghép đội, cột bên của Bảng tin và Hồ sơ) dùng `pinned-pane`: đứng yên dưới thanh trên, cao hơn màn hình thì tự cuộn bên trong. Chỉ hiện lựa chọn đang có cuộc thi.
