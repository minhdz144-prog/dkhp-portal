import { CalendarDays } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { EmptyState } from "@/components/features/common/empty-state";
import { PageHeader } from "@/components/features/shell/page-header";
import { TimetableView } from "@/components/features/timetable/timetable-view";
import { requirePageUser } from "@/lib/auth-guard";
import { getLecturerTimetable } from "@/server/services/timetable.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Lịch dạy" };

/** LỊCH DẠY GIẢNG VIÊN — dùng chung TimetableView với thời khóa biểu sinh viên. */
export default async function LecturerSchedulePage() {
  const user = await requirePageUser("lecturer"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  await connection();
  const data = await getLecturerTimetable(user, new Date());
  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <PageHeader icon={CalendarDays} title="Lịch dạy" description={data ? data.semester.name : "Lịch dạy của học kỳ hiện tại."} />
        {data ? (
          <TimetableView data={data} icsHref="/giang-vien/lich-day/lich.ics" emptyTitle="Chưa được phân công lớp" emptyDescription="Học kỳ này bạn chưa được phân công lớp học phần nào." />
        ) : (
          <EmptyState title="Chưa có học kỳ hiện tại" description="Phòng Đào tạo chưa thiết lập học kỳ hiện tại." />
        )}
      </div>
    </PageTransition>
  );
}
