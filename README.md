# UD_NEXUS

**Hệ thống Quản lý Cuộc thi Đổi mới Sáng tạo và Ghép đội Liên trường — Đại học Đà Nẵng (ĐHĐN)**

## Giới thiệu
**UD_NEXUS** là nền tảng web tích hợp toàn diện nhằm tập trung hóa quy trình tổ chức các cuộc thi đổi mới sáng tạo trong toàn hệ thống Đại học Đà Nẵng (Bách khoa, Kinh tế, VKU, Sư phạm Kỹ thuật, Sư phạm, Ngoại ngữ, Y Dược, VNUK, Phân hiệu Kon Tum...), đồng thời hỗ trợ sinh viên liên trường ghép đội đa ngành thông qua hai cơ chế tương tác chuyên biệt:
- **Phiên ghép đội ẩn danh theo độ phân kỳ tư duy (Blind Divergence Drop — 12 phút)**
- **Bảng tin ý tưởng ẩn danh (Anonymous Idea Feed)** kèm định danh song phương

## Tài liệu Đặc tả
- Đặc tả yêu cầu hệ thống (7 mục chuẩn hóa, `QT1–QT12`, 34 chức năng Cơ bản + 16 chức năng Nâng cao, 22 thực thể dữ liệu): [`UD_NEXUS_Dac-ta-de-tai.xlsx`](./UD_NEXUS_Dac-ta-de-tai.xlsx)

## Bộ công nghệ dự kiến
- **Framework**: Next.js (App Router), TypeScript, Tailwind CSS
- **CSDL & ORM**: Prisma ORM (SQLite cục bộ / PostgreSQL vận hành thực tế)
- **Giao tiếp thời gian thực & Tiện ích**: WebSocket, OpenAPI/Swagger, ExcelJS, Docker Compose, GitHub Actions CI

## Trước khi nhận task

Đọc [quy định làm việc của nhóm](CONTRIBUTING.md), mở [Project #3](https://github.com/users/cat1454/projects/3) và lọc theo người phụ trách. Khi mở PR, điền [mẫu mô tả và ảnh minh chứng](.github/pull_request_template.md).

Khi giao task cho AI, dùng [hướng dẫn và prompt mẫu](CONTRIBUTING.md#dùng-ai-cho-một-task). Quy tắc dành cho trợ lý nằm trong [AGENTS.md](AGENTS.md).
