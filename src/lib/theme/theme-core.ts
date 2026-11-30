import { CONSENT_VERSION } from "@/lib/privacy/consent";
import { CONSENT_KEY, THEME_KEY } from "@/lib/privacy/registry";

/**
 * LÕI GIAO DIỆN SÁNG/TỐI (Giai đoạn 9, T9.02 — thay next-themes) — hàm thuần, chạy được ở máy chủ, trình duyệt và vitest.
 *
 * Vì sao tự viết: next-themes 0.4.6 nghe sự kiện `storage` và GHI LẠI khóa `theme` khi tab khác xóa → không thể tôn trọng
 * "Chỉ dùng thiết yếu" khi mở 2 tab (red team #2). Bản này giữ NGUYÊN hành vi cũ (mặc định theo hệ điều hành, class
 * `light`/`dark` + `color-scheme` trên `<html>`, không nhấp nháy) nhưng CHỈ đọc/ghi `ntt.theme` khi được phép.
 */

export const THEME_PREFS = ["light", "dark", "system"] as const;
export type ThemePref = (typeof THEME_PREFS)[number];
export type ResolvedTheme = "light" | "dark";

export const DARK_QUERY = "(prefers-color-scheme: dark)";

export function isThemePref(value: unknown): value is ThemePref {
  return typeof value === "string" && (THEME_PREFS as readonly string[]).includes(value);
}

/** Giá trị thô trong localStorage → lựa chọn hợp lệ; lạ / thiếu → `system`. */
export function parseThemePref(raw: string | null | undefined): ThemePref {
  return isThemePref(raw) ? raw : "system";
}

export function resolveTheme(pref: ThemePref, systemDark: boolean): ResolvedTheme {
  if (pref === "system") return systemDark ? "dark" : "light";
  return pref;
}

/**
 * Script nội tuyến trong `<head>` (chạy TRƯỚC khi vẽ → không nhấp nháy). Tự chứa — chỉ dùng `document`, `localStorage`,
 * `window.matchMedia`; khóa + phiên bản đồng ý nhúng bằng `JSON.stringify` lúc dựng chuỗi (trang vẫn tĩnh).
 * Điều kiện đọc `ntt.theme` = đúng điều kiện của `parseConsent` + `prefsAllowed` (v khớp, prefs === true, at là chuỗi).
 * CSP hiện tại cho phép script nội tuyến (`'unsafe-inline'`, next.config.ts).
 */
export function themeBootScript(): string {
  const consentKey = JSON.stringify(CONSENT_KEY);
  const themeKey = JSON.stringify(THEME_KEY);
  const query = JSON.stringify(DARK_QUERY);
  return `(function(){var d=document.documentElement,p="system";try{var c=JSON.parse(localStorage.getItem(${consentKey}));if(c&&c.v===${CONSENT_VERSION}&&c.prefs===true&&typeof c.at==="string"){var t=localStorage.getItem(${themeKey});if(t==="light"||t==="dark"||t==="system")p=t}}catch(e){}var r=p;if(p==="system"){r="light";try{if(window.matchMedia(${query}).matches)r="dark"}catch(e){}}d.classList.remove("light","dark");d.classList.add(r);d.style.colorScheme=r})()`;
}
