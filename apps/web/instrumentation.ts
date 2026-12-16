import { OTP_HMAC_SECRET_MIN_LENGTH } from "@/lib/auth/school-email-otp";

export function register() {
  if (
    process.env.NEXT_RUNTIME !== "nodejs" ||
    process.env.NODE_ENV !== "production" ||
    process.env.NEXT_PHASE === "phase-production-build"
  ) {
    return;
  }
  const secret = process.env.OTP_HMAC_SECRET?.trim() ?? "";
  if (secret.length < OTP_HMAC_SECRET_MIN_LENGTH) {
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        service: "web",
        level: "error",
        msg: `OTP_HMAC_SECRET phải dài ít nhất ${OTP_HMAC_SECRET_MIN_LENGTH} ký tự khi chạy production.`,
      }),
    );
    process.exit(1);
  }
}
