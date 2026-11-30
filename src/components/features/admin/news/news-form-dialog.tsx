"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormError, FormField } from "@/components/features/admin/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NEWS_CATEGORIES } from "@/lib/news-categories";
import { saveNewsAction } from "@/server/actions/news";
import type { AdminNewsRow } from "@/server/services/news-admin.service";
import { newsInputSchema, type NewsInput } from "@/validations/news";

const CATEGORY_ITEMS = NEWS_CATEGORIES.map((c) => ({ value: c.slug, label: c.name }));
const textareaClass =
  "w-full rounded-lg border border-input bg-card px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none aria-invalid:border-destructive";

/** Hộp thoại đăng / sửa tin. Tin thu thập từ trường: chỉ sửa thông tin chung, nội dung gốc giữ nguyên. */
export function NewsFormDialog({ news }: { news?: AdminNewsRow }) {
  const isEdit = Boolean(news);
  const crawled = Boolean(news?.isCrawled);
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const defaultValues: NewsInput = {
    title: news?.title ?? "",
    tag: news?.tag ?? "THÔNG BÁO",
    category: news?.category ?? "dao-tao",
    excerpt: news?.excerpt ?? "",
    content: news?.content ?? "",
    isPublished: news?.isPublished ?? true,
  };
  const form = useForm<NewsInput>({ resolver: zodResolver(newsInputSchema), defaultValues });
  const { register, control, handleSubmit, formState, setError, reset } = form;
  const errors = formState.errors;

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      const result = await saveNewsAction(news?.id ?? null, values);
      if (!result.ok) {
        setError("root", { message: result.error });
        return;
      }
      toast.success(isEdit ? "Đã cập nhật tin" : "Đã đăng tin", { description: values.isPublished ? "Trang công khai đã cập nhật." : "Tin đang ẩn." });
      setOpen(false);
      if (!isEdit) reset();
    });
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset(defaultValues);
      }}
    >
      <DialogTrigger render={isEdit ? <Button variant="ghost" size="icon-sm" aria-label={`Sửa tin ${news?.title}`} /> : <Button />}>
        {isEdit ? <Pencil aria-hidden="true" /> : (<><Plus aria-hidden="true" /> Đăng tin</>)}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Sửa tin" : "Đăng tin mới"}</DialogTitle>
          <DialogDescription>
            {crawled ? "Tin thu thập từ trang của trường: chỉ sửa thông tin chung, nội dung gốc được giữ nguyên." : "Nội dung soạn bằng văn bản thường — hệ thống tự định dạng đoạn văn, danh sách và liên kết."}
          </DialogDescription>
        </DialogHeader>
        <form id="news-form" onSubmit={onSubmit} className="grid gap-4" noValidate>
          <FormField label="Tiêu đề" htmlFor="title" error={errors.title?.message}>
            <Input id="title" aria-invalid={Boolean(errors.title)} {...register("title")} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Chuyên mục" htmlFor="category" error={errors.category?.message}>
              <Controller
                name="category"
                control={control}
                render={({ field }) => (
                  <Select items={CATEGORY_ITEMS} value={field.value} onValueChange={(v) => field.onChange(v ?? "dao-tao")}>
                    <SelectTrigger id="category" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORY_ITEMS.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </FormField>
            <FormField label="Nhãn" htmlFor="tag" error={errors.tag?.message} hint="Ví dụ: THÔNG BÁO, KẾ HOẠCH. Để trống nếu không cần.">
              <Input id="tag" {...register("tag")} />
            </FormField>
          </div>
          <FormField label="Tóm tắt" htmlFor="excerpt" error={errors.excerpt?.message} hint="Để trống: tự lấy 200 ký tự đầu của nội dung.">
            <textarea id="excerpt" rows={2} className={textareaClass} {...register("excerpt")} />
          </FormField>
          {!crawled && (
            <FormField label="Nội dung" htmlFor="content" error={errors.content?.message} hint='Dòng trống = đoạn mới · dòng bắt đầu "- " = danh sách · URL tự thành liên kết.'>
              <textarea id="content" rows={10} className={textareaClass} aria-invalid={Boolean(errors.content)} {...register("content")} />
            </FormField>
          )}
          <label className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm hover:bg-surface-muted">
            <input type="checkbox" className="size-4 accent-primary" {...register("isPublished")} />
            <span>
              <span className="font-medium">Hiển thị trên cổng công khai</span>
              <span className="block text-muted-foreground">Bỏ chọn để lưu nháp / ẩn tin.</span>
            </span>
          </label>
          <FormError message={errors.root?.message} />
        </form>
        <DialogFooter>
          <Button type="submit" form="news-form" disabled={pending}>
            {pending ? "Đang lưu…" : isEdit ? "Lưu thay đổi" : "Đăng tin"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
