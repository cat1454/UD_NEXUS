import type { Metadata } from "next";
import { Be_Vietnam_Pro, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";

import "./globals.css";

// Tự host qua next/font (design-system.md §3): tải lúc build, trình duyệt không gọi Google Fonts.
const sans = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600"],
  display: "swap",
  variable: "--font-be-vietnam-pro",
});

const mono = JetBrains_Mono({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500"],
  display: "swap",
  variable: "--font-jetbrains-mono",
});

export const metadata: Metadata = {
  // Trang con chỉ khai báo tên trang; tab hiển thị thống nhất dạng "Tên trang · UD_NEXUS".
  // Favicon lấy từ app/icon.svg theo quy ước tệp của Next.
  title: { template: "%s · UD_NEXUS", default: "UD_NEXUS" },
  description: "Hệ sinh thái Đổi mới Sáng tạo & Nghiên cứu Liên trường ĐHĐN",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="vi" className={`${sans.variable} ${mono.variable}`}>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
