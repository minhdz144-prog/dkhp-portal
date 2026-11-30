import type { MetadataRoute } from "next";
import { APP_BACKGROUND, THEME_COLOR } from "@/lib/brand";

/**
 * Manifest (T11.01) — "Cài đặt ứng dụng" / "Thêm vào màn hình chính". KHÔNG có service worker: ứng dụng cài xong vẫn cần
 * mạng (không hứa ngoại tuyến, không lưu gì thêm ở trình duyệt). Icon do `scripts/make-icons.mjs` dựng từ LogoMark.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Ntt.site",
    short_name: "Ntt.site",
    description:
      "Cổng thông tin đào tạo và đăng ký học phần trực tuyến — cổng độc lập, không phải trang chính thức của Trường ĐH Nguyễn Tất Thành.",
    lang: "vi",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    theme_color: THEME_COLOR,
    background_color: APP_BACKGROUND,
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
