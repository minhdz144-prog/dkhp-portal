"use client";

import { Popover } from "@base-ui/react/popover";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { readConsent, useConsent } from "@/components/features/consent/consent-store";
import { Button } from "@/components/ui/button";
import { HINT_SETS, waitForValue, type HintStep } from "@/lib/guide/hints";
import { prefsAllowed } from "@/lib/privacy/consent";
import { HINTS_KEY, markSeen, parseHints, serializeHints, type HintScreen, type HintsState } from "@/lib/guide/hints-storage";

const WAIT_MS = 5_000;
const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** localStorage có thể ném lỗi (chế độ riêng tư, bị chặn) → coi như TẮT gợi ý (không bao giờ làm hỏng trang). */
function readHints(): HintsState | null {
  try {
    return parseHints(window.localStorage.getItem(HINTS_KEY));
  } catch {
    return null;
  }
}

function updateHints(update: (state: HintsState) => HintsState) {
  // T9.03 (review): kiểm đồng ý NGAY lúc ghi — popup có thể còn mở sau khi đồng ý bị rút ở tab khác (bfcache bỏ lỡ `storage`)
  if (!prefsAllowed(readConsent())) return;
  try {
    const state = parseHints(window.localStorage.getItem(HINTS_KEY));
    window.localStorage.setItem(HINTS_KEY, serializeHints(update(state)));
  } catch {
    // không ghi được → lần sau có thể hiện lại; chấp nhận
  }
}

