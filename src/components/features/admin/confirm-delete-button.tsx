"use client";

import { Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { ServiceResult } from "@/types/result";

/**
 * Nút xóa có hộp thoại xác nhận — DÙNG CHUNG (học kỳ, lớp học phần, đợt đăng ký…).
 * `action` là Server Action truyền từ Server Component (React cho phép truyền Server Action qua prop).
 * Lỗi nghiệp vụ (đang được dùng…) hiện ngay trong hộp thoại.
 */
export function ConfirmDeleteButton({
  action,
  id,
  itemLabel,
  description,
}: {
  action: (id: string) => Promise<ServiceResult<unknown>>;
  id: string;
  /** ví dụ "học kỳ 2026-2027-HK2" */
  itemLabel: string;
  description: string;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const confirm = () =>
    startTransition(async () => {
      const result = await action(id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(`Đã xóa ${itemLabel}`);
      setOpen(false);
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setError(null);
      }}
    >
      <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Xóa ${itemLabel}`} className="text-destructive hover:text-destructive" />}>
        <Trash2 aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Xóa {itemLabel}?</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="rounded-lg bg-danger-subtle px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Hủy</DialogClose>
          <Button variant="destructive" onClick={confirm} disabled={pending}>
            {pending ? "Đang xóa…" : "Xóa"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
