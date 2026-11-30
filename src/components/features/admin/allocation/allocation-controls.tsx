"use client";

import { CircleCheck, CircleX, FlaskConical, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { formatRemaining, useCountdown } from "@/components/features/registration/period-banner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDateTimeVN } from "@/lib/datetime";
import { driveApply } from "@/lib/preference/apply-loop";
import { cn } from "@/lib/utils";
import { applyChunkAction, auditAction, computeAction, dryRunAction, freezeAction, stopRunAction } from "@/server/actions/allocation";
import type { AuditReport, DryRunReport, RunSummary } from "@/server/services/allocation.service";

/**
 * Các khối ĐIỀU KHIỂN lần phân bổ (Gđ 12, trang chi tiết đợt nguyện vọng của PĐT). Mỗi trạng thái tối đa 1 nút chính:
 * đã đóng ≥ 2 phút → "Chốt danh sách" · đã chốt + có số công cộng → "Phân bổ chính thức" · đã phân bổ / đang ghi → "Ghi kết quả" /
 * "Tiếp tục ghi" · xong → không. Lệnh nào backend cũng kiểm trạng thái (CAS) → bấm 2 lần / 2 tab không làm hỏng dữ liệu.
 */

const at = (iso: string) => formatDateTimeVN(new Date(iso));

/** Đếm ngược theo giờ server tới `target`; hết giờ → tự làm mới trang (trạng thái mới từ máy chủ). */
function Countdown({ target, serverNow, label }: { target: string; serverNow: string; label: string }) {
  const remaining = useCountdown(target, serverNow);
  return (
    <p className="text-sm text-muted-foreground">
      {label} <span className="font-semibold tabular-nums text-foreground">{formatRemaining(remaining)}</span>
    </p>
  );
}

function Confirm({
  open,
  onOpenChange,
  title,
  description,
  action,
  destructive = false,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description: string;
  action: string;
  destructive?: boolean;
  pending: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Quay lại</DialogClose>
          <Button type="button" variant={destructive ? "destructive" : "default"} onClick={onConfirm} disabled={pending}>
            {pending ? "Đang thực hiện…" : action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** CHỐT DANH SÁCH — chỉ khi đợt đã đóng ≥ 2 phút (để lệnh lưu đang chạy kịp xong) và không vướng đợt trực tiếp. */
export function FreezePanel({
  periodId,
  closeAt,
  serverNow,
  wishCount,
  blocked,
}: {
  periodId: string;
  closeAt: string;
  serverNow: string;
  wishCount: number;
  blocked: boolean;
}) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const freezeAt = new Date(new Date(closeAt).getTime() + 2 * 60_000).toISOString();
  const ready = freezeAt <= serverNow;

  const freeze = () =>
    startTransition(async () => {
      setError(null);
      const res = await freezeAction(periodId);
      setConfirm(false);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success(`Đã chốt danh sách ${res.data.participants} người tham gia.`);
      router.refresh();
    });

  return (
    <section aria-labelledby="chot-danh-sach" className="space-y-3 rounded-2xl border bg-surface p-4">
      <h2 id="chot-danh-sach" className="text-base font-semibold">
        Chốt danh sách
      </h2>
      <p className="text-sm text-muted-foreground">
        Sau khi chốt: không ai sửa/rút được nguyện vọng; dấu vân tay danh sách và vòng số ngẫu nhiên công cộng được công bố — không
        ai biết trước thứ tự bốc thăm. Chỉ làm 1 lần.
      </p>
      {!ready && <Countdown target={freezeAt} serverNow={serverNow} label="Chốt được sau" />}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="button" onClick={() => setConfirm(true)} disabled={!ready || blocked || wishCount === 0 || pending}>
        Chốt danh sách
      </Button>
      {wishCount === 0 && <p className="text-sm text-muted-foreground">Chưa có nguyện vọng nào để chốt.</p>}
      <Confirm
        open={confirm}
        onOpenChange={setConfirm}
        title="Chốt danh sách nguyện vọng?"
        description={`Chốt ${wishCount} nguyện vọng. Không thể hoàn tác: sau khi chốt, sinh viên không sửa/rút được nữa.`}
        action="Chốt danh sách"
        pending={pending}
        onConfirm={freeze}
      />
    </section>
  );
}

/** PHÂN BỔ CHÍNH THỨC → GHI KẾT QUẢ (vòng lặp lô ở trình duyệt) → dừng & trả chỗ. */
export function RunPanel({ periodId, run, serverNow }: { periodId: string; run: RunSummary; serverNow: string }) {
  const router = useRouter();
  const [progress, setProgress] = useState(run.progress);
  const [failed, setFailed] = useState(0);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"compute" | "stop" | null>(null);
  const [pending, startTransition] = useTransition();
  const stopRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopRef.current = true; // rời trang → dừng vòng lặp sau lô đang chạy
    };
  }, []);

  const roundTime = run.randomness.roundTime ?? run.frozenAt;
  const ready = roundTime <= serverNow;
  const pct = progress.total ? Math.round((progress.applied / progress.total) * 100) : 0;

  const compute = () =>
    startTransition(async () => {
      setMessage(null);
      const res = await computeAction(periodId, run.id);
      setConfirm(null);
      if (!res.ok) {
        setMessage(
          res.code === "SEATS_CHANGING"
            ? "Sĩ số các lớp đang thay đổi liên tục (đăng ký trực tiếp / sửa lớp) — chưa giữ chỗ được. Thử lại sau ít phút."
            : res.error,
        );
        return;
      }
      toast.success(`Đã phân bổ: giữ ${res.data.heldSeats} chỗ cho ${res.data.stats.participants} sinh viên.`);
      router.refresh();
    });

  const apply = async () => {
    stopRef.current = false;
    setRunning(true);
    setMessage(null);
    const out = await driveApply(() => applyChunkAction(run.id), {
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      onUpdate: (p) => {
        if (!p || !mountedRef.current) return;
        setProgress({ applied: p.applied, total: p.total });
        setFailed(p.failedStudents);
      },
      isStopped: () => stopRef.current,
    });
    if (!mountedRef.current) return;
    setRunning(false);
    if (out.step === "done") {
      toast.success("Đã ghi xong kết quả cho cả đợt.");
      router.refresh();
      return;
    }
    setMessage(out.step === "stop" ? "Đã tạm dừng — bấm “Tiếp tục ghi” để ghi tiếp." : out.message);
  };

  const stop = () =>
    startTransition(async () => {
      const res = await stopRunAction(periodId, run.id);
      setConfirm(null);
      if (!res.ok) {
        setMessage(res.error);
        return;
      }
      toast.success(`Đã dừng ghi và trả ${res.data.released} chỗ giữ.`);
      router.refresh();
    });

  const writing = run.status === "computed" || run.status === "applying";

  return (
    <section aria-labelledby="phan-bo" className="space-y-3 rounded-2xl border bg-surface p-4">
      <h2 id="phan-bo" className="text-base font-semibold">
        {run.status === "frozen" || run.status === "computing" ? "Phân bổ chính thức" : "Ghi kết quả"}
      </h2>

      {run.status === "frozen" && (
        <>
          <p className="text-sm text-muted-foreground">
            Chạy 1 lần: bốc thăm thứ tự, xếp gói lớp tốt nhất cho từng người theo lượt và GIỮ CHỖ ngay cho mọi lớp được chia. Bí mật
            bốc thăm công bố khi ghi xong.
          </p>
          {!ready && <Countdown target={roundTime} serverNow={serverNow} label="Chờ vòng số ngẫu nhiên công cộng:" />}
          <Button type="button" onClick={() => setConfirm("compute")} disabled={!ready || pending}>
            Phân bổ chính thức
          </Button>
        </>
      )}

      {run.status === "computing" && (
        <p role="status" className="text-sm">
          Đang phân bổ (có thể ở tab/người khác) — tải lại trang sau ít phút.
        </p>
      )}

      {writing && (
        <>
          <p className="text-sm">
            Đang giữ {run.heldSeats} chỗ cho các lớp được chia. Ghi theo lô (mỗi lô ≤ 12 giây), chỉ 1 người ghi tại một thời điểm.
          </p>
          <div
            role="progressbar"
            aria-label="Tiến độ ghi kết quả"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.applied}
            className="h-2 overflow-hidden rounded-full bg-muted"
          >
            <div className="h-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-sm tabular-nums" aria-live="polite">
            Đã ghi {progress.applied}/{progress.total} sinh viên{failed ? ` · ${failed} sinh viên có lớp không ghi được` : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void apply()} disabled={running || pending}>
              {running ? "Đang ghi…" : progress.applied > 0 ? "Tiếp tục ghi" : "Ghi kết quả"}
            </Button>
            {running && (
              <Button type="button" variant="outline" onClick={() => (stopRef.current = true)}>
                Tạm dừng
              </Button>
            )}
            <Button type="button" variant="destructive" onClick={() => setConfirm("stop")} disabled={running || pending}>
              Dừng ghi và trả chỗ
            </Button>
          </div>
        </>
      )}

      {run.status === "applied" && run.appliedAt && (
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <CircleCheck className="size-4 text-success" aria-hidden="true" /> Đã ghi xong lúc {at(run.appliedAt)}.
        </p>
      )}
      {run.status === "stopped" && (
        <p role="status" className="text-sm">
          Đã dừng ghi: lớp đã ghi giữ nguyên, chỗ giữ của lớp chưa ghi đã trả. Sinh viên đăng ký phần còn lại ở đợt điều chỉnh.
        </p>
      )}

      {message && (
        <p role="alert" className="rounded-lg border border-warning/40 bg-warning-subtle p-3 text-sm">
          {message}
        </p>
      )}

      <Confirm
        open={confirm === "compute"}
        onOpenChange={(v) => setConfirm(v ? "compute" : null)}
        title="Phân bổ chính thức?"
        description="Chỉ chạy 1 lần: giữ chỗ ngay cho mọi lớp được chia (sinh viên ngoài không đăng ký chen được), kết quả công bố khi ghi xong."
        action="Phân bổ chính thức"
        pending={pending}
        onConfirm={compute}
      />
      <Confirm
        open={confirm === "stop"}
        onOpenChange={(v) => setConfirm(v ? "stop" : null)}
        title="Dừng ghi và trả chỗ?"
        description="Không làm lại được: lớp đã ghi giữ nguyên, mọi chỗ giữ của lớp CHƯA ghi được trả lại; lần phân bổ kết thúc ở trạng thái đã dừng."
        action="Dừng ghi và trả chỗ"
        destructive
        pending={pending}
        onConfirm={stop}
      />
    </section>
  );
}

