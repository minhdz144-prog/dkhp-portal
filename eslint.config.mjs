import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Giai đoạn 6: facade service giữ NGUYÊN chữ ký cũ (actor, now…) dù backend tự lấy từ phiên → đặt tên `_actor`
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Kết quả Playwright (tự sinh)
    "playwright-report/**",
    "test-results/**",
    // Backend Python (Giai đoạn 6) — có ruff riêng; .venv chứa JS của pyright
    "backend/**",
    // Thư mục ẩn cục bộ trên máy tác giả (không phải mã nguồn khóa luận)
    ".*/**",
    "plans/**",
    // Kiểu sinh tự động từ OpenAPI (npm run api:types)
    "src/types/api.gen.ts",
  ]),
]);

export default eslintConfig;
