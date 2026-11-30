"use client";

import { AlertTriangle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { FormField } from "@/components/features/admin/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { driveBulkCancel, planBulk, type BulkCandidate, type BulkOutcome, type BulkPhase } from "@/lib/class-cancel/cancel-loop";
import { BULK_MAX, reasonLabel } from "@/lib/class-cancel/reasons";
import { cancelClassSectionAction, continueCancelAction } from "@/server/actions/class-section";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const OUTCOME_LABEL: Record<BulkOutcome["status"], string> = { cancelled: "Đã hủy", skipped: "Bỏ qua", pending: "Còn dở" };

/**
 * HỦY HÀNG LOẠT LỚP DƯỚI TỐI THIỂU (Gđ 13). Bấm nhầm không hoàn tác được (red team RT3) → mặc định KHÔNG chọn lớp nào,
 * nhóm theo học phần, cảnh báo khi chọn hết lớp còn mở của 1 học phần mà gộp lại đủ mở 1 lớp, gõ đúng SỐ LỚP để xác nhận,
 * tối đa 30 lớp. Chạy 2 PHA (đổi trạng thái cả lô → dọn từng lớp) để thông báo "lớp khác còn chỗ" không gợi ý lớp sắp hủy.
 * Bảng kết quả giữ nguyên tới khi người dùng đóng hộp (trang chỉ làm mới lúc đó — RT8).
 */
export function BulkCancelDialog({ open, candidates, onClose }: { open: boolean; candidates: BulkCandidate[]; onClose: () => void }) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [session, setSession] = useState(0);
  const touched = useRef(false);
  const close = () => {
    if (running) return;
    onClose();
    setSession((n) => n + 1); // lần mở sau: chọn lại từ đầu
    if (touched.current) {
      touched.current = false;
      router.refresh();
    }
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()} disablePointerDismissal={running}>
      <DialogContent className="sm:max-w-2xl" showCloseButton={!running}>
        <BulkBody
          key={session}
          candidates={candidates}
          onRunning={setRunning}
          onTouched={() => {
            touched.current = true;
          }}
          onClose={close}
        />
      </DialogContent>
    </Dialog>
  );
}

