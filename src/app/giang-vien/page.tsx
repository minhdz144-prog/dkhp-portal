import type { Metadata } from "next";
import { connection } from "next/server";
import { AreaOverview } from "@/components/features/shell/area-overview";
import { TodayClasses } from "@/components/features/shell/today-classes";
import { requirePageUser } from "@/lib/auth-guard";
import { getLecturerTimetable } from "@/server/services/timetable.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Tổng quan" };

/** TỔNG QUAN GIẢNG VIÊN (T5.06; v3 T7.04 bỏ "Lối tắt" trùng menu): hôm nay dạy gì (giờ theo bảng tiết NTTU). */
export default async function LecturerHome() {
  // BẮT BUỘC ở MỌI page khu vực: layout và page render SONG SONG, kiểm tra ở layout không chặn được page
  const user = await requirePageUser("lecturer");
  await connection(); // "hôm nay" phụ thuộc giờ request
  const timetable = await getLecturerTimetable(user, new Date());
  return (
    <PageTransition>
      <AreaOverview
        name={user.name}
        role="lecturer"
        intro="Lịch dạy hôm nay, các lớp được phân công, danh sách sinh viên và nhập điểm."
        main={<TodayClasses data={timetable} verb="dạy" href="/giang-vien/lich-day" />}
      />
    </PageTransition>
  );
}
