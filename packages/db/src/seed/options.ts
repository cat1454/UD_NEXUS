import { type SeedOptions } from "./seed";

/** Cấu hình seed sai. Thông báo nêu biến cần sửa. */
export class SeedConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedConfigError";
  }
}

/**
 * Đọc tùy chọn seed từ biến môi trường.
 * Tài khoản mẫu chỉ được tạo khi đặt rõ SEED_DEMO_ACCOUNTS=true (mặc định tắt), và không bao giờ
 * trên production: các tài khoản này có Admin đã xác minh với provider_subject đoán được (`seed:admin`).
 */
export function readSeedOptions(env: Readonly<Record<string, string | undefined>>): SeedOptions {
  const raw = env.SEED_DEMO_ACCOUNTS?.trim() ?? "";
  if (raw !== "" && raw !== "true" && raw !== "false") {
    throw new SeedConfigError(
      `SEED_DEMO_ACCOUNTS="${raw}" không hợp lệ. Đặt true hoặc false, hoặc bỏ trống để không tạo tài khoản mẫu.`,
    );
  }

  const includeDemoAccounts = raw === "true";
  if (includeDemoAccounts && env.NODE_ENV === "production") {
    throw new SeedConfigError(
      "Không tạo tài khoản mẫu trên production. Bỏ SEED_DEMO_ACCOUNTS hoặc đặt false rồi chạy lại.",
    );
  }
  return { includeDemoAccounts };
}
