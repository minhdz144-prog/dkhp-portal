"use client";

import type { GuideChapter } from "@/lib/guide/player";
import { cn } from "@/lib/utils";

/**
 * Thanh tiến độ CHIA ĐOẠN theo bước (T8.02): mỗi đoạn dài theo thời lượng của bước, phần đã xem tô bằng biến CSS `--p`.
 * Chỉ để nhìn + bấm chuột — `aria-hidden`, nút `tabIndex={-1}`: người dùng bàn phím/trình đọc màn hình tua bằng
 * danh sách bước ngay bên dưới (không lặp 2 bộ nút cùng chức năng trong thứ tự Tab).
 * Đoạn đầu tính từ giây 0 (gộp phần mở đầu ~0,7 s trước mốc bước 1).
 */
export function ChapterBar({
  chapters,
  duration,
  time,
  current,
  onSeek,
}: {
  chapters: readonly GuideChapter[];
  duration: number;
  time: number;
  current: number;
  onSeek: (index: number) => void;
}) {
  if (chapters.length === 0 || duration <= 0) return null;
  return (
    <div aria-hidden="true" className="flex gap-1">
      {chapters.map((c, i) => {
        const start = i === 0 ? 0 : c.t;
        const end = chapters[i + 1]?.t ?? duration;
        const span = Math.max(end - start, 0.1);
        const progress = Math.min(Math.max((time - start) / span, 0), 1);
        return (
          <button
            key={c.id}
            type="button"
            tabIndex={-1}
            // bấm chuột không đưa focus vào nút nằm trong vùng aria-hidden (Chromium focus nút khi bấm)
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSeek(i)}
            style={{ flexGrow: span }}
            className="group flex h-6 min-w-3 basis-0 cursor-pointer items-center"
          >
            <span
              style={{ "--p": progress } as React.CSSProperties}
              className={cn(
                "relative block h-1.5 w-full overflow-hidden rounded-full bg-border transition-[height] group-hover:h-2.5",
                i === current && "h-2.5",
              )}
            >
              <span className="absolute inset-y-0 left-0 w-[calc(var(--p)*100%)] rounded-full bg-primary" />
            </span>
          </button>
        );
      })}
    </div>
  );
}
