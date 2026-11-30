"use client";

import { CookieBanner } from "./cookie-banner";
import { CookieSettingsDialog } from "./cookie-settings-dialog";

/** Gắn 1 lần ở `Providers` (mọi trang): banner lần đầu + hộp "Cài đặt cookie" dùng chung. */
export function CookieConsent() {
  return (
    <>
      <CookieBanner />
      <CookieSettingsDialog />
    </>
  );
}
