import type { Metadata } from "next";

import { LoginScreen } from "@/components/login/login-screen";
import { safeReturnTo } from "@/components/login/login-logic";
import { publicPageMetadata } from "@/lib/seo";

export function generateMetadata(): Metadata {
  return publicPageMetadata({
    path: "/login",
    title: "Đăng nhập",
    description:
      "Đăng nhập UD_NEXUS bằng tài khoản Google do trường thành viên Đại học Đà Nẵng cấp để lập đội, nộp bài và góp ý.",
  });
}

interface LoginPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

// SC-05 (T-040). Trang không đọc CSDL: trạng thái phiên do màn hình tự hỏi API-04 ở trình duyệt.
export default async function LoginPage({ searchParams }: LoginPageProps) {
  const query = await searchParams;
  const errorCode = typeof query.error === "string" ? query.error : query.error?.[0];
  return <LoginScreen returnTo={safeReturnTo(query.returnTo)} errorCode={errorCode} />;
}
