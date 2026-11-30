/**
 * Tên cookie phiên (T6.02) — module nhẹ, không import gì, dùng được ở proxy, Server Action và route handler.
 *  - `lt_session` (httpOnly): token phiên do backend FastAPI cấp; DB chỉ lưu bản băm SHA-256.
 *  - `lt_role` (httpOnly): vai trò, CHỈ để proxy chuyển hướng lạc quan — không ký, không tin cậy.
 */
export const SESSION_COOKIE = "lt_session";
export const ROLE_COOKIE = "lt_role";
