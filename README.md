# UD_NEXUS

**Hệ sinh thái Đổi mới Sáng tạo & Nghiên cứu Liên trường ĐHĐN**

## Giới thiệu
**UD_NEXUS** là nền tảng web tích hợp toàn diện nhằm tập trung hóa quy trình tổ chức các cuộc thi đổi mới sáng tạo trong toàn hệ thống Đại học Đà Nẵng (Bách khoa, Kinh tế, VKU, Sư phạm Kỹ thuật, Sư phạm, Ngoại ngữ, Y Dược, VNUK, Phân hiệu Kon Tum...), đồng thời hỗ trợ sinh viên liên trường ghép đội đa ngành thông qua hai cơ chế tương tác chuyên biệt:
- **Phiên ghép đội ẩn danh theo độ phân kỳ tư duy (Blind Divergence Drop — 12 phút)**: hai kiểu phòng — *1 vs 1* cho hai sinh viên chưa có đội, và *Đội vs 1 ứng viên* cho đội đang tìm thêm thành viên (Trưởng nhóm quyết định nhận ứng viên)
- **Bảng tin ý tưởng ẩn danh (Anonymous Idea Feed)**: sau khi có bình luận, chủ bài hoặc người bình luận gửi yêu cầu *Kết nối*, bên kia chấp nhận thì mở kênh nhắn tin ẩn danh 72 giờ; mỗi bên có thể chọn *Xem danh tính* bất kỳ lúc nào (hạn chót 24 giờ sau khi kênh hết hạn), cả hai cùng chọn thì thấy danh tính nhau ngay

Phiên bản 1.0 **không sử dụng AI/LLM**: lọc nhận định, ghép phòng và câu hỏi gợi mở đều chạy theo quy tắc xác định.

Luồng NCKH hỗ trợ nhóm liên trường lập đề tài, xin GVHD xác nhận, xét duyệt, nộp tổng kết và nghiệm thu. Lab-to-Market tạo hồ sơ mới từ đề tài hoặc dự án thi, giữ liên kết nguồn và quyền truy cập riêng.

## Tài liệu Đặc tả
- Đặc tả yêu cầu hệ thống v1.1 (7 mục chuẩn hóa, `QT1–QT17`, 48 chức năng Cơ bản + 16 chức năng Nâng cao = 64 chức năng, 34 nhóm thực thể dữ liệu, bảng tham số vận hành mặc định): [`UD_NEXUS_Dac-ta-de-tai.xlsx`](./UD_NEXUS_Dac-ta-de-tai.xlsx)
- Cột **Mức** (Cơ bản / Nâng cao) chỉ độ phức tạp kỹ thuật; cột **Giai đoạn** (Thí điểm / v1.0) chỉ thời điểm phát hành. Giai đoạn Thí điểm gồm 41 chức năng (có 8 chức năng Nâng cao: N01–N04, N08, N14–N16); 23 chức năng còn lại thuộc v1.0.

## Quản lý dự án
Kế hoạch triển khai v1.0 tới **mốc bàn giao 09/01/2027** (4 milestone, 162 task ≤ 4 giờ, phân công TV1–TV5, phương pháp, triển khai, tradeoff) nằm trong [`docs/project/`](./docs/project/README.md). Tài liệu thiết kế Milestone 1 (phân tích yêu cầu, 167 API, 57 bảng CSDL, break tasks, 47 màn hình UI, wireframe, design system) nằm trong [`docs/design/`](./docs/design/README.md). Milestone và task được đồng bộ lên GitHub Issues và GitHub Project bằng `node scripts/project/plan.mjs sync` — xem [hướng dẫn](./docs/project/07-github.md).

## Bộ công nghệ dự kiến
Monorepo gồm ba tiến trình dùng chung tầng dịch vụ nghiệp vụ và Prisma ORM:
- **Web**: Next.js (App Router), TypeScript, Tailwind CSS; REST API kiểm tra bằng Zod và tài liệu OpenAPI/Swagger
- **Realtime**: dịch vụ Node.js Socket.IO (WebSocket) riêng, dùng Redis adapter, cho Phiên ghép đội ẩn danh
- **Worker**: BullMQ cho hẹn giờ công bố, hết hạn tự động (kênh trao đổi, kênh kết nối) và thông báo (mẫu Outbox)
- **Dữ liệu**: PostgreSQL ở mọi môi trường (không dùng SQLite), Redis
- **Tiện ích**: ExcelJS, Docker Compose, GitHub Actions CI, k6/Artillery cho kiểm thử tải

