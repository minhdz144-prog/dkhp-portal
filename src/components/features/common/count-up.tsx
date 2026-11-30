"use client";

import { useEffect, useRef, useState } from "react";
import { countUpValue } from "@/lib/count-up";

const DURATION_MS = 800;

/**
 * SỐ ĐẾM ĐỘNG (T8.03) — máy chủ render SỐ THẬT (không JS / công cụ tìm kiếm / trình đọc màn hình đều thấy đúng).
 * Chỉ khi đã hydrate + phần tử CHƯA ở trong khung nhìn + không giảm chuyển động thì mới đặt về 0 (ở dưới mép gấp nên
 * người dùng không thấy nháy) rồi đếm lên ≤ 800 ms khi cuộn tới. Số trên màn hình `aria-hidden`; trình đọc màn hình
 * đọc số thật trong `sr-only`. setState chỉ trong callback bất đồng bộ (IntersectionObserver / rAF), không trong effect.
 */
export function CountUp({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [display, setDisplay] = useState<number | null>(null); // null = số thật

  useEffect(() => {
    const el = ref.current;
    if (!el || value <= 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let first = true;
    let frame = 0;
    const io = new IntersectionObserver(([entry]) => {
      const wasFirst = first;
      first = false;
      if (!entry.isIntersecting) {
        if (wasFirst) setDisplay(0); // đang khuất từ đầu → về 0, chờ cuộn tới
        return;
      }
      io.disconnect();
      if (wasFirst) {
        setDisplay(null); // đã trong khung nhìn ngay từ đầu → số thật (kể cả khi <Activity> hiện lại lúc đang là 0)
        return;
      }
      const start = performance.now();
      const tick = (now: number) => {
        const p = (now - start) / DURATION_MS;
        setDisplay(p >= 1 ? null : countUpValue(p, value));
        if (p < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value]);

  return (
    <>
      <span ref={ref} aria-hidden="true" data-count-up="" className="tabular-nums">
        {display ?? value}
      </span>
      <span className="sr-only">{value}</span>
    </>
  );
}
