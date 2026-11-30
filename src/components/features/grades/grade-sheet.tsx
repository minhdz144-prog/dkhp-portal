"use client";

import { Download, Lock, Save } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { computeFinalScore, isPassed, toLetterGrade } from "@/lib/grading";
import { cn } from "@/lib/utils";
import { lockGradesAction, saveGradesAction } from "@/server/actions/grade";
import type { SectionRoster } from "@/server/services/grade.service";

type Field = "attendance" | "midterm" | "final";
type Draft = Record<string, Record<Field, string>>;

/** "8,5" / "8.5" → 8.5; "" → null; sai → NaN (báo lỗi ô). */
function parseScore(raw: string): number | null {
  const v = raw.trim().replace(",", ".");
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 10 && Math.abs(n * 10 - Math.round(n * 10)) < 1e-9 ? n : Number.NaN;
}
const show = (n: number | null) => (n === null ? "" : String(n));

/**
 * BẢNG NHẬP ĐIỂM (T3.01): nhập 3 điểm thành phần → điểm tổng kết + điểm chữ tính NGAY bằng cùng hàm
 * `computeFinalScore` với server. Chấp nhận dấu phẩy thập phân kiểu Việt Nam ("8,5").
 * Lưu dở được; khóa khi đủ điểm. Xuất CSV qua route server (T4.06 — BOM UTF-8, chống CSV injection).
 */