## Chạy mã nguồn

Cần Node.js 22.18 trở lên; nhóm thống nhất dùng bản ghi trong `.nvmrc` (pnpm sẽ từ chối cài nếu Node cũ hơn 22.18) và pnpm 11 (`corepack enable` sẽ dùng đúng bản ghi trong `packageManager`).

```bash
pnpm install
pnpm dev          # web :3000, realtime :4001, worker (health) :4002
pnpm lint         # ESLint có kiểm tra theo kiểu, quy tắc a11y ở mức lỗi
pnpm typecheck    # TypeScript strict cho mọi gói (gói db chạy thêm prisma validate)
pnpm test         # Vitest
pnpm build
pnpm format       # Prettier
```

| Thư mục | Vai trò |
|---|---|
| `apps/web` | Next.js App Router: giao diện và REST API |
| `apps/realtime` | Socket.IO cho Phiên ghép đội, kênh kết nối, thông báo |
| `apps/worker` | BullMQ: hẹn giờ công bố, hết hạn tự động, Outbox |
| `packages/core` | Quy tắc nghiệp vụ dạng hàm thuần, dùng chung cho cả 3 tiến trình |
| `packages/db` | Prisma schema, migration và client |
| `packages/tsconfig`, `packages/eslint-config` | Cấu hình TypeScript và ESLint dùng chung |

Gói nội bộ xuất thẳng mã nguồn TypeScript, không cần build trước khi chạy `pnpm dev`. Lý do và các phiên bản đã chốt xem [ADR-19](./docs/project/06-tradeoff.md#adr-19--monorepo-gói-nội-bộ-xuất-mã-nguồn-ts-và-các-phiên-bản-đã-chốt).

## Quy ước nhánh và Pull Request cho nhóm 5 thành viên
- `main`: Nhánh ổn định phục vụ nghiệm thu và phát hành production (cấm push thẳng).
- `develop`: Nhánh tích hợp hằng ngày của cả nhóm, tự triển khai Staging (cấm push thẳng). CI chạy cho mọi Pull Request vào `develop` và `main`.
- `<loại>/<số-task>-<mô-tả-tiếng-Anh>`: Nhánh phát triển tách từ `develop`, gắn đúng số issue GitHub (ví dụ: `feature/66-publish-results-atomically`).
- **1 PR = 1 issue**, mô tả PR theo mẫu `.github/pull_request_template.md` bắt buộc có `Closes #<số issue>`, `**Task:** T-xxx`, hướng dẫn kiểm tra và **tối thiểu 1 ảnh chụp minh chứng** (do workflow `pr-gate` tự động chặn nếu thiếu).
- **Quyền review & review chéo:** chỉ **3 thành viên nòng cốt** — **Phú (`TV1 · @cat1454`)**, **Tuyền (`TV2 · @lacachua`)**, **Ngọc (`TV3 · @hmngoc476`)** — được quyền review & approve PR (`CODEOWNERS` + `pr-gate`). Mọi PR tự gắn `Tuyền` và `Ngọc` review. PR của `TV2–TV5` merge khi **`TV1` (Phú) approve** trên commit mới nhất (approve của Phú ghi đè yêu cầu sửa); PR của `TV1` chỉ cần CI đạt. Chi tiết xem [07 · GitHub](./docs/project/07-github.md).

## Trước khi nhận task

Đọc [quy định làm việc của nhóm](CONTRIBUTING.md), mở [Project #3](https://github.com/users/cat1454/projects/3) và lọc theo người phụ trách. Khi mở PR, điền [mẫu mô tả và ảnh minh chứng](.github/pull_request_template.md).

Khi giao task cho AI, dùng [hướng dẫn và prompt mẫu](CONTRIBUTING.md#dùng-ai-cho-một-task). Quy tắc dành cho trợ lý nằm trong [AGENTS.md](AGENTS.md).
