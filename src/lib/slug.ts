/**
 * Tạo slug ASCII không dấu từ chuỗi tiếng Việt: "Khoa Công nghệ thông tin" → "khoa-cong-nghe-thong-tin".
 * Chữ "đ/Đ" không tách được bằng Unicode NFD nên phải thay riêng.
 */
export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
