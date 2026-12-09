# Hướng dẫn dùng Fixture & Test Factory (`@ud-nexus/db/testing/factories`)

Tiện ích kiểm thử dùng chung cho các gói (`@ud-nexus/db`, `@ud-nexus/web`, `@ud-nexus/realtime`, `@ud-nexus/worker`) để tạo dữ liệu PostgreSQL hợp lệ mà **không phụ thuộc vào dữ liệu seed**.

## 1. Cách dùng nhanh trong integration test

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";

let db: IsolatedTestDatabase;
let factories: TestFactories;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_my_feature");
  factories = createTestFactories(db.prisma);
}, 120_000);

beforeEach(async () => {
  await db.reset(); // TRUNCATE mọi bảng ứng dụng trong schema tạm (không dùng CASCADE, giữ _prisma_migrations)
});

afterAll(async () => {
  await db?.drop(); // Xóa hoàn toàn schema tạm và đóng kết nối
});

describe("ví dụ", () => {
  it("tự tạo FK liên quan và hỗ trợ override an toàn kiểu", async () => {
    const domain = await factories.emailDomain({ provider: "MICROSOFT" }); // tự tạo University
    // user() mặc định verificationStatus = "UNVERIFIED" theo QT1; truyền override khi cần tài khoản đã xác minh:
    const verifiedStudent = await factories.user({
      universityId: domain.universityId,
      studentCode: "102210001",
      schoolEmail: "sv.test@sv1.dut.udn.vn",
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: new Date(),
    });
    const session = await factories.authSession({ userId: verifiedStudent.id });

    expect(session.userId).toBe(verifiedStudent.id);
  });
});
```

## 2. Các helper hiện có (phạm vi 5 bảng T-011)

- **Schema tạm cô lập (`database.ts`):**
  - `createIsolatedTestDatabase(prefix)` trả về `{ prisma, schemaName, reset, drop }`.
  - **Cảnh báo an toàn:** chỉ sử dụng database helper trên CSDL dev/test dùng một lần; **tuyệt đối không trỏ `DATABASE_URL` tới staging hoặc production**. Helper chặn chạy khi `NODE_ENV=production` (`assertNotProduction`), chặn prefix `public`/`pg_*`, escape SQL identifier và tự dọn schema tạm nếu `prisma migrate deploy` thất bại giữa chừng.
- **Factory ghi CSDL** (trên `createTestFactories(db)` hoặc hàm rời `create*`):
  - `university(overrides?)` — sinh `code` viết hoa (`U<NS>_<n>`, ≤ 20 ký tự).
  - `emailDomain(overrides?)` — tự tạo `University` nếu thiếu `universityId`; sinh `domain` chữ thường.
  - `user(overrides?)` — mặc định `verificationStatus: "UNVERIFIED"` để nhất quán QT1 (khi cần `DOMAIN_VERIFIED` hoặc `MANUALLY_VERIFIED`, truyền overrides phù hợp kèm trường xác minh).
  - `authSession(overrides?)` — tự tạo `User` nếu thiếu `userId`; sinh `tokenHash`/`csrfSecretHash` 64 hex và bảo đảm `absoluteExpiresAt >= expiresAt` trừ khi cố tình override.
  - `consentRecord(overrides?)` — tự tạo `User` nếu thiếu `userId`; sinh `policyVersion` dạng `v1.<ns>.<n>` (≤ 20 ký tự `VARCHAR(20)`).
- **Builder thuần (dùng cho unit test, không cần CSDL):** `buildUniversityInput`, `buildEmailDomainInput`, `buildUserInput`, `buildAuthSessionInput`, `buildConsentRecordInput`.

## 3. Quy ước `namespace` và khóa `UNIQUE`

- Mặc định mỗi `createTestFactories` / `createTestSequence()` sinh `namespace` 8 ký tự hex ngẫu nhiên (32-bit entropy) kèm bộ đếm tăng dần để tránh trùng khóa `UNIQUE` giữa các lần gọi mặc định và giữa các instance độc lập.
- Nếu tự truyền `namespace` (ví dụ `createTestFactories(prisma, { namespace: "auth1" })`), giá trị phải gồm 1–10 ký tự chữ/số `a-z0-9` (chuẩn hóa chữ thường) và người gọi tự bảo đảm không trùng `namespace` giữa các instance dùng chung schema.
- Factory **không bảo đảm duy nhất tuyệt đối** nếu người gọi truyền `overrides` trùng giá trị `UNIQUE` hoặc tái sử dụng cùng một `namespace` tùy chỉnh.

## 4. Phối hợp & kế hoạch hợp nhất với PR #201 (T-013)

- Hiện tại PR #201 (`@ud-nexus/db/testing` với `createTestDatabase`) chưa merge vào `develop`, nên T-017 giữ tạm `createIsolatedTestDatabase` trong `packages/db/src/testing/database.ts` và export qua `@ud-nexus/db/testing/factories` để chạy độc lập mà không đụng tệp `packages/db/src/testing.ts`.
- Mọi factory chỉ nhận `FactoryDbClient` (`PrismaClient` hoặc `Prisma.TransactionClient`), nên caller dùng `createTestDatabase` của T-013 truyền thẳng `db.prisma` vào `createTestFactories(db.prisma)` là chạy ngay.
- **Kế hoạch sau khi T-013 và T-017 cùng merge vào `develop`:** hợp nhất về một implementation duy nhất cho vòng đời schema tạm (giữ đủ guard `NODE_ENV=production`, `reset()` không dùng `CASCADE`, escape identifier và dọn dẹp khi migrate thất bại), cho `packages/db/src/testing.ts` (`createTestDatabase`) và `packages/db/src/testing/factories.ts` (`createIsolatedTestDatabase`) cùng ủy quyền về implementation này để giữ tương thích 100% với mọi caller hiện có.

## 5. Mở rộng cho các migration sau (T-016, T-034, T-054, T-152…)

1. Bổ sung model mới vào kiểu `FactoryDbClient` trong `factories.ts`.
2. Thêm cặp `build<Model>Input` + `create<Model>` (tự tạo bản ghi cha khi thiếu FK bắt buộc, dùng `seq.namespace` + `seq.next()` cho cột `UNIQUE`).
3. Gắn method tương ứng vào `TestFactories` trong `createTestFactories`.
4. `db.reset()` tự đọc `information_schema.tables` nên tự động hỗ trợ các bảng mới.
