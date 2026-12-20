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
function readFlag(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  what: string,
): boolean {
  const raw = env[name]?.trim() ?? "";
  if (raw !== "" && raw !== "true" && raw !== "false") {
    throw new SeedConfigError(
      `${name}="${raw}" không hợp lệ. Đặt true hoặc false, hoặc bỏ trống để không tạo ${what}.`,
    );
  }
  return raw === "true";
}

export function readSeedOptions(env: Readonly<Record<string, string | undefined>>): SeedOptions {
  const includeDemoAccounts = readFlag(env, "SEED_DEMO_ACCOUNTS", "tài khoản mẫu");
  const includeDemoCompetitions = readFlag(env, "SEED_DEMO_COMPETITIONS", "cuộc thi mẫu");
  if (includeDemoAccounts && env.NODE_ENV === "production") {
    throw new SeedConfigError(
      "Không tạo tài khoản mẫu trên production. Bỏ SEED_DEMO_ACCOUNTS hoặc đặt false rồi chạy lại.",
    );
  }
  if (includeDemoCompetitions && env.NODE_ENV === "production") {
    throw new SeedConfigError(
      "Không tạo cuộc thi mẫu trên production. Bỏ SEED_DEMO_COMPETITIONS hoặc đặt false rồi chạy lại.",
    );
  }
  if (includeDemoCompetitions && !includeDemoAccounts) {
    throw new SeedConfigError(
      "Cuộc thi mẫu cần tài khoản mẫu (BTC, giám khảo, sinh viên). Đặt SEED_DEMO_ACCOUNTS=true hoặc bỏ SEED_DEMO_COMPETITIONS.",
    );
  }
  return { includeDemoAccounts, includeDemoCompetitions };
}
