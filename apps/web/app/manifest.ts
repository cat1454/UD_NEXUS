// Manifest PWA (N12, T-130): để cài lên màn hình chính. iOS 16.4 trở lên chỉ cho nhận Web Push khi đã cài.
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "UD_NEXUS",
    short_name: "UD_NEXUS",
    description: "Hệ sinh thái Đổi mới Sáng tạo & Nghiên cứu Liên trường ĐHĐN",
    lang: "vi",
    start_url: "/",
    scope: "/",
    display: "standalone",
    // Khớp --color-surface-page và --color-primary trong app/tokens.css.
    background_color: "#f8fafc",
    theme_color: "#0155ae",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
