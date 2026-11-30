"use client";

import { useMemo, useSyncExternalStore } from "react";
import { parseConsent, PREFS_KEYS, serializeConsent, type ConsentSnapshot, type ConsentState } from "@/lib/privacy/consent";
import { CONSENT_KEY, LEGACY_THEME_KEY, THEME_KEY } from "@/lib/privacy/registry";
import { isThemePref } from "@/lib/theme/theme-core";

/**
 * STORE ĐỒNG Ý COOKIE phía trình duyệt (Giai đoạn 9, T9.01).
 *
 * - `useConsent()` → `"unknown"` (máy chủ / lúc hydrate) | `null` (chưa quyết) | bản ghi. `getSnapshot` trả CHUỖI THÔ
 *   (ổn định giữa các lần gọi — trả object mới mỗi lần làm React báo lỗi, red team #13), parse bằng `useMemo`.
 * - Đồng bộ giữa các tab bằng sự kiện `storage`; cùng tab bằng sự kiện `ntt:consent`.
 * - localStorage bị chặn (chế độ riêng tư, chính sách trình duyệt) → nhớ lựa chọn TRONG BỘ NHỚ cho tới khi tải lại
 *   (banner vẫn đóng được, trang không hỏng).
 */

const CONSENT_EVENT = "ntt:consent";

/** Lựa chọn trong bộ nhớ khi không ghi được localStorage. */
let memoryRaw: string | null = null;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readRaw(): string | null {
  try {
    return storage()?.getItem(CONSENT_KEY) ?? memoryRaw;
  } catch {
    return memoryRaw;
  }
}

const subscribe = (onChange: () => void) => onConsentChange(onChange);
const getServerSnapshot = () => undefined;

/** Đọc bản ghi đồng ý ngay (ngoài React — vd. bộ giao diện khi người dùng bấm đổi sáng/tối). */
export function readConsent(): ConsentState | null {
  return parseConsent(readRaw());
}

/** Nghe thay đổi đồng ý: `sameTab` = do chính tab này ghi (`setConsent`), false = tab khác (sự kiện `storage`). */
export function onConsentChange(listener: (sameTab: boolean) => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === CONSENT_KEY || event.key === null) listener(false); // null = tab khác gọi localStorage.clear()
  };
  const onLocal = () => listener(true);
  window.addEventListener("storage", onStorage);
  window.addEventListener(CONSENT_EVENT, onLocal);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CONSENT_EVENT, onLocal);
  };
}

export function useConsent(): ConsentSnapshot {
  const raw = useSyncExternalStore<string | null | undefined>(subscribe, readRaw, getServerSnapshot);
  return useMemo(() => (raw === undefined ? "unknown" : parseConsent(raw)), [raw]);
}

/**
 * Ghi lựa chọn (banner, hộp "Cài đặt cookie").
 *  - `prefs = false` → XÓA NGAY mọi khóa nhóm "Ghi nhớ tùy chọn" + khóa cũ `theme` của next-themes.
 *  - `prefs = true` → chuyển khóa cũ `theme` sang `ntt.theme` (người đã chọn sáng/tối trước Giai đoạn 9 không mất lựa chọn).
 * Ghi bản ghi đồng ý TRƯỚC, xóa khóa SAU: tab khác nhận sự kiện `storage` theo đúng thứ tự này → thấy "từ chối" trước
 * khi thấy `ntt.theme` bị xóa → giữ giao diện đang hiện, không đổi theo.
 */
export function setConsent(prefs: boolean) {
  const raw = serializeConsent(prefs);
  const ls = storage();
  try {
    if (!ls) throw new Error("no storage");
    ls.setItem(CONSENT_KEY, raw);
    memoryRaw = null;
    if (prefs) {
      const legacy = ls.getItem(LEGACY_THEME_KEY);
      if (isThemePref(legacy) && ls.getItem(THEME_KEY) === null) ls.setItem(THEME_KEY, legacy);
      ls.removeItem(LEGACY_THEME_KEY);
    } else {
      for (const key of [...PREFS_KEYS, LEGACY_THEME_KEY]) ls.removeItem(key);
    }
  } catch {
    memoryRaw = raw;
  }
  window.dispatchEvent(new Event(CONSENT_EVENT));
}

/* ---- Hộp thoại "Cài đặt cookie": mở từ chân trang, menu người dùng, trang /quyen-rieng-tu ---- */

let settingsOpen = false;
const settingsListeners = new Set<() => void>();

function setSettingsOpen(open: boolean) {
  if (settingsOpen === open) return;
  settingsOpen = open;
  for (const listener of settingsListeners) listener();
}

function subscribeSettings(listener: () => void) {
  settingsListeners.add(listener);
  return () => {
    settingsListeners.delete(listener);
  };
}

/** Chỗ trả focus khi đóng hộp thoại (mặc định: phần tử đang focus lúc mở; menu người dùng truyền nút mở menu). */
let returnFocus: Element | null = null;

export function openCookieSettings(returnFocusTo?: Element | null) {
  returnFocus = returnFocusTo ?? document.activeElement;
  setSettingsOpen(true);
}

export function lastFocusBeforeSettings(): Element | null {
  return returnFocus;
}

export function useCookieSettingsOpen(): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore(
    subscribeSettings,
    () => settingsOpen,
    () => false,
  );
  return [open, setSettingsOpen];
}
