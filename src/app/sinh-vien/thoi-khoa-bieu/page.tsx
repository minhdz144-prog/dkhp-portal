import { CalendarDays } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import { TimetableView } from "@/components/features/timetable/timetable-view";
import { requirePageUser } from "@/lib/auth-guard";
import { FirstVisitHint } from "@/components/features/guide/first-visit-hint";
import { getStudentTimetable } from "@/server/services/timetable.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Thời khóa biểu" };

/** THỜI KHÓA BIỂU SINH VIÊN (T2.04) — lưới tuần (desktop) / danh sách theo ngày, hôm nay lên đầu (mobile). */
export default async function StudentTimetablePage() {
  const user = await requirePageUser("student"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  await connection(); // "hôm nay" + "tuần hiện tại" phụ thuộc giờ request
  const data = await getStudentTimetable(user, new Date());
  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <FirstVisitHint screen="thoi-khoa-bieu" />
        <PageHeader icon={CalendarDays} title="Thời khóa biểu" description={data ? data.semester.name : "Lịch học của học kỳ hiện tại."} />
        {data ? (
          <TimetableView
            data={data}
            icsHref="/sinh-vien/thoi-khoa-bieu/lich.ics"
            emptyTitle="Chưa có lịch học"
            emptyDescription="Bạn chưa đăng ký lớp nào trong học kỳ này."
            emptyAction={{ href: "/sinh-vien/dang-ky-hoc-phan", label: "Đăng ký học phần" }}
          />
        ) : (
          <EmptyState title="Chưa có học kỳ hiện tại" description="Phòng Đào tạo chưa thiết lập học kỳ hiện tại." />
        )}
      </div>
    </PageTransition>
  );
}
