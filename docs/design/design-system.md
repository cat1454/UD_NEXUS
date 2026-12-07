# Design system UD_NEXUS

Chuẩn giao diện dùng chung cho cả nhóm. Biến CSS nằm trong [`tokens.css`](tokens.css); danh sách màn hình nằm trong [`data/ui.json`](data/ui.json) (Tab 5 của sheet thiết kế); wireframe low-fi nằm trong [`wireframes/`](wireframes/index.html).

## 1. Nguyên tắc

1. **Mobile-first cho sinh viên, desktop-first cho người vận hành.** Khách và Sinh viên chủ yếu dùng điện thoại (khung 375 px). BTC, Giám khảo, Cố vấn, Admin và màn hình soạn/nộp bài làm việc trên máy tính (khung 1280 px).
2. **Ẩn danh là mặc định.** Trong Phiên ghép đội và Bảng tin, không có ảnh đại diện, tên thật hay trường; chỉ có bí danh.
3. **Không chỉ dựa vào màu.** Mọi trạng thái (đếm ngược sắp hết, danh sách kiểm tra tiền nộp, huy hiệu) có biểu tượng và chữ đi kèm.
4. **Lỗi phải chỉ cách sửa.** Hiển thị `message` và `hint` từ API, kèm nút thử lại khi hợp lý.
5. **Không có AI.** Nội dung tự động (câu hỏi gợi mở, nhắc giờ) gắn nhãn "Hệ thống".

## 2. Màu

Tỷ lệ tương phản tính theo công thức WCAG 2.x, so với nền trắng `#FFFFFF` trừ khi ghi khác. Chữ thường cần ≥ 4,5:1; chữ lớn (≥ 24 px, hoặc ≥ 18,66 px đậm) và viền thành phần điều khiển cần ≥ 3:1.

| Token | Hex | Tương phản | Dùng cho |
|---|---|---:|---|
| `--color-primary` | `#1D4ED8` | 6,70:1 | Liên kết, nền nút chính (chữ trắng 6,70:1), vòng focus |
| `--color-primary-hover` | `#1E40AF` | 8,72:1 | Hover nút chính; chữ trên `--color-primary-subtle` (8,01:1) |
| `--color-primary-subtle` | `#EFF6FF` | — | Nền chọn, nền huy hiệu thông tin |
| `--color-cta` | `#0F172A` | 17,85:1 | Nút CTA hành động chính tương phản cao (chữ trắng 17,85:1) |
| `--color-cta-hover` | `#1E293B` | 14,63:1 | Hover nút CTA hành động chính |
| `--color-hero-bg` | `#EFF6FF` | — | Nền Hero Banner & Header trang chi tiết |
| `--color-success` | `#15803D` | 5,02:1 | Chữ/biểu tượng thành công; 4,79:1 trên `#F0FDF4` |
| `--color-warning` | `#92400E` | 7,09:1 | Chữ cảnh báo (đếm ngược < 72 giờ); 6,84:1 trên `#FFFBEB` |
| `--color-warning-strong` | `#B45309` | 5,02:1 | Viền/biểu tượng cảnh báo |
| `--color-danger` | `#B91C1C` | 6,47:1 | Lỗi, nút nguy hiểm (chữ trắng 6,47:1); 5,91:1 trên `#FEF2F2` |
| `--color-info` | `#0E7490` | 5,36:1 | Thông tin trung tính; 5,15:1 trên `#ECFEFF` |
| `--color-system` | `#6D28D9` | 7,10:1 | Nhãn "Hệ thống"; 6,48:1 trên `#F5F3FF` |
| `--color-text` | `#0F172A` | 17,85:1 | Chữ chính |
| `--color-text-muted` | `#475569` | 7,58:1 | Chữ phụ; 6,92:1 trên `#F1F5F9` |
| `--color-border-control` | `#64748B` | 4,76:1 | Viền ô nhập, checkbox, nút phụ |
| `--color-border` | `#CBD5E1` | 1,48:1 | Chỉ làm đường chia trang trí, **không** làm viền ô nhập |

Trên nền trang `#F8FAFC`, các màu chữ vẫn ≥ 4,5:1 (thấp nhất là success 4,79:1).

## 3. Kiểu chữ

- Phông: **Be Vietnam Pro** (thiết kế cho tiếng Việt, tự host qua `next/font`), dự phòng `system-ui`. Mã mời và số liệu dùng phông đơn cách (`--font-mono`).
- Thang cỡ: 12 / 14 / **16 (thân bài, ô nhập)** / 18 / 20 / 24 / 30 px. Ô nhập không nhỏ hơn 16 px để iOS không tự phóng to.
- Giãn dòng 1,6 cho thân bài (chữ có dấu chồng cần dòng thoáng), 1,3 cho tiêu đề.
- Độ đậm: 400, 500, 600. Không viết hoa toàn bộ câu.

