export function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NODE_ENV === "production" &&
    !process.env.OTP_HMAC_SECRET?.trim()
  ) {
    console.error("Thiếu OTP_HMAC_SECRET khi chạy production.");
    process.exit(1);
  }
}
