"use client";

import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function ToastDemo() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        onClick={() => toast.success("Đăng ký thành công", { description: "IT2101 · Nhóm 02 — 4 tín chỉ" })}
      >
        Toast thành công
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.error("Không thể đăng ký", {
            description: "Lớp đã đủ sĩ số. Hãy chọn nhóm khác của học phần này.",
          })
        }
      >
        Toast lỗi
      </Button>
    </div>
  );
}
