import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/**
 * Header bảo mật (T4.08) — áp cho mọi đường dẫn.
 * CSP KHÔNG dùng nonce: dự án bật Partial Prerender (cacheComponents), mà PPR không tương thích nonce
 * (node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md, mục "Without Nonces").
 * → 'unsafe-inline' cho script/style (Next + giao diện sáng/tối chèn script nội tuyến), nhưng CHỈ nguồn 'self':
 *   không tải script/ảnh/font/khung từ tên miền khác. Nội dung tin đã được làm sạch HTML lúc thu thập (allowlist).
 * Ảnh trong tin là ảnh nội bộ (/images/…) — đã kiểm tra data/ntt/news.json.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  // chống clickjacking (trình duyệt cũ không hiểu frame-ancestors)
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  // HSTS chỉ có tác dụng trên HTTPS (Vercel); trên http://localhost trình duyệt bỏ qua
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

// Backend FastAPI (Giai đoạn 6). Trình duyệt chỉ chạm được /api/py/health (cùng nguồn → CSP 'self' giữ nguyên);
// thao tác GHI bị FastAPI chặn nếu thiếu X-Internal-Key (chỉ server Next có) → không vòng qua CSRF được.
const apiUrl = (process.env.API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false, // không lộ "X-Powered-By: Next.js"
  // Bản dev mặc định in THAM SỐ của Server Action ra cửa sổ lệnh → mật khẩu, email, ngày sinh nằm rõ trong log
  logging: { serverFunctions: false },
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      // Video + ảnh bìa hướng dẫn (T8.02, RT2): 7 ngày, KHÔNG `immutable` (thu hồi được); URL có `?v=<hash>` nên đổi
      // video = URL mới. Thư mục /media/ riêng: nguồn "/huong-dan/:path*" sẽ khớp CẢ trang /huong-dan (trang bị cache 7 ngày).
      // Không chỉ mục tìm kiếm tệp media (trang /huong-dan đã noindex qua metadata gốc).
      {
        source: "/media/huong-dan/:file*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=604800" },
          { key: "X-Robots-Tag", value: "noindex" },
        ],
      },
    ];
  },
  async rewrites() {
    // CHỈ mở /health (review T6.04): mở cả /api/py/* thì mọi GET công khai (vd. news-latest đọc toàn bộ tin) bị gọi
    // thẳng KHÔNG qua cache 'use cache' của Next → dễ bị khuếch đại tải lên Atlas Free. Trình duyệt không cần gì khác.
    return [{ source: "/api/py/health", destination: `${apiUrl}/health` }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
