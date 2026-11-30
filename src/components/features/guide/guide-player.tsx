"use client";

import { ExternalLink, Maximize2, Pause, Play } from "lucide-react";
import Link from "next/link";
import { useCallback, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { GuideFeature } from "@/lib/guide";
import { featureIdFromHash, mediaSrc, nextFeatureId } from "@/lib/guide/player";
import { cn } from "@/lib/utils";
import { ChapterBar } from "./chapter-bar";
import { useGuideVideo } from "./use-guide-video";

/**
 * Chức năng đang chọn của 1 trình phát.
 * - `followHash` (trang `/huong-dan`): = id chức năng (của CHÍNH trình phát này) khớp GẦN NHẤT trên hash URL.
 *   Chọn bằng nút → ghi `#<id>` vào URL (`replaceState`, không thêm lịch sử) → tải lại / chia sẻ link giữ đúng chức năng.
 *   Mở link `/huong-dan#<id>` (P4) → link thắng, kể cả khi trang đang nằm ẩn trong <Activity> (hiện lại thì
 *   `useSyncExternalStore` đăng ký lại và đọc hash mới). Hash của mục khác (`#giang-vien`, id của trình phát khác)
 *   → giữ lựa chọn cũ (review T8.02).
 * - Không `followHash` (trang chủ): chỉ nhớ trong bộ nhớ — không đổi URL trang chủ, tự chuyển không ghi lịch sử.
 */
function createSelectionStore(ids: readonly string[], followHash: boolean) {
  let last: string | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => {
      const id = followHash ? featureIdFromHash(window.location.hash, ids) : null;
      if (id) last = id;
      return last;
    },
    subscribe: (onChange: () => void) => {
      listeners.add(onChange);
      if (followHash) {
        window.addEventListener("hashchange", onChange);
        window.addEventListener("popstate", onChange);
      }
      return () => {
        listeners.delete(onChange);
        window.removeEventListener("hashchange", onChange);
        window.removeEventListener("popstate", onChange);
      };
    },
    select: (id: string) => {
      if (followHash) window.history.replaceState(null, "", `#${id}`);
      last = id;
      listeners.forEach((l) => l());
    },
  };
}

const serverSelection = () => null;
const controlClass = "h-11"; // vùng chạm ≥ 44px ở MỌI khổ (máy tính bảng dọc ≥ 768px cũng chạm tay)

/**
 * TRÌNH PHÁT HƯỚNG DẪN (T8.02): danh sách chức năng · video · thanh đoạn theo bước · Phát/Tạm dừng · danh sách bước
 * bấm-để-tua.
 *
 * - `variant="full"` (`/huong-dan`, 1 trình phát / vai trò): thêm tiêu đề + tóm tắt, mô tả từng bước, Xem cỡ lớn,
 *   Mở trang này, neo `#<id>` của MỌI chức năng ở đầu cột video (nhảy tới đúng video, không phải danh sách bên trái).
 * - `variant="compact"` (trang chủ, T8.03): chỉ tên chức năng + video + bước dạng nút gọn.
 * - `autoAdvance` (T8.03): hết video → chức năng kế (vòng) và phát tiếp, TRỪ KHI người dùng đã tương tác (chạm/bấm
 *   hoặc đưa FOCUS vào trình phát — tự chuyển khi đang focus một nút bước sẽ gỡ nút đó, focus rơi về <body>) hoặc
 *   giảm chuyển động — nội dung tự chuyển > 5 s phải dừng được (WCAG 2.2.2).
 * - `aside`: phần đầu do trang (Server Component) truyền vào — tiêu đề vai trò + giới thiệu.
 * - Không JS: HTML máy chủ có `<video controls src=…>` của chức năng đầu + chữ các bước → vẫn xem được.
 * - Id nội bộ có tiền tố `useId()`: trang chủ ẩn trong <Activity> vẫn nằm trong DOM cùng `/huong-dan` → không trùng id.
 */
