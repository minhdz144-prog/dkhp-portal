import { CalendarClock, LockOpen, School } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { AreaHero } from "@/components/features/shell/area-hero";
import { PageTransition } from "@/components/features/shell/page-transition";
import { TodayClasses } from "@/components/features/shell/today-classes";
import { ApiError } from "@/lib/api/server";
import { requirePageUser } from "@/lib/auth-guard";
import { formatDateVN } from "@/lib/datetime";
import { todaySessions } from "@/lib/next-session";
import { listLecturerSections } from "@/server/services/grade.service";
import { getLecturerTimetable } from "@/server/services/timetable.service";

export const metadata: Metadata = { title: "Tổng quan" };

const WEEKDAY = new Intl.DateTimeFormat("vi-VN", { weekday: "long", timeZone: "Asia/Ho_Chi_Minh" });

/**
 * TỔNG QUAN GIẢNG VIÊN — v4 (Gđ 15): dải chào `AreaHero` (lời chào h1 + 3 số liệu: lớp đang dạy · buổi dạy hôm nay ·
 * lớp chưa khóa điểm) → "Hôm nay" trải hết chiều ngang. Số liệu lấy từ 2 facade ĐỌC đã có (lịch dạy + danh sách lớp
 * của trang Lớp học phần — red team #19: dữ liệu trang không có "tổng SV"). Lớp PĐT đã hủy không tính.
 */
export default async function LecturerHome() {
  // BẮT BUỘC ở MỌI page khu vực: layout và page render SONG SONG, kiểm tra ở layout không chặn được page
  const user = await requirePageUser("lecturer");
  await connection(); // "hôm nay" phụ thuộc giờ request
  const now = new Date();
  const [timetable, sections] = await Promise.all([
    getLecturerTimetable(user, now),
    // số liệu PHỤ của dải chào — lỗi API thì ô hiện "—" thay vì hỏng cả trang (review Gđ 15 #6)
    listLecturerSections(user).catch((error: unknown) => {
      if (error instanceof ApiError) return null;
      throw error;
    }),
  ]);
  const active = sections?.items.filter((s) => !s.cancelled) ?? null;
  const unlocked = active?.filter((s) => !s.locked).length ?? null;
  const today = timetable ? todaySessions(timetable.items, timetable.today, timetable.currentWeek).length : 0;
  return (
    <PageTransition>
      <div className="stagger mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
        <AreaHero
          kicker={
            <>
              Khu vực Giảng viên · <span className="capitalize">{WEEKDAY.format(now)}</span>, {formatDateVN(now)}
            </>
          }
          title={`Xin chào, ${user.name}`}
          intro="Lịch dạy hôm nay, các lớp được phân công, danh sách sinh viên và nhập điểm."
          stats={[
            {
              icon: School,
              label: "Lớp đang dạy",
              value: (
                <>
                  <span className="tabular-nums">{active ? active.length : "—"}</span> lớp
                </>
              ),
            },
            {
              icon: CalendarClock,
              label: "Hôm nay",
              value:
                today > 0 ? (
                  <>
                    <span className="tabular-nums">{today}</span> buổi dạy
                  </>
                ) : (
                  "Không có buổi dạy"
                ),
            },
            {
              icon: LockOpen,
              label: "Chưa khóa điểm",
              value: (
                <>
                  <span className="tabular-nums">{unlocked ?? "—"}</span> lớp
                </>
              ),
            },
          ]}
        />
        <TodayClasses data={timetable} verb="dạy" href="/giang-vien/lich-day" now={now} />
      </div>
    </PageTransition>
  );
}
