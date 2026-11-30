"use client";

import { useMemo, useSyncExternalStore } from "react";
import { onConsentChange, readConsent } from "@/components/features/consent/consent-store";
import { prefsAllowed } from "@/lib/privacy/consent";
import { THEME_KEY } from "@/lib/privacy/registry";
import { DARK_QUERY, parseThemePref, resolveTheme, type ResolvedTheme, type ThemePref } from "@/lib/theme/theme-core";

/**
 * BỘ GIAO DIỆN SÁNG/TỐI (Giai đoạn 9, T9.02 — thay next-themes). Store ngoài React, đọc bằng `useSyncExternalStore`.
 *
 * Ai được ĐỔI class trên `<html>`:
 *   - script đầu trang (`themeBootScript`, lúc tải) — vì thế KHÔNG có effect nào áp giao diện khi mount (không nhấp nháy,
 *     không lệch hydrate);
 *   - `setTheme` (người dùng bấm), hệ điều hành đổi (khi đang `system`), tab khác đổi `ntt.theme` (khi được phép).
 * Ai được GHI `ntt.theme`: CHỈ `setTheme` và lúc chính tab này vừa "Chấp nhận" (lưu lựa chọn đang dùng) — luôn kiểm
 * `prefsAllowed` ngay lúc ghi. KHÔNG BAO GIỜ ghi khi nhận sự kiện `storage` (lỗi của next-themes, red team #2).
 * Rút lại đồng ý → khóa đã bị store đồng ý xóa; giao diện đang hiển thị giữ nguyên trong phiên, tải lại → theo hệ điều hành.
 */

type State = { pref: ThemePref; resolved: ResolvedTheme };

let state: State | null = null;
let snapshot = "";
const listeners = new Set<() => void>();
let detach: (() => void) | null = null;

const systemDark = () => {
  try {
    return window.matchMedia(DARK_QUERY).matches;
  } catch {
    return false;
  }
};

function readStoredPref(): ThemePref | null {
  if (!prefsAllowed(readConsent())) return null;
  try {
    const raw = window.localStorage.getItem(THEME_KEY);
    return raw === null ? null : parseThemePref(raw);
  } catch {
    return null;
  }
}

function writeStoredPref(pref: ThemePref) {
  if (!prefsAllowed(readConsent())) return; // chỉ ghi khi được phép — kiểm NGAY lúc ghi
  try {
    window.localStorage.setItem(THEME_KEY, pref);
  } catch {
    // bị chặn lưu → lần sau theo hệ điều hành; chấp nhận
  }
}

/** Tắt chuyển màu 1 khung khi đổi giao diện (như `disableTransitionOnChange` của next-themes). */
function withoutTransitions(apply: () => void) {
  const style = document.createElement("style");
  style.appendChild(document.createTextNode("*,*::before,*::after{transition:none!important}"));
  document.head.appendChild(style);
  apply();
  window.getComputedStyle(document.body); // ép trình duyệt tính lại kiểu trước khi gỡ
  setTimeout(() => style.remove(), 1);
}

function applyToDocument(resolved: ResolvedTheme) {
  const root = document.documentElement;
  if (root.classList.contains(resolved) && root.style.colorScheme === resolved) return;
  withoutTransitions(() => {
    root.classList.remove("light", "dark");
    root.classList.add(resolved);
    root.style.colorScheme = resolved;
  });
}

function update(pref: ThemePref) {
  const resolved = resolveTheme(pref, systemDark());
  state = { pref, resolved };
  snapshot = `${pref}|${resolved}`;
  applyToDocument(resolved);
  for (const listener of listeners) listener();
}

function init(): State {
  if (state) return state;
  const pref = readStoredPref() ?? "system";
  const root = document.documentElement;
  // Script đầu trang đã áp → đọc lại từ DOM (nguồn thật); script lỗi / không chạy → tự áp
  const fromDom: ResolvedTheme | null = root.classList.contains("dark") ? "dark" : root.classList.contains("light") ? "light" : null;
  const resolved = fromDom ?? resolveTheme(pref, systemDark());
  state = { pref, resolved };
  snapshot = `${pref}|${resolved}`;
  if (!fromDom) applyToDocument(resolved);
  return state;
}

function attach() {
  const media = window.matchMedia(DARK_QUERY);
  const onSystem = () => {
    if (init().pref === "system") update("system");
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_KEY && event.key !== null) return;
    if (!prefsAllowed(readConsent())) return;
    update(parseThemePref(event.newValue)); // CHỈ áp dụng, không ghi (newValue = null → system)
  };
  const offConsent = onConsentChange((sameTab) => {
    if (!prefsAllowed(readConsent())) return; // từ chối / rút lại: giữ giao diện đang hiện, không ghi
    // Vừa "Chấp nhận" ở CHÍNH tab này mà người dùng đã chọn sáng/tối trong phiên → lựa chọn đang dùng thắng (kể cả khi
    // `setConsent` vừa chuyển khóa `theme` cũ của next-themes sang `ntt.theme` — review T9.04)
    if (sameTab && init().pref !== "system") {
      writeStoredPref(init().pref);
      return;
    }
    const stored = readStoredPref();
    if (stored && stored !== init().pref) update(stored); // tab khác đổi / khôi phục lựa chọn cũ
  });
  media.addEventListener("change", onSystem);
  window.addEventListener("storage", onStorage);
  return () => {
    media.removeEventListener("change", onSystem);
    window.removeEventListener("storage", onStorage);
    offConsent();
  };
}

function subscribe(listener: () => void) {
  init();
  listeners.add(listener);
  if (!detach) detach = attach();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && detach) {
      detach();
      detach = null;
    }
  };
}

const getSnapshot = () => {
  init();
  return snapshot;
};
const getServerSnapshot = () => "";

export function setTheme(pref: ThemePref) {
  init();
  update(pref);
  writeStoredPref(pref);
}

export type ThemeApi = { theme: ThemePref; resolvedTheme: ResolvedTheme | undefined; setTheme: (pref: ThemePref) => void };

/** Cùng dáng với `useTheme()` của next-themes; máy chủ / lúc hydrate: `theme = "system"`, `resolvedTheme = undefined`. */
export function useTheme(): ThemeApi {
  const raw = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return useMemo(() => {
    const [pref, resolved] = raw.split("|");
    return {
      theme: parseThemePref(pref),
      resolvedTheme: resolved === "dark" || resolved === "light" ? resolved : undefined,
      setTheme,
    };
  }, [raw]);
}

/** Giữ store luôn được nghe (hệ điều hành đổi, tab khác đổi) kể cả trang không có nút đổi giao diện. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  useTheme();
  return children;
}