function BulkBody({
  candidates,
  onRunning,
  onTouched,
  onClose,
}: {
  candidates: BulkCandidate[];
  onRunning: (v: boolean) => void;
  onTouched: () => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [typed, setTyped] = useState("");
  const [phase, setPhase] = useState<BulkPhase | null>(null);
  const [result, setResult] = useState<{ outcomes: BulkOutcome[]; message: string | null } | null>(null);
  const stopRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopRef.current = true;
    };
  }, []);

  const groups = useMemo(() => {
    const m = new Map<string, BulkCandidate[]>();
    for (const c of [...candidates].sort((a, b) => a.code.localeCompare(b.code))) m.set(c.courseId, [...(m.get(c.courseId) ?? []), c]);
    return [...m.values()];
  }, [candidates]);
  const plan = planBulk(candidates, selected);
  const tooMany = plan.count > BULK_MAX;
  const ready = plan.count > 0 && !tooMany && typed.trim() === String(plan.count);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const run = async () => {
    stopRef.current = false;
    onTouched();
    onRunning(true);
    const items = candidates.filter((c) => selected.has(c.id)).sort((a, b) => a.code.localeCompare(b.code));
    const out = await driveBulkCancel(
      items.map((c) => ({ id: c.id, code: c.code, enrolledCount: c.enrolledCount })),
      {
        sleep,
        isStopped: () => stopRef.current,
        onPhase: (p) => mountedRef.current && setPhase(p),
        callCancel: (it) => cancelClassSectionAction(it.id, { reason: "below_min", note: "", confirmCode: it.code, expectedEnrolled: it.enrolledCount }),
        callContinue: (it) => continueCancelAction(it.id),
      },
    );
    if (!mountedRef.current) return;
    onRunning(false);
    setPhase(null);
    setResult({ outcomes: out.outcomes, message: out.message });
  };

  if (result) {
    const n = (s: BulkOutcome["status"]) => result.outcomes.filter((o) => o.status === s).length;
    return (
      <>
        <DialogHeader>
          <DialogTitle>Kết quả hủy hàng loạt</DialogTitle>
          <DialogDescription>
            {n("cancelled")} lớp đã hủy · {n("skipped")} bỏ qua · {n("pending")} còn dở
          </DialogDescription>
        </DialogHeader>
        {result.message && (
          <p role="alert" className="rounded-lg bg-warning-subtle px-3 py-2 text-sm">
            {result.message}
          </p>
        )}
        <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border text-sm" aria-label="Kết quả từng lớp">
          {result.outcomes.map((o) => (
            <li key={o.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2">
              <span className="font-mono font-medium">{o.code}</span>
              <span className={o.status === "cancelled" ? "text-success" : "text-warning"}>{OUTCOME_LABEL[o.status]}</span>
              <span className="text-muted-foreground">{o.status === "cancelled" ? `đã hủy đăng ký ${o.removed} SV` : o.reason}</span>
            </li>
          ))}
        </ul>
        {n("pending") > 0 && <p className="text-sm text-muted-foreground">Lớp “còn dở” đã chuyển Đã hủy — mở lọc «Đã hủy» rồi bấm «Tiếp tục hủy».</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Đóng
          </Button>
        </DialogFooter>
      </>
    );
  }

  if (phase) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Đang hủy {plan.count} lớp</DialogTitle>
          <DialogDescription>Pha 1 chuyển cả lô sang “Đã hủy”, pha 2 mới hủy đăng ký từng sinh viên. Đừng đóng trang.</DialogDescription>
        </DialogHeader>
        <p aria-live="polite" className="rounded-lg bg-surface-muted px-3 py-2 text-sm tabular-nums">
          {phase.phase === "A"
            ? `Pha 1: đổi trạng thái ${phase.index}/${phase.total} — ${phase.code}`
            : `Pha 2: lớp ${phase.index}/${phase.total} ${phase.code} — đã hủy đăng ký ${phase.removed ?? 0} SV`}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={() => (stopRef.current = true)}>
            Dừng
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Hủy lớp dưới sĩ số tối thiểu</DialogTitle>
        <DialogDescription>
          Lý do: {reasonLabel("below_min")}. Chọn từng lớp cần hủy (mặc định không chọn lớp nào). Không hoàn tác được.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Button variant="ghost" size="sm" onClick={() => setSelected(new Set(candidates.map((c) => c.id)))}>
          Chọn tất cả
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
          Bỏ chọn
        </Button>
        <span className="ml-auto text-muted-foreground tabular-nums">{candidates.length} lớp dưới tối thiểu</span>
      </div>
      <div className="max-h-72 space-y-3 overflow-y-auto rounded-lg border p-3" role="group" aria-label="Lớp dưới tối thiểu, nhóm theo học phần">
        {groups.map((g) => (
          <fieldset key={g[0].courseId} className="min-w-0 space-y-1">
            <legend className="text-sm font-medium">
              {g[0].courseCode} · {g[0].courseName}
              <span className="ml-1 font-normal text-muted-foreground">({g[0].siblingsOpen} lớp đang mở)</span>
            </legend>
            {g.map((c) => (
              <label key={c.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 text-sm hover:bg-surface-muted">
                <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} className="size-4 accent-destructive" />
                <span className="font-mono">{c.code}</span>
                <span className="text-muted-foreground tabular-nums">
                  {c.enrolledCount}/{c.capacity} SV · tối thiểu {c.minToOpen}
                  {c.waitingCount > 0 ? ` · ${c.waitingCount} chờ` : ""}
                </span>
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      {plan.warnings.map((w) => (
        <p key={w.courseCode} role="alert" className="flex items-start gap-2 rounded-lg bg-warning-subtle px-3 py-2 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
          <span>
            Bạn đang hủy hết lớp của học phần {w.courseCode} ({w.classes.join(", ")}) — gộp lại {w.total} SV, đủ tối thiểu {w.minToOpen} để mở 1 lớp. Nên giữ 1 lớp.
          </span>
        </p>
      ))}
      <p className="text-sm font-medium tabular-nums">
        {plan.count} lớp · {plan.students} sinh viên bị hủy đăng ký{plan.waiting > 0 ? ` · ${plan.waiting} người chờ bị gỡ` : ""}
      </p>
      {tooMany && (
        <p role="alert" className="text-sm text-destructive">
          Tối đa {BULK_MAX} lớp mỗi lần — bỏ bớt lớp đã chọn.
        </p>
      )}
      {plan.count > 0 && !tooMany && (
        <FormField label={`Gõ ${plan.count} để xác nhận`} htmlFor="bulk-confirm">
          <Input id="bulk-confirm" inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="max-w-32 tabular-nums" />
        </FormField>
      )}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Không hủy</DialogClose>
        <Button variant="destructive" onClick={run} disabled={!ready}>
          Hủy {plan.count > 0 ? `${plan.count} lớp` : "lớp"}
        </Button>
      </DialogFooter>
    </>
  );
}
