import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { StudentRoute } from "@/components/features/curriculum/student-route";
import { PreferencePeriodCard } from "@/components/features/preference/preference-period-card";
import { SchoolPeriodCard } from "@/components/features/registration/school-period-card";
import { PageTransition } from "@/components/features/shell/page-transition";
import { StudentHero, TuitionCard } from "@/components/features/shell/student-hero";
import { TodayClasses } from "@/components/features/shell/today-classes";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/server";
import { requirePageUser } from "@/lib/auth-guard";
import { getStudentTimetable } from "@/server/services/timetable.service";
import { getCurriculumProgress } from "@/server/services/transcript.service";
import { getMyTuition } from "@/server/services/tuition.service";

export const metadata: Metadata = { title: "Tổng quan" };

/**
 * TỔNG QUAN SINH VIÊN — v4 (30/11, Minh chọn hướng B): dải chào gradient (lời chào + 3 số liệu) → hàng việc gấp
 * (đợt nguyện vọng nếu có · lịch đăng ký của trường · hôm nay · học phí) → lộ trình 8 học kỳ trải HẾT chiều ngang
 * (hết mảng trống dưới ô lộ trình của v3). Thứ tự DOM = thứ tự trên điện thoại (việc gấp lên đầu).
 */
export default async function StudentHome() {
  // BẮT BUỘC ở MỌI page khu vực: layout và page render SONG SONG, kiểm tra ở layout không chặn được page
  const user = await requirePageUser("student");
  await connection(); // "hôm nay" phụ thuộc giờ request
  const now = new Date();
  const [progress, timetable, tuition] = await Promise.all([
    getCurriculumProgress(user),
    getStudentTimetable(user, now),
    // v4: học phí là số liệu PHỤ của dải chào/ô Học phí — lỗi API thì ô hiện "chưa công bố" thay vì hỏng cả trang (review Gđ 15 #6)
    getMyTuition().catch((error: unknown) => {
      if (error instanceof ApiError) return null;
      throw error;
    }),
  ]);
  return (
    <PageTransition>
      <div className="stagger mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
        <StudentHero name={user.name} now={now} progress={progress} timetable={timetable} tuition={tuition} />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Suspense fallback={null}>
            <PreferencePeriodCard />
          </Suspense>
          <Suspense fallback={<Skeleton className="h-40 rounded-2xl" />}>
            <SchoolPeriodCard cohort={progress?.cohort ?? null} now={now} />
          </Suspense>
          <TodayClasses data={timetable} verb="học" href="/sinh-vien/thoi-khoa-bieu" />
          <TuitionCard tuition={tuition} now={now} />
        </div>
        <StudentRoute progress={progress} />
      </div>
    </PageTransition>
  );
}
