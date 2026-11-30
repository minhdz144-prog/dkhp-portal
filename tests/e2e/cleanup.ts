import { testkit } from "../../scripts/lib/testkit";

/**
 * Dọn dữ liệu kiểm thử E2E (Playwright gọi TRƯỚC và SAU mỗi lượt): học phần "ZZP…", tin "[E2E]…", bản ghi điểm rỗng,
 * khóa tạm của tên cố ý đăng nhập sai, thông báo + hàng chờ của tài khoản demo. Từ T6.06 chạy ở backend Python
 * (`python -m app.scripts.testkit e2e-cleanup` — xem docstring ở đó); không đụng dữ liệu demo khác.
 */
export default async function cleanup() {
  testkit("e2e-cleanup");
}
