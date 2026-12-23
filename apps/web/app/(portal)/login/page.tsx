import type { Metadata } from "next";

import { LoginScreen } from "@/components/login/login-screen";
import { safeReturnTo } from "@/components/login/login-logic";
import { publicPageMetadata } from "@/lib/seo";
import { hasSessionCookie } from "@/lib/portal/initial-data";

export function generateMetadata(): Metadata {
  return publicPageMetadata({
    path: "/login",
    title: "Đăng nhập",
    description:
      "Đăng nhập UD_NEXUS bằng Google để lập đội, nộp bài và góp ý. Email trường được xác thực ngay, email cá nhân xác minh bằng mã OTP.",
  });
}

interface LoginPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

// SC-05 (T-040). Trang không đọc CSDL. Không có cookie phiên thì hiện ngay thẻ đăng nhập (T-504); có cookie
// thì màn hình tự hỏi API-04 ở trình duyệt vì phiên có thể đã hết hạn.
export default async function LoginPage({ searchParams }: LoginPageProps) {
  const query = await searchParams;
  const errorCode = typeof query.error === "string" ? query.error : query.error?.[0];
  return (
    <LoginScreen
      returnTo={safeReturnTo(query.returnTo)}
      errorCode={errorCode}
      startAsGuest={!(await hasSessionCookie())}
    />
  );
}
