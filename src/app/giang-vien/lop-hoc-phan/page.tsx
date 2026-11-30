import { ChevronRight, Lock, School } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SeatMeter } from "@/components/features/admin/class-section/seat-meter";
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
        <PageHeader title="Lớp học phần" description={semesterCode ? `Các lớp được phân công trong học kỳ ${semesterCode}.` : "Chưa có học kỳ hiện tại."} />
        {items.length === 0 ? (
          <EmptyState icon={School} title="Chưa được phân công lớp" description="Học kỳ này bạn chưa được phân công lớp học phần nào." />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/giang-vien/lop-hoc-phan/${s.id}`}
                  className="group flex h-full flex-col gap-3 rounded-xl border bg-surface p-5 shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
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
                      <p className="font-semibold">{s.courseName}</p>
                    </div>
                    <ChevronRight className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </div>
                  <SeatMeter enrolled={s.enrolledCount} capacity={s.capacity} />
                  <p className="mt-auto flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                    {s.credits} TC · đã có điểm {s.gradedCount}/{s.enrolledCount}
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