const REASON: Record<string, string> = {
  CLASS_FULL: "hết chỗ",
  SCHEDULE_CONFLICT: "trùng lịch",
  CREDIT_LIMIT_EXCEEDED: "vượt tín chỉ",
  PREREQUISITE_NOT_MET: "thiếu tiên quyết",
  CLASS_NOT_AVAILABLE: "không có lớp chấp nhận",
  DUPLICATE_COURSE: "đã có lớp",
  SEARCH_LIMIT: "giới hạn tìm kiếm",
};

const fmt = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: 1 });

/** CHẠY THỬ K lần với khóa ngẫu nhiên — chỉ số tổng hợp theo học phần (không dữ liệu từng SV), để PĐT mở thêm lớp TRƯỚC khi chốt. */
export function DryRunPanel({ periodId }: { periodId: string }) {
  const [runs, setRuns] = useState(10);
  const [report, setReport] = useState<DryRunReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run = () =>
    startTransition(async () => {
      setError(null);
      const res = await dryRunAction(periodId, { runs });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setReport(res.data);
    });

  const rows = (report?.courses ?? [])
    .map((c) => {
      const missingAvg = c.wanted - c.received.avg;
      const main = Object.entries(c.unassigned).sort((a, b) => b[1].avg - a[1].avg)[0];
      return { ...c, missingAvg, missingMin: c.wanted - c.received.max, missingMax: c.wanted - c.received.min, main };
    })
    .sort((a, b) => b.missingAvg - a.missingAvg || a.code.localeCompare(b.code));

  return (
    <section aria-labelledby="chay-thu" className="space-y-3 rounded-2xl border bg-surface p-4">
      <h2 id="chay-thu" className="flex items-center gap-2 text-base font-semibold">
        <FlaskConical className="size-5 text-primary" aria-hidden="true" /> Chạy thử
      </h2>
      <p className="text-sm text-muted-foreground">
        Phân bổ thử nhiều lần với khóa ngẫu nhiên (không lưu, không cho biết kết quả từng sinh viên) để thấy học phần nào thiếu chỗ — mở
        thêm lớp hoặc tăng sĩ số TRƯỚC khi chốt.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Số lần chạy thử" className="flex gap-1">
          {[5, 10, 20].map((k) => (
            <Button key={k} type="button" size="sm" variant={runs === k ? "secondary" : "ghost"} aria-pressed={runs === k} onClick={() => setRuns(k)}>
              {k} lần
            </Button>
          ))}
        </div>
        <Button type="button" variant="outline" onClick={run} disabled={pending}>
          {pending ? "Đang chạy thử…" : "Chạy thử"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {report && (
        <div className="space-y-2">
          <p className="text-sm">
            Đã chạy {report.runs}/{report.requested} lần · {report.participants} người có nguyện vọng
            {report.runs < report.requested ? " (dừng sớm vì hết thời gian cho phép)" : ""}
          </p>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Học phần</th>
                  <th className="px-3 py-2 text-right font-medium">Muốn</th>
                  <th className="px-3 py-2 text-right font-medium">Chỗ còn</th>
                  <th className="px-3 py-2 text-right font-medium">Nhận TB</th>
                  <th className="px-3 py-2 text-right font-medium">Thiếu TB (thấp–cao)</th>
                  <th className="px-3 py-2 font-medium">Lý do chính · gợi ý</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.courseId} className="border-t">
                    <td className="px-3 py-2">
                      <span className="font-mono text-xs">{c.code}</span> {c.name}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.wanted}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{c.seats}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmt(c.received.avg)}</td>
                    <td className={cn("px-3 py-2 text-right tabular-nums", c.missingAvg > 0 && "font-semibold text-destructive")}>
                      {fmt(c.missingAvg)} ({fmt(c.missingMin)}–{fmt(c.missingMax)})
                    </td>
                    <td className="px-3 py-2">
                      {c.main ? REASON[c.main[0]] ?? c.main[0] : "—"}
                      {c.main?.[0] === "CLASS_FULL" && c.missingMax > 0 && (
                        <>
                          {" · "}
                          <Link href="/quan-tri/lop-hoc-phan" className="text-primary underline-offset-4 hover:underline">
                            mở thêm lớp / tăng sĩ số (thiếu tới {fmt(c.missingMax)} chỗ)
                          </Link>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

/** KIỂM TOÁN 6 bước — tính lại toàn bộ từ ảnh chụp lúc phân bổ, so với dữ liệu hiện có. */
export function AuditCheck({ runId }: { runId: string }) {
  const [report, setReport] = useState<AuditReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const run = () =>
    startTransition(async () => {
      setError(null);
      const res = await auditAction(runId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setReport(res.data);
    });
  return (
    <section aria-labelledby="kiem-toan" className="space-y-3 rounded-2xl border bg-surface p-4">
      <h2 id="kiem-toan" className="flex items-center gap-2 text-base font-semibold">
        <ShieldCheck className="size-5 text-primary" aria-hidden="true" /> Kiểm toán
      </h2>
      <p className="text-sm text-muted-foreground">
        Tính lại từ đầu: biên nhận, dấu vân tay, mã cam kết, khóa + thứ tự bốc thăm, mã kết quả, và đối chiếu đăng ký đã ghi.
      </p>
      <Button type="button" variant="outline" onClick={run} disabled={pending}>
        {pending ? "Đang kiểm toán…" : "Kiểm toán"}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {report && (
        <ol className="space-y-2" aria-live="polite">
          {report.checks.map((c) => (
            <li key={c.id} className="flex gap-2 text-sm">
              {c.ok ? (
                <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-label="Khớp" />
              ) : (
                <CircleX className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Không khớp" />
              )}
              <span>
                <span className="font-medium">
                  {c.id}. {c.label}
                </span>
                <span className="block text-muted-foreground">{c.detail}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
