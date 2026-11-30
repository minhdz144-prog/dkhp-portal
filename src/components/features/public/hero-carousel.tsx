"use client";

import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useReducer, useRef, useState, useSyncExternalStore, type FocusEvent, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { HERO_INTERVAL_MS, type HeroSlide } from "@/lib/home-hero";
import { cn } from "@/lib/utils";

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";
const subscribeReduced = (onChange: () => void) => {
  const list = window.matchMedia(REDUCED_QUERY);
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
};
const subscribeVisibility = (onChange: () => void) => {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
};
const noop = () => () => {};

type SlideState = { index: number; visited: readonly boolean[]; changed: boolean };

/** Sang slide `to` (quay vòng); ghi nhớ slide đã xem (ảnh đã tải thì giữ để mờ chéo). */
function goTo(state: SlideState, to: number): SlideState {
  const n = state.visited.length;
  const index = ((to % n) + n) % n;
  if (index === state.index) return state;
  return { index, visited: state.visited.map((v, i) => v || i === index), changed: true };
}

const control =
  "grid size-11 place-items-center rounded-full bg-white/10 ring-1 ring-white/25 transition-colors hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-hero-foreground focus-visible:outline-none";

/**
 * SLIDE ĐẦU TRANG CHỦ (24/11 — Minh chọn, kiểu EduTalk): ảnh trường + tiêu đề lớn đổi theo slide.
 *
 * - Máy tính: chữ ở cột trái trên nền teal ĐẶC, ảnh nửa phải mờ dần trước vùng chữ (`.hero-photo`, E2E đo).
 *   Điện thoại: ảnh trên, chữ dưới — chữ không bao giờ nằm trên ảnh → tương phản luôn đạt (token `--hero*`).
 * - HTML máy chủ = slide 1 đầy đủ (tắt JS vẫn đọc được; EduTalk để chữ `opacity:0` chờ JS — không làm thế).
 *   Nút điều khiển cần JS → ẩn (`invisible` + `inert`, giữ chỗ để không xô bố cục) tới khi hydrate.
 * - Tự chuyển mỗi `HERO_INTERVAL_MS`. Dừng khi: bấm Tạm dừng (WCAG 2.2.2) · tự chọn slide · focus BÀN PHÍM vào dải
 *   (APG carousel — chỉ bật lại bằng nút Tiếp tục) · rê chuột lên dải (tạm thời) · tab ẩn · giảm chuyển động (không tự
 *   chuyển, không có nút Tạm dừng). Đang tự chuyển thì `aria-live="off"` (không đọc to liên tục).
 * - 1 phần tử `<h1>` duy nhất, chữ đổi theo slide; chiều cao khung chữ cố định (`min-h-[Nlh]`) → đổi slide không xô
 *   nội dung bên dưới.
 * - Ảnh: chỉ slide 1 có trong HTML máy chủ (ưu tiên cao); sau hydrate tải thêm slide KẾ, slide đã xem giữ lại để mờ chéo.
 * - THANH TIẾN TRÌNH (Minh 30/11): chấm đang xem là thanh tô đầy dần trong `HERO_INTERVAL_MS` (hoạt ảnh CSS, chỉ để NHÌN —
 *   đồng hồ thật là `setTimeout`). Rê chuột / tab ẩn → thanh + đồng hồ cùng ĐỨNG, rời ra thì chạy NỐT phần còn lại
 *   (`remaining`); Tạm dừng / tự chọn / giảm chuyển động → thanh đầy, đứng yên; Tiếp tục → đoạn mới từ 0.
 */
