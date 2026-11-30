import { GraduationCap } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth-guard";
import { cn } from "@/lib/utils";
import { getTranscript } from "@/server/services/transcript.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Kết quả học tập" };

const fmt = (n: number | null | undefined, digits = 2) => (typeof n === "number" ? n.toFixed(digits) : "—");

/** KẾT QUẢ HỌC TẬP (T3.02) — Server Component thuần: học kỳ thu gọn bằng <details>, biểu đồ GPA bằng CSS. */
export default async function ResultsPage() {
  const user = await requirePageUser("student"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const t = await getTranscript(user);
  if (!t || t.semesters.length === 0) {
    return (
      <PageTransition>
        <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
          <PageHeader icon={GraduationCap} title="Kết quả học tập" />
          <EmptyState icon={GraduationCap} title="Chưa có kết quả học tập" description="Điểm sẽ hiện khi giảng viên nhập điểm học phần." />
        </div>
      </PageTransition>
    );
  }
  const chronological = [...t.semesters].reverse();

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <PageHeader icon={GraduationCap} title="Kết quả học tập" description={`${t.student.code} · ${t.student.name} · ${t.student.majorName} · khóa ${t.student.cohort}`} />

        {t.summary && (
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Điểm TB tích lũy (hệ 4)" value={fmt(t.summary.gpa4)} hint={`Xếp loại: ${t.summary.rank}`} strong />
            <Stat label="Điểm TB tích lũy (hệ 10)" value={fmt(t.summary.gpa10)} />
            <Stat label="Tín chỉ tích lũy" value={String(t.summary.creditsEarned)} hint="Học phần đạt (≥ 4,0), mỗi học phần tính 1 lần" />
            <Stat label="Học phần cần học lại" value={String(t.summary.failedPending)} hint={t.summary.failedPending ? "Trượt và chưa học lại đạt" : "Không có"} warn={t.summary.failedPending > 0} />
          </dl>
        )}

        <section aria-labelledby="gpa-chart" className="rounded-2xl border bg-surface p-4">
          <h2 id="gpa-chart" className="mb-3 text-sm font-semibold">
            Điểm trung bình hệ 4 theo học kỳ
          </h2>
          <ol className="flex h-40 items-end gap-2" aria-label="Biểu đồ điểm trung bình học kỳ">
            {chronological.map((s) => (
              <li key={s.code} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                <span className="text-xs font-medium tabular-nums">{fmt(s.term?.gpa4)}</span>
                <span className="w-full max-w-12 rounded-t-lg bg-primary" style={{ height: `${((s.term?.gpa4 ?? 0) / 4) * 100}%` }} aria-hidden="true" />
                <span className="w-full truncate text-center text-[11px] text-muted-foreground" title={s.name}>
                  {s.code.replace(/^\d{2}(\d{2})-\d{2}(\d{2})-/, "$1-$2 ")}
                </span>
              </li>
            ))}
          </ol>
        </section>

        <div className="space-y-3">
          {t.semesters.map((s, i) => (
            <details key={s.code} open={i < 2} className="group rounded-2xl border bg-surface shadow-sm">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <span className="font-semibold">{s.name}</span>
                <span className="text-sm text-muted-foreground tabular-nums">
                  TB học kỳ {fmt(s.term?.gpa4)} (hệ 4) · {fmt(s.term?.gpa10)} (hệ 10) · tích lũy {fmt(s.cumulative?.gpa4)}
                </span>
                <span className="ml-auto text-xs text-muted-foreground group-open:hidden">Mở ▾</span>
                <span className="ml-auto hidden text-xs text-muted-foreground group-open:inline">Thu gọn ▴</span>
              </summary>
              <div className="overflow-x-auto border-t">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-24">Mã HP</TableHead>
                      <TableHead>Tên học phần</TableHead>
                      <TableHead className="w-12 text-center">TC</TableHead>
                      <TableHead className="hidden w-14 text-center sm:table-cell">CC</TableHead>
                      <TableHead className="hidden w-14 text-center sm:table-cell">GK</TableHead>
                      <TableHead className="hidden w-14 text-center sm:table-cell">CK</TableHead>
                      <TableHead className="w-16 text-center">TK</TableHead>
                      <TableHead className="w-14 text-center">Chữ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {s.courses.map((c) => (
                      <TableRow key={c.courseCode}>
                        <TableCell className="font-mono text-sm">{c.courseCode}</TableCell>
                        <TableCell className="whitespace-normal">
                          {c.courseName}
                          {!c.locked && c.finalScore !== null && <Badge variant="outline" className="ml-2">Chưa chính thức</Badge>}
                        </TableCell>
                        <TableCell className="text-center tabular-nums">{c.credits}</TableCell>
                        <TableCell className="hidden text-center tabular-nums sm:table-cell">{fmt(c.attendance, 1)}</TableCell>
                        <TableCell className="hidden text-center tabular-nums sm:table-cell">{fmt(c.midterm, 1)}</TableCell>
                        <TableCell className="hidden text-center tabular-nums sm:table-cell">{fmt(c.final, 1)}</TableCell>
                        <TableCell className={cn("text-center font-semibold tabular-nums", c.finalScore !== null && !c.passed && "text-destructive")}>{fmt(c.finalScore, 1)}</TableCell>
                        <TableCell className={cn("text-center", !c.passed && c.finalScore !== null && "text-destructive")}>{c.letter ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </details>
          ))}
        </div>
      </div>
    </PageTransition>
  );
}

function Stat({ label, value, hint, strong, warn }: { label: string; value: string; hint?: string; strong?: boolean; warn?: boolean }) {
  return (
    <div className={cn("rounded-2xl border bg-surface p-4 shadow-xs sm:p-5", strong && "border-primary bg-gradient-to-br from-primary-subtle to-surface")}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 text-3xl font-bold tracking-tight tabular-nums", strong && "text-primary", warn && "text-warning")}>{value}</dd>
      {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}
