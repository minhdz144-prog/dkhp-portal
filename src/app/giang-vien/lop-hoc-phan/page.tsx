import { ChevronRight, Lock, School } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SeatMeter } from "@/components/features/admin/class-section/seat-meter";
import { courseColorClass } from "@/lib/course-color";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { requirePageUser } from "@/lib/auth-guard";
import { listLecturerSections } from "@/server/services/grade.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Lớp học phần" };

/** LỚP ĐƯỢC PHÂN CÔNG (T3.01) — chỉ lớp của chính giảng viên đang đăng nhập. */
export default async function LecturerSectionsPage() {
  const user = await requirePageUser("lecturer"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const { semesterCode, items } = await listLecturerSections(user);
  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <PageHeader icon={School} title="Lớp học phần" description={semesterCode ? `Các lớp được phân công trong học kỳ ${semesterCode}.` : "Chưa có học kỳ hiện tại."} />
        {items.length === 0 ? (
          <EmptyState icon={School} title="Chưa được phân công lớp" description="Học kỳ này bạn chưa được phân công lớp học phần nào." />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/giang-vien/lop-hoc-phan/${s.id}`}
                  className="group fx-lift relative flex h-full flex-col gap-3 overflow-hidden rounded-2xl border bg-surface p-5 pl-6 shadow-xs hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {/* v4: dải màu học phần (trang trí) — thẻ vẫn là 1 liên kết DUY NHẤT, không lồng link/nút (red team #8) */}
                  <span className={cn("absolute inset-y-0 left-0 w-1.5", courseColorClass(s.courseCode))} aria-hidden="true" />
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-sm text-muted-foreground">
                        {s.code}
                        {s.cancelled && (
                          <Badge variant="destructive" className="ml-2 font-sans">
                            Đã hủy
                          </Badge>
                        )}
                      </p>
                      <p className="text-lg leading-snug font-semibold">{s.courseName}</p>
                    </div>
                    <ChevronRight className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </div>
                  <SeatMeter enrolled={s.enrolledCount} capacity={s.capacity} />
                  {/* Gđ 16 (A5): thanh thứ 2 trước đây KHÔNG nhãn (chữ "đã có điểm" ở dòng dưới) → nhãn ngay trên thanh */}
                  <div className="mt-auto space-y-1">
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Đã có điểm {s.gradedCount}/{s.enrolledCount}
                    </p>
                    <span
                      role="progressbar"
                      aria-label="Đã có điểm"
                      aria-valuemin={0}
                      aria-valuemax={s.enrolledCount}
                      aria-valuenow={s.gradedCount}
                      className="block h-1.5 w-full overflow-hidden rounded-full bg-surface-muted"
                    >
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${s.enrolledCount ? Math.round((s.gradedCount / s.enrolledCount) * 100) : 0}%` }} />
                    </span>
                  </div>
                  <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                    {s.credits} tín chỉ
                    {s.locked && (
                      <Badge className="bg-success-subtle text-success">
                        <Lock className="size-3" aria-hidden="true" /> Đã khóa
                      </Badge>
                    )}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageTransition>
  );
}
