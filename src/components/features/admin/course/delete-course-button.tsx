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
import { deleteCourseAction } from "@/server/actions/course";

/** Nút xóa có hộp thoại xác nhận — MẪU cho thao tác nguy hiểm. Lỗi nghiệp vụ hiện ngay trong hộp thoại. */
export function DeleteCourseButton({ id, code, name }: { id: string; code: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const confirm = () =>
    startTransition(async () => {
      const result = await deleteCourseAction(id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success("Đã xóa học phần", { description: `${code} — ${name}` });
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
      <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Xóa học phần ${code}`} className="text-destructive hover:text-destructive" />}>
        <Trash2 aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Xóa học phần {code}?</DialogTitle>
          <DialogDescription>
            &ldquo;{name}&rdquo; sẽ bị xóa vĩnh viễn. Không thể xóa nếu học phần đã có lớp, đang là tiên quyết hoặc nằm trong CTĐT.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="rounded-lg bg-danger-subtle px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Hủy</DialogClose>
          <Button variant="destructive" onClick={confirm} disabled={pending}>
            {pending ? "Đang xóa…" : "Xóa học phần"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
