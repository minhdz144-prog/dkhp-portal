"use client";

import Link from "next/link";
import { ErrorState } from "@/components/features/common/error-state";

/**
 * Lưới an toàn cho lỗi ở LAYOUT của các khu vực (vd. `RoleGate` trong layout không đọc được phiên vì backend gián đoạn).
 * `error.tsx` của từng khu vực chỉ bọc PAGE bên trong layout đó → lỗi của chính layout bay lên đây, thay vì rơi xuống trang
 * lỗi mặc định (tiếng Anh) của Next. Phát hiện khi kiểm thử tắt backend trên trình duyệt thật (T6.06).
 */
// Next 16.4: prop là `retry` (không phải `reset`)
export default function RootError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main tabIndex={-1} className="mx-auto flex min-h-[60vh] w-full max-w-3xl flex-col justify-center gap-4 p-4 outline-none sm:p-6">
      <ErrorState
        title="Không tải được trang"
        description="Có thể kết nối tới máy chủ đang gián đoạn. Vui lòng thử lại sau ít giây."
        onRetry={retry}
      />
      <Link href="/" className="text-center text-sm text-muted-foreground underline underline-offset-4">
        Về trang chủ
      </Link>
    </main>
  );
}
