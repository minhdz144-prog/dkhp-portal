"use client";

import { History, LogOut, MessageSquarePlus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmDeleteButton } from "@/components/features/admin/confirm-delete-button";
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
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { formatDateTimeVN } from "@/lib/datetime";
import type { ConversationSummary } from "@/lib/assistant/types";
import { cn } from "@/lib/utils";
import {
  deleteAllConversationsAction,
  deleteConversationAction,
  withdrawAssistantConsentAction,
} from "@/server/actions/assistant";
import { assistantStore, useAssistant } from "./assistant-store";

const PAGE = "/sinh-vien/tro-ly";

/** Danh sách cuộc trò chuyện đã lưu (máy tính: cột trái; điện thoại: nút "Lịch sử" mở Sheet). */
function ConversationList({
  items,
  onPick,
}: {
  items: ConversationSummary[];
  onPick?: () => void;
}) {
  const snap = useAssistant();
  const router = useRouter();
  if (items.length === 0)
    return <p className="px-1 text-sm text-muted-foreground">Chưa có cuộc trò chuyện nào.</p>;
  return (
    <ul className="space-y-1">
      {items.map((c) => {
        const current = snap.conversationId === c.id;
        return (
          <li
            key={c.id}
            className={cn("flex items-center gap-1 rounded-lg", current && "bg-primary-subtle")}
          >
            {snap.running ? (
              <span
                aria-disabled="true"
                title="Đợi câu trả lời xong hoặc bấm Dừng"
                className="min-w-0 flex-1 truncate px-2.5 py-2 text-sm text-muted-foreground"
              >
                {c.title || "Cuộc trò chuyện"}
              </span>
            ) : (
              <Link
                href={`${PAGE}?c=${c.id}`}
                aria-current={current ? "page" : undefined}
                onClick={onPick}
                className="min-w-0 flex-1 rounded-lg px-2.5 py-2 text-sm hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="block truncate font-medium">{c.title || "Cuộc trò chuyện"}</span>
                <span className="block text-xs text-muted-foreground">
                  {formatDateTimeVN(new Date(c.updatedAt))} · {c.turns} câu hỏi
                </span>
              </Link>
            )}
            {snap.running ? (
              <Button
                variant="ghost"
                size="icon-sm"
                disabled
                aria-label="Xóa cuộc trò chuyện"
                title="Đợi câu trả lời xong hoặc bấm Dừng"
              >
                <Trash2 aria-hidden="true" />
              </Button>
            ) : (
              <ConfirmDeleteButton
                id={c.id}
                itemLabel="cuộc trò chuyện"
                description="Cuộc trò chuyện bị xóa khỏi Ntt.site ngay và không hoàn tác được."
                action={async (id) => {
                  const res = await deleteConversationAction(id);
                  if (res.ok) {
                    assistantStore.forget(id);
                    if (current) router.replace(PAGE);
                  }
                  return res;
                }}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function HistoryActions({ hasAny }: { hasAny: boolean }) {
  const router = useRouter();
  const { running } = useAssistant();
  const [pending, startTransition] = useTransition();
  const [deleteHistory, setDeleteHistory] = useState(true);
  const checkId = useId();
  const [openAll, setOpenAll] = useState(false);
  const [openStop, setOpenStop] = useState(false);

  const deleteAll = () =>
    startTransition(async () => {
      const res = await deleteAllConversationsAction();
      if (!res.ok) return void toast.error(res.error);
      assistantStore.forget("all");
      setOpenAll(false);
      toast.success("Đã xóa tất cả cuộc trò chuyện");
      router.replace(PAGE);
    });

  const withdraw = () =>
    startTransition(async () => {
      const res = await withdrawAssistantConsentAction({ deleteHistory });
      if (!res.ok) return void toast.error(res.error);
      if (deleteHistory) assistantStore.forget("all");
      setOpenStop(false);
      toast.success("Đã ngừng dùng Trợ lý AI");
      router.replace(PAGE);
      router.refresh();
    });

  return (
    <div className="space-y-1 border-t pt-3 text-sm">
      <p className="px-1 text-xs text-muted-foreground">Tự xóa sau 180 ngày không dùng.</p>
      <Dialog open={openAll} onOpenChange={setOpenAll}>
        <DialogTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start text-destructive hover:text-destructive"
              disabled={!hasAny || running}
            />
          }
        >
          <Trash2 aria-hidden="true" />
          Xóa tất cả
        </DialogTrigger>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Xóa tất cả cuộc trò chuyện?</DialogTitle>
            <DialogDescription>
              Mọi cuộc trò chuyện với Trợ lý AI bị xóa khỏi Ntt.site ngay và không hoàn tác được.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Hủy</DialogClose>
            <Button variant="destructive" onClick={deleteAll} disabled={pending}>
              {pending ? "Đang xóa…" : "Xóa tất cả"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={openStop} onOpenChange={setOpenStop}>
        <DialogTrigger
          render={
            <Button variant="ghost" size="sm" className="w-full justify-start" disabled={running} />
          }
        >
          <LogOut aria-hidden="true" />
          Ngừng dùng Trợ lý AI
        </DialogTrigger>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ngừng dùng Trợ lý AI?</DialogTitle>
            <DialogDescription>
              Rút lại đồng ý gửi dữ liệu cho Google. Muốn dùng lại, bạn đồng ý lại từ đầu.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 text-sm">
            <input
              id={checkId}
              type="checkbox"
              checked={deleteHistory}
              onChange={(e) => setDeleteHistory(e.target.checked)}
              className="size-5 accent-[var(--primary)]"
            />
            <label htmlFor={checkId}>Xóa luôn lịch sử trò chuyện (không hoàn tác được)</label>
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Hủy</DialogClose>
            <Button variant="destructive" onClick={withdraw} disabled={pending}>
              {pending ? "Đang lưu…" : "Ngừng dùng"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function NewConversationButton() {
  const snap = useAssistant();
  const router = useRouter();
  return (
    <Button
      variant="outline"
      size="sm"
      className="max-sm:h-11"
      disabled={snap.running || snap.messages.length === 0}
      onClick={() => {
        assistantStore.startNew();
        router.replace(PAGE);
      }}
    >
      <MessageSquarePlus aria-hidden="true" />
      Cuộc mới
    </Button>
  );
}

/** Máy tính: cột trái `<nav>`. */
export function HistorySidebar({ items }: { items: ConversationSummary[] }) {
  return (
    <nav aria-label="Cuộc trò chuyện đã lưu" className="hidden space-y-3 lg:block">
      <h2 className="px-1 text-sm font-semibold">Lịch sử</h2>
      <ConversationList items={items} />
      <HistoryActions hasAny={items.length > 0} />
    </nav>
  );
}

/** Điện thoại / máy tính bảng: nút "Lịch sử" mở Sheet. */
export function HistorySheetButton({ items }: { items: ConversationSummary[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={<Button variant="outline" size="sm" className="max-sm:h-11 lg:hidden" />}
      >
        <History aria-hidden="true" />
        Lịch sử
      </SheetTrigger>
      <SheetContent side="right" className="w-[88vw] max-w-sm overflow-y-auto p-4">
        <SheetHeader className="p-0">
          <SheetTitle>Cuộc trò chuyện đã lưu</SheetTitle>
        </SheetHeader>
        <nav aria-label="Cuộc trò chuyện đã lưu" className="space-y-3">
          <ConversationList items={items} onPick={() => setOpen(false)} />
          <HistoryActions hasAny={items.length > 0} />
        </nav>
      </SheetContent>
    </Sheet>
  );
}
