import { assertFakeBackend } from "../../scripts/lib/fake-env.mjs";
import cleanup from "./cleanup";

/**
 * Global setup RIÊNG (Gđ 10 #7 · T11.03): BẮT BUỘC backend :8000 là ĐỒ GIẢ (AI, mail, tiền tố mật khẩu) rồi mới dọn dữ liệu thử.
 * `reuseExistingServer: true` → `env` của webServer vô tác dụng khi đã có backend chạy sẵn (vd. `npm run dev` với Gemini /
 * SMTP thật trong `.env.local`) → E2E sẽ đốt hạn mức thật, gửi mail thật. `/health` chỉ báo chế độ khi có khóa nội bộ.
 */
export default async function globalSetup() {
  await assertFakeBackend((process.env.API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, ""));
  await cleanup();
}
