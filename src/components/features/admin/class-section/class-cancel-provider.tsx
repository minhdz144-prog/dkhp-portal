"use client";

import { Ban, ListX } from "lucide-react";
import { createContext, useContext, useState } from "react";
import { Button } from "@/components/ui/button";
import type { BulkCandidate } from "@/lib/class-cancel/cancel-loop";
import { BulkCancelDialog } from "./bulk-cancel-dialog";
import { CancelClassDialog, type CancelRequest, type CancelTarget } from "./cancel-class-dialog";

type Ctx = {
  allowed: boolean;
  blockedReason: string | null;
  openCancel: (target: CancelTarget, mode: CancelRequest["mode"]) => void;
  openBulk: () => void;
  bulkCount: number;
};

const CancelContext = createContext<Ctx | null>(null);

function useCancel(): Ctx {
  const ctx = useContext(CancelContext);
  if (!ctx) throw new Error("Thiếu ClassCancelProvider");
  return ctx;
}

/**
 * HỦY LỚP (Gđ 13) — hộp thoại gắn ỔN ĐỊNH ở cấp trang (red team RT8): dòng bảng chỉ có nút kích hoạt, gửi ẢNH CHỤP dữ liệu
 * dòng. Hộp thoại không nằm trong dòng (dòng biến mất khỏi danh sách lọc sau khi hủy) và không nằm sau điều kiện "N > 0".
 * `allowed` + câu giải thích lấy từ API `cancel-window` (CÙNG điều kiện của lệnh hủy) — trang không tự tính giờ.
 */
export function ClassCancelProvider({
  allowed,
  blockedReason,
  candidates,
  children,
}: {
  allowed: boolean;
  blockedReason: string | null;
  candidates: BulkCandidate[];
  children: React.ReactNode;
}) {
  const [request, setRequest] = useState<CancelRequest | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const value: Ctx = {
    allowed,
    blockedReason,
    openCancel: (target, mode) => setRequest({ target, mode }),
    openBulk: () => setBulkOpen(true),
    bulkCount: candidates.length,
  };
  return (
    <CancelContext.Provider value={value}>
      {children}
      <CancelClassDialog request={request} onClose={() => setRequest(null)} />
      <BulkCancelDialog open={bulkOpen} candidates={candidates} onClose={() => setBulkOpen(false)} />
    </CancelContext.Provider>
  );
}

/** Nút "Hủy lớp" của 1 dòng lớp còn mở. */
export function CancelClassButton({ target }: { target: CancelTarget }) {
  const { allowed, blockedReason, openCancel } = useCancel();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`Hủy lớp ${target.code}`}
      title={allowed ? "Hủy lớp" : (blockedReason ?? "Chưa hủy lớp được lúc này")}
      disabled={!allowed}
      className="text-destructive hover:text-destructive"
      onClick={() => openCancel(target, "new")}
    >
      <Ban aria-hidden="true" />
    </Button>
  );
}

/** "Tiếp tục hủy" — lớp đã hủy nhưng còn SV / người chờ / chỗ đang giữ chưa dọn. */
export function ResumeCancelButton({ target }: { target: CancelTarget }) {
  const { openCancel } = useCancel();
  return (
    <Button variant="outline" size="sm" onClick={() => openCancel(target, "resume")} aria-label={`Tiếp tục hủy lớp ${target.code}`}>
      Tiếp tục hủy
    </Button>
  );
}

/** "Hủy lớp dưới tối thiểu…" (chỉ ở bộ lọc Dưới tối thiểu). */
export function BulkCancelButton() {
  const { allowed, blockedReason, openBulk, bulkCount } = useCancel();
  return (
    <Button
      variant="outline"
      onClick={openBulk}
      disabled={!allowed || bulkCount === 0}
      title={!allowed ? (blockedReason ?? undefined) : bulkCount === 0 ? "Không có lớp dưới tối thiểu" : undefined}
      className="text-destructive hover:text-destructive"
    >
      <ListX aria-hidden="true" />
      Hủy lớp dưới tối thiểu…
    </Button>
  );
}
