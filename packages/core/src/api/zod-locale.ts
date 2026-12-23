import { z } from "zod";

// Thông điệp lỗi Zod hiển thị cho người dùng Việt Nam. Đây là tệp duy nhất của gói có tác dụng khi nạp
// (khai trong `sideEffects` của package.json), nhờ vậy trang không dùng lược đồ thì không phải tải Zod.
// `validationError` tự nạp tệp này. Nơi đọc thẳng `error.issues` thì nhập "@ud-nexus/core/zod-locale".
z.config(z.locales.vi());