export function GuidePlayer({
  features,
  aside,
  variant = "full",
  autoAdvance = false,
}: {
  features: GuideFeature[];
  aside?: ReactNode;
  variant?: "full" | "compact";
  autoAdvance?: boolean;
}) {
  const full = variant === "full";
  const uid = useId();
  const [store] = useState(() => createSelectionStore(features.map((f) => f.id), full));
  const currentId = useSyncExternalStore(store.subscribe, store.get, serverSelection);
  const feature = features.find((f) => f.id === currentId) ?? features[0];
  const interacted = useRef(false);

  const [big, setBig] = useState(false);
  const { attachVideo, videoRef, frameRef, media, hydrated, canPlay, reducedMotion, time, playing, stepIndex, seek, toggle, resetIntent, syncFrom, videoEvents } =
    useGuideVideo({
      may: feature.media.may,
      dt: feature.media.dt,
      autoplay: true,
      suspended: big,
      onEnded: () => {
        // tab nền (`document.hidden`) → không tải + phát video kế khi không ai xem
        if (!autoAdvance || interacted.current || reducedMotion || document.hidden) return;
        resetIntent();
        store.select(nextFeatureId(features.map((f) => f.id), feature.id));
      },
    });
  const [announce, setAnnounce] = useState("");
  const bigVideo = useRef<HTMLVideoElement | null>(null);

  const markInteracted = () => {
    interacted.current = true;
  };

  const select = (id: string) => {
    interacted.current = true;
    if (id === feature.id) return;
    resetIntent();
    store.select(id);
    setAnnounce("");
  };

  const goToStep = (i: number) => {
    if (!media || !canPlay) return;
    interacted.current = true;
    seek(media.chapters[i].t);
    setAnnounce(`Bước ${i + 1}/${feature.steps.length}: ${feature.steps[i].label}`);
  };

  const onToggle = () => {
    interacted.current = true;
    toggle();
  };

  // Video cỡ lớn: bắt đầu đúng chỗ video nhỏ đang dừng; đóng thì video nhỏ nhận lại thời điểm
  // (cleanup của ref: rời trang khi hộp thoại đang mở → video lớn cũng dừng, không chạy ngầm trong <Activity>)
  const attachBig = useCallback(
    (el: HTMLVideoElement | null) => {
      bigVideo.current = el;
      if (!el) return;
      el.currentTime = videoRef.current?.currentTime ?? 0;
      el.play().catch(() => {});
      return () => {
        el.pause();
        bigVideo.current = null;
      };
    },
    [videoRef],
  );
  const onBigChange = (open: boolean) => {
    interacted.current = true;
    if (!open && bigVideo.current) syncFrom(bigVideo.current.currentTime, bigVideo.current.paused);
    setBig(open);
  };

  const step = Math.max(stepIndex, 0);
  // Tỉ lệ khung đặt bằng CSS theo kích thước đo trên tệp (RT10): HTML máy chủ đã đúng khung → không giật bố cục
  const { may, dt } = feature.media;
  const frameStyle = {
    "--ar-may": may ? `${may.width}/${may.height}` : "16/10",
    ...(dt && {
      "--ar-dt": `${dt.width}/${dt.height}`,
      // khung dọc trên điện thoại cao tối đa 70% màn hình → bề ngang co theo đúng tỉ lệ
      "--max-w-dt": `calc(70svh * ${dt.width} / ${dt.height})`,
    }),
  } as React.CSSProperties;

  return (
    <div
      className={cn("grid gap-6 lg:gap-8", full ? "lg:grid-cols-[17rem_minmax(0,1fr)]" : "lg:grid-cols-[15rem_minmax(0,1fr)]")}
      onFocusCapture={markInteracted}
      onPointerDown={markInteracted}
    >
      <div className="min-w-0 space-y-4">
        {aside && <div>{aside}</div>}
        {features.length > 1 && (
          <ul className="grid grid-cols-2 gap-2 lg:grid-cols-1" aria-label="Chọn chức năng">
            {features.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => select(f.id)}
                  aria-current={f.id === feature.id ? "true" : undefined}
                  aria-labelledby={`${uid}-${f.id}-ten`}
                  aria-describedby={full ? `${uid}-${f.id}-tom-tat` : undefined}
                  className="flex min-h-11 w-full flex-col items-start justify-center gap-0.5 rounded-lg border bg-surface px-3 py-2 text-left transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-[current=true]:border-primary aria-[current=true]:bg-primary-subtle"
                >
                  <span id={`${uid}-${f.id}-ten`} className="text-sm font-medium">
                    {f.title}
                  </span>
                  {full && (
                    <span id={`${uid}-${f.id}-tom-tat`} className="hidden text-xs text-muted-foreground lg:block">
                      {f.summary}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="min-w-0 space-y-3">
        {full && (
          <div className="space-y-1">
            <h3 className="relative text-lg font-semibold">
              {features.map((f) => (
                <span key={f.id} id={f.id} aria-hidden="true" className="pointer-events-none absolute top-0 left-0 scroll-mt-24" />
              ))}
              {feature.title}
            </h3>
            <p className="text-sm text-muted-foreground">{feature.summary}</p>
          </div>
        )}

        {media ? (
          <>
            <div
              ref={frameRef}
              style={frameStyle}
              className={cn(
                "relative mx-auto w-full scroll-mt-20 overflow-hidden rounded-2xl border bg-surface-muted",
                dt ? "aspect-(--ar-dt) max-w-(--max-w-dt) md:aspect-(--ar-may) md:max-w-none" : "aspect-(--ar-may)",
              )}
            >
              {canPlay ? (
                <video
                  ref={attachVideo}
                  src={mediaSrc(media, "webm")}
                  poster={mediaSrc(media, "jpg")}
                  preload="none"
                  controls={!hydrated}
                  muted
                  playsInline
                  aria-label={`Video hướng dẫn: ${feature.title}`}
                  onClick={hydrated ? onToggle : undefined}
                  className="size-full cursor-pointer object-contain"
                  {...videoEvents}
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- ảnh bìa tĩnh trong public/, không cần tối ưu ảnh
                <img src={mediaSrc(media, "jpg")} alt="" className="size-full object-contain" />
              )}
              {hydrated && canPlay && !playing && (
                <span aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center">
                  <span className="grid size-14 place-items-center rounded-full bg-foreground/75 text-background shadow-lg">
                    <Play className="size-6 translate-x-0.5" />
                  </span>
                </span>
              )}
            </div>

            <ChapterBar chapters={media.chapters} duration={media.duration} time={time} current={stepIndex} onSeek={goToStep} />

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                className={controlClass}
                onClick={onToggle}
                disabled={!hydrated || !canPlay}
                aria-label={playing ? "Tạm dừng video" : "Phát video"}
              >
                {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                {playing ? "Tạm dừng" : "Phát"}
              </Button>
              <span className="px-1 text-sm text-muted-foreground tabular-nums" aria-hidden="true">
                Bước {step + 1}/{feature.steps.length}
              </span>
              {full && (
                <>
                  <Button variant="ghost" className={controlClass} onClick={() => setBig(true)} disabled={!hydrated || !canPlay}>
                    <Maximize2 aria-hidden="true" />
                    Xem cỡ lớn
                  </Button>
                  <Button variant="outline" className={cn(controlClass, "ml-auto")} render={<Link href={feature.pageHref} prefetch={false} />}>
                    Mở trang này<span className="sr-only">: {feature.title}</span>
                    <ExternalLink aria-hidden="true" />
                  </Button>
                </>
              )}
            </div>
            {!canPlay && <p className="text-sm text-muted-foreground">Trình duyệt này không phát được video — làm theo các bước bên dưới.</p>}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Chức năng này chưa có video — làm theo các bước bên dưới.</p>
        )}

        <p role="status" className="sr-only">
          {announce}
        </p>

        <ol className={full ? "grid gap-1 sm:grid-cols-2" : "flex flex-wrap gap-2"} aria-label={`Các bước: ${feature.title}`}>
          {feature.steps.map((s, i) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => goToStep(i)}
                aria-current={media && i === stepIndex ? "step" : undefined}
                aria-labelledby={`${uid}-${feature.id}-${s.id}-ten`}
                aria-describedby={full ? `${uid}-${feature.id}-${s.id}-mo-ta` : undefined}
                className={cn(
                  "group flex min-h-11 gap-3 text-left transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-[current=step]:bg-primary-subtle",
                  full ? "w-full rounded-lg px-3 py-2.5" : "items-center gap-2 rounded-full border bg-surface py-1.5 pr-3.5 pl-1.5 aria-[current=step]:border-primary",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-6 shrink-0 place-items-center rounded-full border text-xs font-semibold tabular-nums group-aria-[current=step]:border-primary group-aria-[current=step]:bg-primary group-aria-[current=step]:text-primary-foreground",
                    full && "mt-0.5",
                  )}
                >
                  {i + 1}
                </span>
                <span className="min-w-0">
                  <span id={`${uid}-${feature.id}-${s.id}-ten`} className="block text-sm font-medium">
                    <span className="sr-only">Bước {i + 1}: </span>
                    {s.label}
                  </span>
                  {full && (
                    <span id={`${uid}-${feature.id}-${s.id}-mo-ta`} className="block text-sm text-muted-foreground">
                      {s.text}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>

      {full && media && (
        <Dialog open={big} onOpenChange={onBigChange}>
          <DialogContent className="gap-3 p-3 sm:max-w-[min(94vw,1320px)]">
            <DialogTitle className="pr-8">{feature.title}</DialogTitle>
            <video
              ref={attachBig}
              src={mediaSrc(media, "webm")}
              poster={mediaSrc(media, "jpg")}
              controls
              muted
              playsInline
              aria-label={`Video hướng dẫn cỡ lớn: ${feature.title}`}
              className="max-h-[82svh] w-full rounded-lg bg-surface-muted object-contain"
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