export function GradeSheet({ roster }: { roster: SectionRoster }) {
  const initial: Draft = Object.fromEntries(
    roster.rows.map((r) => [r.studentId, { attendance: show(r.attendance), midterm: show(r.midterm), final: show(r.final) }]),
  );
  const [draft, setDraft] = useState<Draft>(initial);
  const [saved, setSaved] = useState<Draft>(initial);
  const [pending, startTransition] = useTransition();
  const locked = roster.locked;

  const parsed = roster.rows.map((r) => {
    const d = draft[r.studentId];
    const parts = { attendance: parseScore(d.attendance), midterm: parseScore(d.midterm), final: parseScore(d.final) };
    const invalid = Object.values(parts).some((v) => Number.isNaN(v));
    const finalScore = invalid ? null : computeFinalScore(parts, roster.weights);
    return { row: r, parts, invalid, finalScore, letter: finalScore === null ? null : toLetterGrade(finalScore).letter };
  });
  const dirty = roster.rows.some((r) => (["attendance", "midterm", "final"] as Field[]).some((f) => draft[r.studentId][f] !== saved[r.studentId][f]));
  const invalidCount = parsed.filter((p) => p.invalid).length;
  const completeCount = parsed.filter((p) => p.finalScore !== null).length;
  const passCount = parsed.filter((p) => isPassed(p.finalScore)).length;

  const setCell = (studentId: string, field: Field, value: string) => setDraft((prev) => ({ ...prev, [studentId]: { ...prev[studentId], [field]: value } }));

  const save = () =>
    startTransition(async () => {
      if (invalidCount > 0) {
        toast.error(`Có ${invalidCount} dòng điểm không hợp lệ`, { description: "Điểm từ 0 đến 10, tối đa 1 chữ số thập phân." });
        return;
      }
      const rows = parsed.map((p) => ({ studentId: p.row.studentId, ...(p.parts as Record<Field, number | null>) }));
      const res = await saveGradesAction(roster.section.id, { rows });
      if (!res.ok) {
        toast.error("Chưa lưu được điểm", { description: res.error });
        return;
      }
      setSaved(draft);
      toast.success(res.data.saved > 0 ? `Đã lưu điểm ${res.data.saved} sinh viên` : "Không có thay đổi để lưu");
    });

  const lock = () =>
    startTransition(async () => {
      const res = await lockGradesAction(roster.section.id);
      if (res.ok) toast.success("Đã khóa bảng điểm", { description: `${res.data.locked} sinh viên.` });
      else toast.error("Chưa khóa được", { description: res.error });
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-muted-foreground tabular-nums">
          Đủ điểm {completeCount}/{roster.rows.length} · đạt {passCount} · trọng số {roster.weights.attendance}/{roster.weights.midterm}/{roster.weights.final}
          {locked && <Badge className="ml-2 bg-success-subtle text-success"><Lock className="size-3" aria-hidden="true" /> Đã khóa</Badge>}
          {dirty && !locked && <Badge className="ml-2 bg-warning-subtle text-warning">Chưa lưu</Badge>}
        </p>
        {/* T4.06: tải từ server (rosterToCsv — chống CSV injection, đúng phân quyền theo lớp) → chỉ gồm điểm ĐÃ LƯU */}
        <Button
          variant="outline"
          render={<a href={`/giang-vien/lop-hoc-phan/${roster.section.id}/danh-sach.csv`} download title={dirty ? "Tệp chỉ gồm điểm đã lưu — hãy Lưu điểm trước" : undefined} />}
        >
          <Download className="size-4" aria-hidden="true" /> Xuất CSV{dirty && !locked ? " (điểm đã lưu)" : ""}
        </Button>
        {!locked && (
          <>
            <Button onClick={save} disabled={pending || !dirty} data-guide="nhap-diem.luu">
              <Save className="size-4" aria-hidden="true" /> {pending ? "Đang lưu…" : "Lưu điểm"}
            </Button>
            <Dialog>
              <DialogTrigger render={<Button variant="secondary" disabled={pending || dirty || completeCount < roster.rows.length || roster.rows.length === 0} title={dirty ? "Lưu điểm trước khi khóa" : completeCount < roster.rows.length ? "Chưa đủ điểm" : undefined} />}>
                <Lock className="size-4" aria-hidden="true" /> Khóa điểm
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Khóa bảng điểm lớp {roster.section.code}?</DialogTitle>
                  <DialogDescription>
                    Sau khi khóa, điểm trở thành chính thức (dùng xét tiên quyết, GPA) và KHÔNG sửa được nữa. {passCount}/{roster.rows.length} sinh viên đạt.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose render={<Button variant="outline" />}>Hủy</DialogClose>
                  <DialogClose render={<Button onClick={lock} />}>Khóa điểm</DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </>
        )}
      </div>

      {/* v4 (Gđ 15): thanh tiến độ ngoài bảng — row nth(1) của bảng vẫn là SV đầu tiên (E2E + kịch bản quay) */}
      <div
        role="progressbar"
        aria-label="Đã nhập điểm"
        aria-valuemin={0}
        aria-valuemax={roster.rows.length}
        aria-valuenow={completeCount}
        aria-valuetext={`${completeCount}/${roster.rows.length} sinh viên đủ điểm`}
        className="h-2 overflow-hidden rounded-full bg-surface-muted"
      >
        <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${roster.rows.length ? (completeCount / roster.rows.length) * 100 : 0}%` }} />
      </div>
      <div className="overflow-x-auto rounded-2xl border bg-card shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10 text-center">#</TableHead>
              <TableHead className="w-28">MSSV</TableHead>
              <TableHead>Họ và tên</TableHead>
              <TableHead className="hidden w-24 md:table-cell">Lớp</TableHead>
              <TableHead className="w-20 text-center">CC {roster.weights.attendance}%</TableHead>
              <TableHead className="w-20 text-center">GK {roster.weights.midterm}%</TableHead>
              <TableHead className="w-20 text-center">CK {roster.weights.final}%</TableHead>
              <TableHead className="w-16 text-center">TK</TableHead>
              <TableHead className="w-14 text-center">Chữ</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {parsed.map((p, i) => (
              <TableRow key={p.row.studentId} className={cn(p.invalid && "bg-danger-subtle")}>
                <TableCell className="text-center text-muted-foreground tabular-nums">{i + 1}</TableCell>
                <TableCell className="font-mono text-sm">{p.row.studentCode}</TableCell>
                <TableCell>{p.row.fullName}</TableCell>
                <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{p.row.className}</TableCell>
                {(["attendance", "midterm", "final"] as Field[]).map((f) => {
                  const bad = Number.isNaN(p.parts[f]);
                  return (
                    <TableCell key={f} className="p-1">
                      <input
                        data-guide="nhap-diem.o"
                        inputMode="decimal"
                        disabled={locked}
                        value={draft[p.row.studentId][f]}
                        onChange={(e) => setCell(p.row.studentId, f, e.target.value)}
                        aria-label={`${f === "attendance" ? "Chuyên cần" : f === "midterm" ? "Giữa kỳ" : "Cuối kỳ"} — ${p.row.fullName}`}
                        aria-invalid={bad}
                        className="h-9 w-full rounded-md border border-input bg-card px-2 text-center text-sm tabular-nums focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:bg-surface-muted aria-invalid:border-destructive"
                      />
                    </TableCell>
                  );
                })}
                <TableCell className={cn("text-center font-semibold tabular-nums", p.finalScore !== null && !isPassed(p.finalScore) && "text-destructive")}>{p.finalScore ?? "—"}</TableCell>
                <TableCell className="text-center">{p.letter ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
