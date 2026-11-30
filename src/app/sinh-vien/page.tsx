import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { StudentRoute } from "@/components/features/curriculum/student-route";
import { PreferencePeriodCard } from "@/components/features/preference/preference-period-card";
import { SchoolPeriodCard } from "@/components/features/registration/school-period-card";
import { AreaOverview, bentoCell } from "@/components/features/shell/area-overview";
import { PageTransition } from "@/components/features/shell/page-transition";
import { TodayClasses } from "@/components/features/shell/today-classes";
import { Skeleton } from "@/components/ui/skeleton";
import { requirePageUser } from "@/lib/auth-guard";
import { getStudentTimetable } from "@/server/services/timetable.service";
import { getCurriculumProgress } from "@/server/services/transcript.service";

export const metadata: Metadata = { title: "Tổng quan" };

/**
 * TỔNG QUAN SINH VIÊN (T5.06, bento v3 T7.04) — việc gấp lên đầu: lịch đăng ký của trường → hôm nay học gì →
 * học kỳ này đã đăng ký bao nhiêu → lộ trình 8 học kỳ + dự kiến tốt nghiệp (ô lớn trên desktop).
 */
export default async function StudentHome() {
  // BẮT BUỘC ở MỌI page khu vực: layout và page render SONG SONG, kiểm tra ở layout không chặn được page
  const user = await requirePageUser("student");
  await connection(); // "hôm nay" phụ thuộc giờ request
  const now = new Date();
  const [progress, timetable] = await Promise.all([getCurriculumProgress(user), getStudentTimetable(user, now)]);
  return (
    <PageTransition>
      <AreaOverview
        name={user.name}
        role="student"
        intro="Lịch đăng ký của trường, lịch học hôm nay và lộ trình học tập của bạn."
        alert={
          <>
            <Suspense fallback={null}>
              <PreferencePeriodCard />
            </Suspense>
            <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
              <SchoolPeriodCard cohort={progress?.cohort ?? null} now={now} />
            </Suspense>
          </>
        }
        aside={
          <>
            <TodayClasses data={timetable} verb="học" href="/sinh-vien/thoi-khoa-bieu" />
            <section aria-labelledby="hoc-ky-nay" className={`${bentoCell} space-y-2`}>
              <h2 id="hoc-ky-nay" className="text-base font-semibold">
                Học kỳ này
              </h2>
              <p className="text-2xl font-semibold tabular-nums">
                {timetable?.sections.length ?? 0} lớp · {timetable?.totalCredits ?? 0} tín chỉ
              </p>
              <Link href="/sinh-vien/dang-ky-hoc-phan" className="inline-block text-sm font-medium text-primary underline-offset-4 hover:underline">
                Đăng ký / xếp lịch tự động →
              </Link>
            </section>
          </>
        }
        main={<StudentRoute progress={progress} />}
      />
    </PageTransition>
  );
}
