"use client";

import { ErrorState } from "@/components/features/common/error-state";

// Next 16.4: prop là `retry` (không phải `reset`)
export default function PeriodsError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="mx-auto w-full max-w-6xl p-4 sm:p-6">
      <ErrorState
        title="Không tải được danh sách đợt đăng ký"
        description="Có thể kết nối tới cơ sở dữ liệu đang gián đoạn. Vui lòng thử lại."
        onRetry={retry}
      />
    </div>
  );
}
