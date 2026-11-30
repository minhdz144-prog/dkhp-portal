"use client";

import { CheckCheck } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { markNotificationsReadAction } from "@/server/actions/notification";

/** Nút "Đánh dấu đã đọc tất cả" ở trang Thông báo của tôi (T4.07). */
export function MarkAllReadButton({ disabled }: { disabled: boolean }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={disabled || pending}
      onClick={() =>
        startTransition(async () => {
          const res = await markNotificationsReadAction({ ids: [] });
          if (res.ok) toast.success(`Đã đánh dấu ${res.data.updated} thông báo là đã đọc`);
          else toast.error(res.error);
        })
      }
    >
      <CheckCheck aria-hidden="true" />
      Đánh dấu đã đọc tất cả
    </Button>
  );
}
