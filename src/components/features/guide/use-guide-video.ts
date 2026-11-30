"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type SyntheticEvent } from "react";
import { stepIndexAt, type GuideMedia } from "@/lib/guide/player";

/**
 * Điều khiển 1 video hướng dẫn (T8.02). Mọi giá trị phụ thuộc trình duyệt đọc qua `useSyncExternalStore` với snapshot
 * MÁY CHỦ cố định (mẫu `login-form.tsx`) → HTML máy chủ luôn là bản máy tính + `controls` (không JS vẫn phát được),
 * hydrate không lệch; sau đó điện thoại đổi sang bản dọc TRƯỚC khi phát (`preload="none"` nên chưa tải bản máy tính).
 *
 * Quy tắc phát:
 * - Tự phát (không tiếng) khi ≥ 50% khung video trong khung nhìn — đủ để thấy nội dung; chỉ tự DỪNG khi khuất HẲN
 *   (2 ngưỡng khác nhau = có độ trễ): bấm một bước nằm dưới video làm trang cuộn, video còn lộ một phần vẫn phát
 *   (E2E tìm ra: 1 ngưỡng 50% làm video dừng ngay sau khi bấm bước). Bấm bước khi video chưa lộ đủ → cuộn video vào khung.
 * - `prefers-reduced-motion: reduce` → không tự phát (người dùng bấm Phát).
 * - Người dùng bấm Tạm dừng → không tự phát lại cho tới khi bấm Phát/chọn bước/chọn chức năng.
 * - Trình duyệt không phát được VP9 (bộ quay của Playwright mã hóa VP9) → `canPlay = false`, chỉ hiện ảnh bìa + các bước.
 * - Xem hết video → coi như người dùng đã dừng (không tự phát lại từ đầu mỗi lần cuộn qua).
 * - Rời trang: Next (cacheComponents) giữ trang cũ trong `<Activity>` ẩn — KHÔNG gỡ DOM, nhưng tháo ref/effect → `pause()`
 *   ở cleanup của REF (RT11; ref thay vì effect: video gắn lại thì cleanup vẫn dừng đúng phần tử đang gắn). Thiếu → video
 *   chạy ngầm (E2E + đột biến đã chứng minh).
 */

const MOBILE_QUERY = "(width < 48rem)"; // ĐÚNG mốc `md` của Tailwind v4 (kể cả bề rộng lẻ 767,5px khi phóng to)
const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";
const IN_VIEW_RATIO = 0.5;

type Visibility = "out" | "partial" | "in";

const subscribeQuery = (query: string) => (onChange: () => void) => {
  const list = window.matchMedia(query);
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
};
const subscribeMobile = subscribeQuery(MOBILE_QUERY);
const subscribeReduced = subscribeQuery(REDUCED_QUERY);
const isMobile = () => window.matchMedia(MOBILE_QUERY).matches;
const isReduced = () => window.matchMedia(REDUCED_QUERY).matches;
const noop = () => () => {};

let vp9Support: boolean | null = null;
function canPlayVp9(): boolean {
  vp9Support ??= document.createElement("video").canPlayType('video/webm; codecs="vp9"') !== "";
  return vp9Support;
}

/** true sau khi hydrate (máy chủ + lần hydrate đầu: false). */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

export function useGuideVideo({
  may,
  dt,
  autoplay,
  suspended = false,
  onEnded,
}: {
  may: GuideMedia | null;
  dt: GuideMedia | null;
  autoplay: boolean;
  suspended?: boolean;
  /** Hết video (sau khi đã đánh dấu "người dùng dừng") — trang chủ dùng để tự chuyển chức năng (T8.03). */
  onEnded?: () => void;
}) {
  const hydrated = useHydrated();
  const mobile = useSyncExternalStore(subscribeMobile, isMobile, () => false);
  const reducedMotion = useSyncExternalStore(subscribeReduced, isReduced, () => false);
  const canPlay = useSyncExternalStore(noop, canPlayVp9, () => true);
  const media = (mobile && dt) || may;

  const videoRef = useRef<HTMLVideoElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const userPaused = useRef(false);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [visibility, setVisibility] = useState<Visibility>("out");

  // Gắn thẻ video. Cleanup của ref chạy khi gỡ component VÀ khi <Activity> ẩn trang → dừng đúng phần tử đó.
  // useCallback rỗng: hàm ref đổi danh tính mỗi lần render thì React gọi cleanup → video bị dừng sau mỗi `timeupdate`.
  const attachVideo = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (!el) return;
    return () => {
      el.pause();
      videoRef.current = null;
    };
  }, []);

  // Theo dõi khung nhìn. Cleanup đặt lại "ngoài khung" để lúc <Activity> hiện lại không phát theo trạng thái cũ.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const io = new IntersectionObserver(
      ([entry]) => setVisibility(!entry.isIntersecting ? "out" : entry.intersectionRatio >= IN_VIEW_RATIO ? "in" : "partial"),
      { threshold: [0, IN_VIEW_RATIO] },
    );
    io.observe(frame);
    return () => {
      io.disconnect();
      setVisibility("out");
    };
  }, []);

  const file = media?.file;
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !file) return;
    if (visibility === "out" || suspended) {
      video.pause();
      return;
    }
    if (visibility === "in" && autoplay && !reducedMotion && canPlay && !userPaused.current) video.play().catch(() => {}); // bị chặn → nút Phát
  }, [visibility, suspended, autoplay, reducedMotion, canPlay, file]);

  const play = () => {
    userPaused.current = false;
    videoRef.current?.play().catch(() => {});
  };

  /**
   * Tua tới giây `t` rồi phát. Chưa có metadata (`preload="none"`) → trình duyệt nhớ mốc, tua ngay khi tải xong đầu tệp.
   * Video chưa lộ đủ (vd. điện thoại: danh sách bước nằm dưới video cao 70% màn hình) → cuộn video vào khung nhìn.
   */
  const seek = (t: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = t;
    setTime(t);
    play();
    if (visibility !== "in") frameRef.current?.scrollIntoView({ block: "nearest", behavior: reducedMotion ? "auto" : "smooth" });
  };

  const toggle = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) play();
    else {
      userPaused.current = true;
      video.pause();
    }
  };

  /** Chọn chức năng khác = muốn xem → cho phép tự phát lại. */
  const resetIntent = () => {
    userPaused.current = false;
  };

  /** Đồng bộ từ video cỡ lớn khi đóng hộp thoại: thời điểm + ý muốn (đã dừng ở cỡ lớn → không tự phát lại). */
  const syncFrom = (t: number, paused: boolean) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = t;
    setTime(t);
    userPaused.current = paused;
  };

  const videoEvents = {
    onTimeUpdate: (e: SyntheticEvent<HTMLVideoElement>) => setTime(e.currentTarget.currentTime),
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onEnded: () => {
      userPaused.current = true;
      onEnded?.();
    },
    // đổi `src` (chọn chức năng khác / sang bản điện thoại) → về đầu, chưa phát
    onEmptied: () => {
      setPlaying(false);
      setTime(0);
    },
  };

  const stepIndex = media ? stepIndexAt(media.chapters, time) : -1;

  return { attachVideo, videoRef, frameRef, media, hydrated, canPlay, reducedMotion, time, playing, stepIndex, seek, toggle, resetIntent, syncFrom, videoEvents };
}