## 4. Khoảng cách, bo góc, đổ bóng

- Khoảng cách theo bội số 4 px: 4, 8, 12, 16, 20, 24, 32, 40, 48.
- Bo góc: 4 px (huy hiệu), 8 px (nút, ô nhập, thẻ), 12 px (hộp thoại), tròn hoàn toàn (avatar bí danh, chip).
- Đổ bóng: `sm` cho thẻ, `md` cho menu thả xuống, `lg` cho hộp thoại.

## 5. Breakpoint và bố cục

| Tên | Từ | Bố cục |
|---|---|---|
| (mặc định) | 0 | Một cột, thanh điều hướng dưới đáy, lề 16 px |
| `sm` | 640 px | Thẻ 2 cột |
| `md` | 768 px | Thanh điều hướng trên, lưới 2–3 cột |
| `lg` | 1024 px | Thanh bên trái cho vai trò quản trị, bố cục 60/40 dùng được |
| `xl` | 1280 px | Khung chuẩn desktop, nội dung tối đa 1200 px |

Bố cục **60/40** (rà soát B05, chấm điểm J03): trái 60% xem tài liệu, phải 40% nhận xét/chấm; dưới `lg` chuyển thành hai tab.

## 6. Component

Mỗi component có đủ trạng thái: mặc định, hover, focus (vòng 3 px `--color-focus`, cách 2 px), active, disabled, loading. Vùng bấm tối thiểu 24×24 px; trên di động dùng 44×44 px.

| Component | Quy tắc |
|---|---|
| **Nút** | Chính (nền primary, chữ trắng), Phụ (viền `--color-border-control`), Nguy hiểm (nền danger), Văn bản. Loading: giữ nhãn, thêm biểu tượng quay, `aria-busy="true"`, khóa nhấn lặp. Disabled: luôn kèm lý do bên cạnh, không chỉ làm mờ. |
| **Ô nhập** | Nhãn luôn hiển thị phía trên (không dùng placeholder thay nhãn); viền `--color-border-control`; lỗi hiển thị dưới ô, liên kết `aria-describedby`, viền chuyển danger kèm biểu tượng. Bộ đếm ký tự cho ô 250/300 ký tự. |
| **Ô mã mời** | Hiển thị `K7X-P3M` cỡ 24 px phông đơn cách; nút Sao chép mã, Sao chép đường dẫn, Tạo lại mã (hộp thoại xác nhận). Ô nhập mã: 1 ô duy nhất (không tách 6 ô), tự chuẩn hóa chữ thường/dấu cách/gạch ngang, `autocomplete="one-time-code"` tắt, `inputmode="text"`. |
| **Thẻ cuộc thi** | 4 chỉ số: tên, đếm ngược đăng ký, yêu cầu liên trường, giờ Phiên ghép đội kế tiếp. Cả thẻ là một liên kết; nút bên trong (nếu có) tách vùng bấm. |
| **Huy hiệu trạng thái** | Một màu cho mỗi nhóm nghĩa, luôn có chữ. Xanh lá (success): ELIGIBLE, SUBMITTED, PUBLISHED, ACCEPTED, APPROVED, LOCKED (điểm). Vàng (warning): RECRUITING, LINK_FIX_REQUIRED, PENDING, NEEDS_INFO, STAGED. Đỏ (danger): REJECTED, SUSPENDED, AUTO_HIDDEN, ELIMINATED. Xanh dương (info): DRAFT, OPEN, UPCOMING, JUDGING, UNDER_REVIEW. Xám (muted): CLOSED, EXPIRED, ARCHIVED, WITHDRAWN. Nhãn hiển thị bằng tiếng Việt, ví dụ RECRUITING → "Đang tìm thêm thành viên". |
| **Bảng** | Tiêu đề dính khi cuộn (không che focus của hàng); hàng chọn được bằng bàn phím; dưới `md` chuyển thành danh sách thẻ. |
| **Đồng hồ đếm ngược** | Dựa trên `serverTime`. Dạng `Còn 2 ngày 05:12`. Dưới 72 giờ (cuộc thi) hoặc 60 giây cuối (phiên): chữ warning + biểu tượng đồng hồ. `aria-live="polite"` chỉ thông báo theo mốc, không đọc từng giây. |
| **Thông báo lỗi** | Khối gồm biểu tượng, tiêu đề ngắn, `hint` từ API, nút Thử lại (nếu lỗi tạm thời), mã `correlationId` nhỏ để báo lỗi. `role="alert"` cho lỗi chặn thao tác. |
| **Hộp thoại** | Khóa focus bên trong, Esc để đóng, trả focus về nút mở; hộp thoại không thể hoàn tác (công bố kết quả, khóa điểm, xóa tài khoản) yêu cầu nút xác nhận có nhãn rõ hậu quả. |
| **Tin nhắn trò chuyện** | Bí danh + giờ; tin của mình căn phải; tin hệ thống căn giữa, nền `--color-system-subtle`, nhãn "Hệ thống", không có nút trả lời. Menu từng tin: Ghim (phòng ghép đội), Báo cáo, Chặn bí danh. |
| **Thẻ lựa chọn cuối phiên** | Nhóm nút radio lớn (≥ 44 px), mỗi lựa chọn có mô tả hậu quả một dòng; không hiển thị lựa chọn của bên kia. |
| **Danh sách kiểm tra tiền nộp** | Mỗi mục: biểu tượng (✓ / ! / ✕) + chữ trạng thái + hướng dẫn sửa. |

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