export function HeroCarousel({ slides }: { slides: readonly HeroSlide[] }) {
  const n = slides.length;
  const hydrated = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  const reduced = useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED_QUERY).matches,
    () => false,
  );
  const hidden = useSyncExternalStore(
    subscribeVisibility,
    () => document.hidden,
    () => false,
  );
  const [state, go] = useReducer(goTo, n, (count) => ({ index: 0, visited: Array.from({ length: count }, (_, i) => i === 0), changed: false }));
  const [stopped, setStopped] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [round, setRound] = useState(0); // tăng khi Tiếp tục → thanh + đồng hồ bắt đầu đoạn mới
  const running = hydrated && !stopped && !reduced && !hidden && !hovered;
  const autoplay = hydrated && !stopped && !reduced; // còn tự chuyển (có thể đang đứng tạm vì rê chuột / tab ẩn)
  const slide = slides[state.index];
  const segment = `${state.index}-${round}`;
  const remaining = useRef(HERO_INTERVAL_MS);

  // Đoạn mới (đổi slide / Tiếp tục) → đủ 1 khoảng. Khai báo TRƯỚC hiệu ứng đồng hồ: dọn của đồng hồ chạy trước.
  useEffect(() => {
    remaining.current = HERO_INTERVAL_MS;
  }, [segment]);

  useEffect(() => {
    if (!running) return;
    const startedAt = Date.now();
    const timer = window.setTimeout(() => go(state.index + 1), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt)); // đứng tạm → giữ phần còn lại
    };
  }, [running, segment, state.index]);

  const choose = (to: number) => {
    setStopped(true);
    go(to);
  };
  const togglePlay = () => {
    if (stopped) setRound((r) => r + 1);
    setStopped((s) => !s);
  };
  const onFocus = (e: FocusEvent<HTMLElement>) => {
    if (e.target instanceof HTMLElement && e.target.matches(":focus-visible")) setStopped(true);
  };
  const onPointerEnter = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse") setHovered(true);
  };
  const showImage = (i: number) => state.visited[i] || (hydrated && i === (state.index + 1) % n);

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Giới thiệu Ntt.site"
      className="relative isolate overflow-hidden bg-hero text-hero-foreground"
      onFocus={onFocus}
      onPointerEnter={onPointerEnter}
      onPointerLeave={() => setHovered(false)}
    >
      <div
        data-hero-photo
        aria-hidden="true"
        className="hero-photo relative h-52 sm:h-72 lg:absolute lg:inset-y-0 lg:right-0 lg:h-auto lg:w-1/2 xl:w-[58%]"
      >
        {slides.map(
          (s, i) =>
            showImage(i) && (
              <Image
                key={s.id}
                src={s.image}
                alt=""
                fill
                sizes="(min-width: 1280px) 58vw, (min-width: 1024px) 50vw, 100vw"
                loading={i === 0 ? "eager" : "lazy"}
                fetchPriority={i === 0 ? "high" : "low"}
                className={cn("object-cover transition-opacity duration-1000 ease-in-out", i === state.index ? "opacity-100" : "opacity-0")}
                style={{ objectPosition: s.position }}
              />
            ),
        )}
      </div>

      <div className="relative mx-auto max-w-7xl px-4 pt-6 pb-16 sm:px-6 lg:flex lg:min-h-[30rem] lg:items-center lg:pt-12 lg:pb-20">
        <div className="w-full lg:max-w-[35rem]">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium ring-1 ring-white/20">
            <span className="size-1.5 rounded-full bg-coral" aria-hidden="true" />
            Dành cho sinh viên Trường ĐH Nguyễn Tất Thành
          </p>

          <div data-hero-text aria-live={running ? "off" : "polite"}>
            <div
              key={state.index}
              role="group"
              aria-roledescription="slide"
              aria-label={`Mục ${state.index + 1} trên ${n}`}
              className={cn(state.changed && "animate-in fade-in slide-in-from-bottom-2 duration-500 motion-reduce:animate-none")}
            >
              <h1 className="mt-5 min-h-[2lh] text-[2rem] leading-[1.15] font-bold tracking-tight text-balance sm:text-5xl lg:text-6xl">
                {slide.title}
              </h1>
              <p className="mt-4 min-h-[4lh] text-base text-hero-muted sm:min-h-[3lh] sm:text-lg">{slide.text}</p>
              {/* Nút PHỤ (outline — không tính là nút chính) nhưng tô màu riêng: outline mặc định không đặt màu chữ →
                  kế thừa chữ trắng của dải = trắng trên trắng (E2E đo tương phản bắt được) */}
              <Button
                variant="outline"
                size="lg"
                className="mt-6 border-transparent bg-hero-foreground text-hero hover:bg-hero-foreground/90 hover:text-hero focus-visible:ring-hero-foreground/80 dark:border-transparent dark:bg-hero-foreground dark:text-hero dark:hover:bg-hero-foreground/90"
                render={<Link href={slide.cta.href} />}
              >
                {slide.cta.label} <ArrowRight aria-hidden="true" />
              </Button>
            </div>
          </div>

          <div
            data-hero-controls
            inert={!hydrated}
            className={cn("mt-8 flex w-fit items-center gap-1", !hydrated && "invisible")}
          >
            <button type="button" aria-label="Mục trước" onClick={() => choose(state.index - 1)} className={cn(control, "hidden sm:grid")}>
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <div className="flex">
              {slides.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Mục ${i + 1}: ${s.title}`}
                  aria-current={i === state.index ? "true" : undefined}
                  onClick={() => choose(i)}
                  className="group grid size-11 place-items-center rounded-full focus-visible:ring-2 focus-visible:ring-hero-foreground focus-visible:outline-none"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "relative h-1.5 overflow-hidden rounded-full transition-all duration-300",
                      i !== state.index
                        ? "w-2.5 bg-hero-foreground/45 group-hover:bg-hero-foreground/75"
                        : autoplay
                          ? "w-9 bg-hero-foreground/35"
                          : "w-6 bg-hero-foreground",
                    )}
                  >
                    {i === state.index && autoplay && (
                      <span
                        key={segment}
                        data-hero-progress
                        className="absolute inset-0 origin-left rounded-full bg-hero-foreground"
                        style={{
                          animation: `hero-progress ${HERO_INTERVAL_MS}ms linear forwards`,
                          animationPlayState: running ? "running" : "paused",
                        }}
                      />
                    )}
                  </span>
                </button>
              ))}
            </div>
            <button type="button" aria-label="Mục sau" onClick={() => choose(state.index + 1)} className={cn(control, "hidden sm:grid")}>
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
            {!reduced && (
              <button
                type="button"
                aria-label={stopped ? "Tiếp tục tự chuyển" : "Tạm dừng tự chuyển"}
                onClick={togglePlay}
                className={cn(control, "ml-2")}
              >
                {stopped ? <Play className="size-4" aria-hidden="true" /> : <Pause className="size-4" aria-hidden="true" />}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