/** Phần tử đích đang HIỆN (bỏ tab ẩn, khối chỉ có trên máy tính…); nhiều phần tử → ưu tiên cái không bị vô hiệu. */
function findTarget(step: HintStep): HTMLElement | null {
  const visible = [...document.querySelectorAll<HTMLElement>(`[data-guide="${step.target}"]`)].filter(
    (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden",
  );
  const enabled = visible.find((el) => !(el as HTMLButtonElement).disabled);
  return enabled ?? (step.enabledOnly ? null : (visible[0] ?? null));
}

const prefersReduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Found = { step: HintStep; el: HTMLElement };

/**
 * GỢI Ý KHI VÀO CHỨC NĂNG LẦN ĐẦU (T8.04) — 2–3 bước chỉ thẳng vào phần tử cần bấm (`data-guide`), định vị bằng
 * Base UI `Popover` có sẵn (`anchor`) — không thư viện tour.
 * - KHÔNG modal, KHÔNG cướp focus (`initialFocus={false}`), không nền mờ; popup ở portal (ngoài `main` → không đụng luật
 *   "1 nút chính"); `aria-label="Gợi ý"` (Base UI gắn role="dialog"). Đóng bằng bàn phím → trả focus về phần tử đích.
 * - Mọi cách đóng (Đã hiểu / Esc / bấm ra ngoài — nút bên dưới vẫn chạy) = đã xem màn này; "Tắt mọi gợi ý" = tắt hẳn.
 *   Vuốt cuộn trên điện thoại KHÔNG tính là bấm ra ngoài (Base UI coi touchmove > 10px là outside-press — review T8.04).
 * - Chỉ mở khi đích của BƯỚC 1 đã có (cùng đợt dữ liệu với trang; chờ ≤ 5 s nếu stream sau <Suspense>) và người dùng
 *   chưa thao tác gì, không có hộp thoại modal đang mở — không bao giờ bật lên giữa chừng đè hộp thoại (review T8.04).
 *   Bước có đích không có / đang ẩn / bị vô hiệu (`enabledOnly`) → bỏ; không còn bước nào → không hiện và KHÔNG đánh dấu
 *   đã xem (vd. TKB chưa có lớp, điểm đã khóa — lần sau đủ điều kiện sẽ hiện).
 * - Ghi nhớ theo thiết bị (1 khóa `ntt.hints`, `hints-storage.ts`). Đặt là con ĐẦU của khung nội dung (focus guard của
 *   Base UI chèn tại chỗ — ở cuối sẽ làm `space-y` thêm lề dưới cho phần tử trước).
 */
export function FirstVisitHint({ screen }: { screen: HintScreen }) {
  const consent = useConsent();
  // T9.03: gợi ý ghi "đã xem" vào `ntt.hints` (nhóm "Ghi nhớ tùy chọn") → CHỈ RENDER khi được phép (điều kiện ở NGOÀI, không
  // nằm trong effect `[screen]` — red team #14). Quyết 1 lần khi đọc được đồng ý: vừa bấm "Chấp nhận" trên banner thì không
  // bật gợi ý lên giữa chừng (lần mở màn sau mới hiện); rút lại → ẩn ngay.
  const [allowedAtStart, setAllowedAtStart] = useState<boolean | null>(null);
  if (allowedAtStart === null && consent !== "unknown") setAllowedAtStart(prefsAllowed(consent));
  return allowedAtStart && prefsAllowed(consent) ? <FirstVisitHintPopup screen={screen} /> : null;
}

function FirstVisitHintPopup({ screen }: { screen: HintScreen }) {
  const [shown, setShown] = useState<{ steps: Found[]; index: number } | null>(null);
  const active = useRef(false); // đang hiện → <Activity> hiện lại trang thì giữ nguyên bước, không mở lại từ đầu

  useEffect(() => {
    if (active.current) return;
    const state = readHints();
    if (!state || state.off || state.seen.includes(screen)) return;
    const steps = HINT_SETS[screen];
    const controller = new AbortController();
    let interacted = false;
    const onInteract = () => {
      interacted = true;
    };
    document.addEventListener("pointerdown", onInteract, { capture: true, signal: controller.signal });
    document.addEventListener("keydown", onInteract, { capture: true, signal: controller.signal });
    const observe = (onChange: () => void) => {
      const mo = new MutationObserver(onChange);
      mo.observe(document.body, { childList: true, subtree: true });
      return () => mo.disconnect();
    };
    void waitForValue(() => findTarget(steps[0]), observe, WAIT_MS, controller.signal).then((first) => {
      if (controller.signal.aborted) return;
      controller.abort(); // gỡ nghe thao tác
      if (!first || interacted || document.querySelector('[aria-modal="true"]')) return;
      const found = steps.map((step) => ({ step, el: findTarget(step) })).filter((x): x is Found => x.el !== null);
      if (found.length === 0) return;
      found[0].el.scrollIntoView({ block: "nearest", behavior: prefersReduced() ? "auto" : "smooth" });
      active.current = true;
      setShown({ steps: found, index: 0 });
    });
    return () => controller.abort();
  }, [screen]);

  const current = shown?.steps[shown.index];
  if (!shown || !current) return null;

  const total = shown.steps.length;
  const last = shown.index === total - 1;
  const close = (how: "seen" | "off") => {
    updateHints((s) => (how === "off" ? { ...s, off: true } : markSeen(s, screen)));
    active.current = false;
    setShown(null);
  };
  const next = () => {
    const step = shown.steps[shown.index + 1];
    const el = findTarget(step.step) ?? step.el; // danh sách có thể vừa vẽ lại → lấy lại phần tử đang hiện
    el.scrollIntoView({ block: "nearest", behavior: prefersReduced() ? "auto" : "smooth" });
    setShown({ steps: shown.steps.map((s, i) => (i === shown.index + 1 ? { ...s, el } : s)), index: shown.index + 1 });
  };
  // Đóng bằng bàn phím → focus về phần tử đích (hoặc phần tử bấm được đầu tiên bên trong), không rơi về <body>
  const focusAfterClose = (type: string) => {
    if (type !== "keyboard") return false;
    const el = current.el;
    return el.isConnected ? (el.matches(FOCUSABLE) ? el : el.querySelector<HTMLElement>(FOCUSABLE)) : null;
  };

  return (
    <Popover.Root
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (details.reason === "outside-press" && details.event?.type === "touchmove") return; // vuốt cuộn ≠ bấm ra ngoài
        close("seen");
      }}
    >
      <Popover.Portal>
        <Popover.Positioner
          anchor={current.el}
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 data-[anchor-hidden]:invisible"
        >
          <Popover.Popup
            initialFocus={false}
            finalFocus={focusAfterClose}
            aria-label="Gợi ý"
            className="w-[min(22rem,calc(100vw-1.5rem))] rounded-xl border bg-popover p-4 text-sm text-popover-foreground shadow-lg outline-none"
          >
            <p className="text-xs font-medium text-muted-foreground tabular-nums">
              Gợi ý · Bước {shown.index + 1}/{total}
            </p>
            <p className="mt-1 font-semibold">{current.step.title}</p>
            <Popover.Description className="mt-1 text-muted-foreground">{current.step.text}</Popover.Description>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={last ? () => close("seen") : next}>
                {last ? "Đã hiểu" : "Tiếp"}
              </Button>
              {current.step.videoId && (
                <Button variant="ghost" onClick={() => close("seen")} render={<Link href={`/huong-dan#${current.step.videoId}`} />}>
                  Xem video
                </Button>
              )}
              <button
                type="button"
                onClick={() => close("off")}
                className="ml-auto min-h-10 rounded-sm px-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                Tắt mọi gợi ý
              </button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
