import { ArrowLeft, School, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/features/common/empty-state";
import { GradeSheet } from "@/components/features/grades/grade-sheet";
import { PageHeader } from "@/components/features/shell/page-header";
import { Button } from "@/components/ui/button";
import { requirePageUser } from "@/lib/auth-guard";
import { FirstVisitHint } from "@/components/features/guide/first-visit-hint";
import { getSectionRoster } from "@/server/services/grade.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Danh sách lớp & nhập điểm" };

/** DANH SÁCH SINH VIÊN + NHẬP ĐIỂM (T3.01). Lớp không phải của GV → 404 (không tiết lộ lớp có tồn tại). */
export default async function SectionGradesPage({ params }: PageProps<"/giang-vien/lop-hoc-phan/[id]">) {
  const user = await requirePageUser("lecturer"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const { id } = await params;
  const roster = await getSectionRoster(user, id);
  if (!roster) notFound();

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <FirstVisitHint screen="nhap-diem" />
        <Button variant="ghost" size="sm" render={<Link href="/giang-vien/lop-hoc-phan" />}>
          <ArrowLeft className="size-4" aria-hidden="true" /> Lớp học phần
        </Button>
        <PageHeader
          icon={School}
          title={`${roster.section.code} · ${roster.section.courseName}`}
          description={`${roster.section.courseCode} · ${roster.section.credits} tín chỉ · học kỳ ${roster.section.semesterCode} · ${roster.rows.length} sinh viên`}
        />
        {roster.rows.length === 0 ? (
          <EmptyState icon={Users} title="Lớp chưa có sinh viên" description="Danh sách sẽ hiện khi sinh viên đăng ký vào lớp." />
        ) : (
          <GradeSheet roster={roster} />
        )}
      </div>
    </PageTransition>
  );
}