## 9. Dùng với Tailwind

Nạp `tokens.css` trong `app/globals.css`, rồi ánh xạ token vào theme để dùng lớp tiện ích như `bg-primary`, `text-muted`, `rounded-md`:

```ts
// tailwind.config.ts
import type { Config } from "tailwindcss";

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        primary: { DEFAULT: "var(--color-primary)", hover: "var(--color-primary-hover)", subtle: "var(--color-primary-subtle)" },
        cta: { DEFAULT: "var(--color-cta)", hover: "var(--color-cta-hover)" },
        hero: { bg: "var(--color-hero-bg)" },
        success: { DEFAULT: "var(--color-success)", subtle: "var(--color-success-subtle)" },
        warning: { DEFAULT: "var(--color-warning)", strong: "var(--color-warning-strong)", subtle: "var(--color-warning-subtle)" },
        danger: { DEFAULT: "var(--color-danger)", subtle: "var(--color-danger-subtle)" },
        info: { DEFAULT: "var(--color-info)", subtle: "var(--color-info-subtle)" },
        system: { DEFAULT: "var(--color-system)", subtle: "var(--color-system-subtle)" },
        text: { DEFAULT: "var(--color-text)", muted: "var(--color-text-muted)" },
        surface: { DEFAULT: "var(--color-surface)", page: "var(--color-surface-page)", sunken: "var(--color-surface-sunken)" },
        border: { DEFAULT: "var(--color-border)", control: "var(--color-border-control)" },
      },
      fontFamily: { sans: ["var(--font-sans)"], mono: ["var(--font-mono)"] },
      borderRadius: { sm: "var(--radius-sm)", md: "var(--radius-md)", lg: "var(--radius-lg)" },
      boxShadow: { sm: "var(--shadow-sm)", md: "var(--shadow-md)", lg: "var(--shadow-lg)" },
      minHeight: { target: "var(--target-min)", touch: "var(--target-touch)" },
      minWidth: { target: "var(--target-min)", touch: "var(--target-touch)" },
      transitionDuration: { fast: "var(--duration-fast)", base: "var(--duration-base)" },
    },
  },
} satisfies Config;
```

Breakpoint giữ mặc định Tailwind (`sm` 640, `md` 768, `lg` 1024, `xl` 1280), trùng bảng ở mục 5.

## 10. Điều chỉnh sau rà soát T-007 (tham khảo bố cục học thuật tối giản)

- **Hệ thị giác tương phản cao:** Nền chính `#FFFFFF`, Hero Banner / Header chi tiết dùng `--color-hero-bg` (`#EFF6FF`), nút hành động chính dùng `--color-cta` (`#0F172A`, tương phản 17,85:1) để phân tách rõ với liên kết thương hiệu `--color-primary`.
- **Trang danh sách trên desktop (`SC-01`, `SC-42`):** Bố cục 2 cột (cột lọc bên trái 20–25% có ô *Tìm nhanh* cho danh sách dài + danh sách **Thẻ ngang** bên phải 75–80%) kèm nút chuyển chế độ **`Thẻ` | `Bảng`**; trên di động (`< md`) tự thu gọn về danh sách thẻ 1 cột.
- **Thẻ ngang có thanh tiến trình hạn nộp:** Cột phải thẻ hiển thị đếm ngược + thanh tiến trình siêu mảnh đổi sang sắc thái cảnh báo (`--color-warning-strong`) khi `< 72 giờ`, luôn đi kèm biểu tượng đồng hồ và chữ (WCAG 2.2 SC 1.4.1).
- **Trang chi tiết 65/35 (`SC-02`, `SC-43`):** Header Banner xanh băng nhạt; cột trái 65% trình bày nội dung chuyên sâu, cột phải 35% cố định thẻ CTA và bảng Tóm lược Key–Value.
- **Khối Thông tin nội bộ (Gated Content):** Dùng chung cho các khu vực giới hạn quyền (`SC-04` trích đoạn Khách, `SC-42` lời mời NCKH trước khi chấp nhận, `SC-47` cô lập tệp/điểm nguồn theo QT16) với khung viền nét đứt, biểu tượng ổ khóa, mô tả ngắn lý do và nút hành động tương ứng.
