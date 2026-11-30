/**
 * Màu thương hiệu dùng NGOÀI CSS (manifest, thanh tiêu đề khi cài như ứng dụng, tệp icon) — trùng token sáng trong
 * `globals.css`. Chỉ 1 giá trị cố định, KHÔNG khai theo `media: prefers-color-scheme`: sáng/tối của Ntt.site theo lựa chọn
 * của người dùng (class trên <html>), không theo hệ điều hành → khai theo media sẽ lệch màu.
 */
export const THEME_COLOR = "#0f766e"; // --primary (đọc được cạnh cả giao diện sáng lẫn tối)
export const APP_BACKGROUND = "#faf9f6"; // --background
