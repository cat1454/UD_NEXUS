<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Ranh giới của apps/web

Next.js chỉ quản lý các khối nằm giữa dấu `BEGIN`/`END` ở trên; phần dưới đây do nhóm viết.

- Route API đặt ở `app/api/v1/**/route.ts` và luôn bọc bằng `lib/api/route.ts`, để validation, mã lỗi và correlation id thống nhất. Khai báo endpoint bằng `defineEndpoint` rồi thêm vào `lib/<tính năng>/api-endpoints.ts` để có trong OpenAPI. Chỉ tính năng mới mới thêm một dòng vào `lib/api/endpoints.ts`; test báo lỗi khi quên khai báo. `route.ts` không import `@ud-nexus/db`, lint sẽ chặn.
- `lib/` không import `components/`, và các tính năng trong `lib/` không phụ thuộc vòng vào nhau (`lib/feature-dependencies.test.ts` kiểm tra). Hàm khóa bản ghi dùng chung giữa các tính năng đặt ở `lib/locks/`.
- Quy tắc nghiệp vụ không phụ thuộc Next.js hay Prisma thì đặt ở `packages/core`, không viết trong route hay `lib/`.
- Lấy Prisma Client qua `getPrisma()` trong `lib/db.ts`; không tạo client mới.
- Staging và production chạy nhiều tiến trình Web (`WEB_PROCESSES`, ADR-54): bộ đếm, khóa và trạng thái dùng chung giữa các request đặt ở Redis hoặc PostgreSQL, không giữ trong biến của module.
- Mã lỗi API lấy từ danh mục lỗi trong `packages/core/src/api/`; không tự đặt mã mới trong app.
- Kiểm tra: `pnpm --filter @ud-nexus/web test`. Phần đăng nhập, phiên và chấp thuận cần Postgres: `test:integration`.
- `public/sw.js` (T-130) chỉ xử lý Web Push. Không thêm trình xử lý `fetch` hay Cache Storage: trang có dữ liệu đăng nhập không được lưu trên thiết bị. Mọi chỗ đăng xuất gọi `disablePushBeforeLogout` trong `lib/push/client.ts`.
