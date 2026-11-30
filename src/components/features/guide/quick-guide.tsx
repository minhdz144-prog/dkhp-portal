import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { bentoCell } from "@/components/features/shell/area-overview";
import { guidesByRole } from "@/lib/guide";
import { cn } from "@/lib/utils";
import { GuidePlayer } from "./guide-player";

/**
 * "XEM NHANH CÁCH DÙNG" trên trang chủ (T8.03) — Server Component: 6 chức năng sinh viên (người dùng chính), trình phát
 * gọn tự chuyển chức năng khi hết video (có Tạm dừng; người dùng tương tác là thôi tự chuyển).
 * Đặt SAU "Tin mới" — dưới mép gấp, `preload="none"` → không làm chậm phần đầu trang; chỉ video đang chọn có `src`.
 * Mọi nút ở đây không phải nút chính (trang chủ v3 chỉ 1 nút chính: "Đăng nhập để đăng ký").
 */
export function QuickGuide() {
  return (
    <section aria-labelledby="xem-nhanh" className={cn(bentoCell, "space-y-5")}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="space-y-1">
          <h2 id="xem-nhanh" className="text-xl font-semibold tracking-tight">
            Xem nhanh cách dùng
          </h2>
          <p className="text-sm text-muted-foreground">Mỗi chức năng một video ngắn quay trên chính Ntt.site — chọn bước bất kỳ để xem lại đúng đoạn đó.</p>
        </div>
        <Link
          href="/huong-dan"
          className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Xem hướng dẫn đầy đủ <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      <GuidePlayer features={guidesByRole("student")} variant="compact" autoAdvance />
    </section>
  );
}
