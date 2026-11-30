"use client";

import { CircleCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FormError, FormField, nativeInputClass } from "@/components/features/admin/form-field";
import { Button } from "@/components/ui/button";
import { DialogClose, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { driveCancel, type CancelStep } from "@/lib/class-cancel/cancel-loop";
import { CANCEL_REASONS, NOTE_MAX, OTHER_NOTE_MIN, type CancelReason } from "@/lib/class-cancel/reasons";
import { cn } from "@/lib/utils";
import { cancelClassSectionAction, continueCancelAction } from "@/server/actions/class-section";
import { classCancelInputSchema } from "@/validations/class-cancel";

/** ẢNH CHỤP dữ liệu dòng lúc mở hộp thoại — trang làm mới giữa chừng không đổi được nội dung hộp đang mở (RT8). */
export type CancelTarget = {
  id: string;
  code: string;
  courseCode: string;
  courseName: string;
  enrolledCount: number;
  capacity: number;
  minToOpen: number;
  waitingCount: number;
};

export type CancelRequest = { target: CancelTarget; mode: "new" | "resume" };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * HỘP THOẠI HỦY 1 LỚP (Gđ 13). Gắn ỔN ĐỊNH ở cấp trang (provider) — không trong dòng bảng. Không tự làm mới trang giữa
 * chừng: `router.refresh()` MỘT lần khi người dùng đóng hộp (nếu đã đổi gì). Đang dọn thì không đóng được (bấm "Dừng").
 */
export function CancelClassDialog({ request, onClose }: { request: CancelRequest | null; onClose: () => void }) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const touched = useRef(false);
  const close = () => {
    if (running) return;
    onClose();
    if (touched.current) {
      touched.current = false;
      router.refresh();
    }
  };
  return (
    <Dialog open={request !== null} onOpenChange={(next) => !next && close()} disablePointerDismissal={running}>
      <DialogContent className="sm:max-w-lg" showCloseButton={!running}>
        {request && (
          <CancelBody
            key={`${request.target.id}:${request.mode}`}
            request={request}
            onRunning={setRunning}
            onTouched={() => {
              touched.current = true;
            }}
            onClose={close}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function CancelBody({
  request,
  onRunning,
  onTouched,
  onClose,
}: {
  request: CancelRequest;
  onRunning: (v: boolean) => void;
  onTouched: () => void;
  onClose: () => void;
}) {
  const { target: t } = request;
  const below = t.enrolledCount < t.minToOpen;
  const [phase, setPhase] = useState<"form" | "resume" | "running" | "result">(request.mode === "resume" ? "resume" : "form");
  const [reason, setReason] = useState<CancelReason | "">(below ? "below_min" : "");
  const [note, setNote] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [removed, setRemoved] = useState(0);
  const [waitingRemoved, setWaitingRemoved] = useState(0);
  const [final, setFinal] = useState<{ step: CancelStep; message: string | null } | null>(null);
  const stopRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopRef.current = true; // rời trang / đóng hộp → dừng sau lượt đang chạy
    };
  }, []);

  const needCode = t.enrolledCount > 0;
  const codeOk = !needCode || code.trim().toUpperCase() === t.code;
  const noteOk = reason !== "other" || note.normalize("NFC").trim().length >= OTHER_NOTE_MIN;
  const ready = reason !== "" && codeOk && noteOk;

  const sweep = async () => {
    stopRef.current = false;
    onTouched();
    setFinal(null);
    setPhase("running");
    onRunning(true);
    const out = await driveCancel(
      async () => {
        try {
          return await continueCancelAction(t.id);
        } catch {
          return { ok: false, error: "Mất kết nối tới máy chủ.", code: "NETWORK" };
        }
      },
      {
        sleep,
        isStopped: () => stopRef.current,
        onUpdate: (p) => {
          if (!p || !mountedRef.current) return;
          setRemoved((n) => n + p.removed);
          setWaitingRemoved((n) => n + p.waitingRemoved);
        },
      },
    );
    if (!mountedRef.current) return;
    onRunning(false);
    setFinal({ step: out.step, message: out.step === "stop" ? "Đã dừng — lớp đã hủy nhưng chưa dọn xong. Bấm «Tiếp tục hủy» để dọn tiếp." : out.message });
    setPhase("result");
  };

  const submit = async () => {
    setError(null);
    const parsed = classCancelInputSchema.safeParse({ reason, note, confirmCode: code, expectedEnrolled: t.enrolledCount });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.");
      return;
    }
    setSubmitting(true);
    // review M1: từ lúc gửi lệnh 1, KHÔNG cho đóng hộp (lớp có thể đã hủy) + đóng thì làm mới trang
    onRunning(true);
    onTouched();
    let res: Awaited<ReturnType<typeof cancelClassSectionAction>>;
    try {
      res = await cancelClassSectionAction(t.id, parsed.data);
    } catch {
      res = { ok: false, error: "Mất kết nối tới máy chủ — tải lại trang để xem lớp đã hủy hay chưa." };
    }
    if (!mountedRef.current) return;
    setSubmitting(false);
    if (!res.ok) {
      onRunning(false);
      setError(res.error);
      return;
    }
    await sweep();
  };

  const summary = `${t.courseCode} ${t.courseName} · sĩ số ${t.enrolledCount}/${t.capacity} · tối thiểu ${t.minToOpen}${t.waitingCount > 0 ? ` · ${t.waitingCount} SV đang chờ` : ""}`;

  if (phase === "running") {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Đang hủy lớp {t.code}</DialogTitle>
          <DialogDescription>Đừng đóng trang — mỗi sinh viên được hủy đăng ký và nhận thông báo lần lượt.</DialogDescription>
        </DialogHeader>
        <p aria-live="polite" className="rounded-lg bg-surface-muted px-3 py-2 text-sm tabular-nums">
          Đã hủy đăng ký {removed}/{t.enrolledCount} sinh viên{waitingRemoved > 0 ? ` · đã gỡ ${waitingRemoved} người chờ` : ""}…
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={() => (stopRef.current = true)}>
            Dừng
          </Button>
        </DialogFooter>
      </>
    );
  }

  if (phase === "result" && final) {
    const done = final.step === "done";
    return (
      <>
        <DialogHeader>
          <DialogTitle>{done ? `Đã hủy lớp ${t.code}` : `Lớp ${t.code} chưa dọn xong`}</DialogTitle>
          <DialogDescription>{summary}</DialogDescription>
        </DialogHeader>
        {done ? (
          <p role="status" className="flex items-start gap-2 rounded-lg bg-success-subtle px-3 py-2 text-sm text-success">
            <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              Đã hủy đăng ký {removed} sinh viên{waitingRemoved > 0 ? `, gỡ ${waitingRemoved} người khỏi danh sách chờ` : ""} — mỗi người nhận 1 thông báo kèm lớp thay thế còn chỗ.
            </span>
          </p>
        ) : (
          <p role="alert" className="rounded-lg bg-warning-subtle px-3 py-2 text-sm">
            {final.message}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Đóng
          </Button>
          {!done && final.step !== "failed" && (
            <Button variant="destructive" onClick={sweep}>
              Tiếp tục hủy
            </Button>
          )}
        </DialogFooter>
      </>
    );
  }

  if (phase === "resume") {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Tiếp tục hủy lớp {t.code}?</DialogTitle>
          <DialogDescription>{summary}</DialogDescription>
        </DialogHeader>
        <p className="text-sm">
          Lớp đã chuyển “Đã hủy” nhưng còn sinh viên / người chờ chưa được dọn. Tiếp tục dọn với đúng lý do đã ghi lúc hủy.
        </p>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Để sau</DialogClose>
          <Button variant="destructive" onClick={sweep}>
            Tiếp tục hủy
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Hủy lớp {t.code}?</DialogTitle>
        <DialogDescription>{summary}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4">
        <FormField label="Lý do" htmlFor="cancel-reason">
          <select
            id="cancel-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value as CancelReason | "")}
            className={cn(nativeInputClass, "bg-card")}
          >
            <option value="" disabled>
              — Chọn lý do —
            </option>
            {CANCEL_REASONS.filter((r) => r.value !== "below_min" || below).map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </FormField>
        <FormField
          label={reason === "other" ? "Ghi chú (bắt buộc)" : "Ghi chú (không bắt buộc)"}
          htmlFor="cancel-note"
          hint={`Gửi kèm thông báo cho sinh viên — tối đa ${NOTE_MAX} ký tự, 1 dòng. Không ghi thông tin cá nhân của giảng viên/sinh viên.`}
        >
          <textarea id="cancel-note" rows={2} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} className={cn(nativeInputClass, "h-auto py-2")} />
        </FormField>
        <p className="text-sm">
          {needCode ? (
            <>
              <strong>{t.enrolledCount} sinh viên</strong> sẽ bị hủy đăng ký và nhận thông báo kèm lớp thay thế còn chỗ
              {t.waitingCount > 0 ? `; ${t.waitingCount} người đang chờ được gỡ khỏi danh sách chờ` : ""}. Không hoàn tác được.
            </>
          ) : (
            <>Lớp chưa có sinh viên đăng ký. Không hoàn tác được — muốn mở lại phải tạo lớp mới.</>
          )}
        </p>
        {needCode && (
          <FormField label={`Gõ ${t.code} để xác nhận`} htmlFor="cancel-confirm">
            <Input id="cancel-confirm" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} className="font-mono" />
          </FormField>
        )}
        <FormError message={error ?? undefined} />
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" disabled={submitting} />}>Không hủy</DialogClose>
        <Button variant="destructive" onClick={submit} disabled={!ready || submitting}>
          {submitting ? "Đang hủy…" : "Hủy lớp"}
        </Button>
      </DialogFooter>
    </>
  );
}
