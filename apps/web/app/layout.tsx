import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";

import "./globals.css";

// Tự host qua next/font (design-system.md §3): tải lúc build, trình duyệt không gọi Google Fonts.
const sans = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-be-vietnam-pro",
});

// Phông tiêu đề dùng chung cho cả Khách và sau đăng nhập (variable font, đủ dấu tiếng Việt).
const display = Plus_Jakarta_Sans({
  subsets: ["latin", "vietnamese"],
  display: "swap",
  variable: "--font-plus-jakarta-sans",
});

const mono = JetBrains_Mono({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600"],
  display: "swap",
  variable: "--font-jetbrains-mono",
});

export const metadata: Metadata = {
  // Trang con chỉ khai báo tên trang; tab hiển thị thống nhất dạng "Tên trang · UD_NEXUS".
  // Favicon lấy từ app/icon.svg theo quy ước tệp của Next.
  title: { template: "%s · UD_NEXUS", default: "UD_NEXUS" },
  description: "Hệ sinh thái Đổi mới Sáng tạo & Nghiên cứu Đại học Đà Nẵng",
  // Tên dưới biểu tượng khi cài trên iOS (T-130); manifest nằm ở app/manifest.ts.
  appleWebApp: { title: "UD_NEXUS" },
};

// Khớp --color-primary trong tokens.css.
export const viewport: Viewport = { themeColor: "#0155ae" };

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="vi" className={`${sans.variable} ${display.variable} ${mono.variable}`}>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
