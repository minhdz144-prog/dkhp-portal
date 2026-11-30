import { requireRole } from "@/lib/auth-guard";
import { buildTimetableIcs, icsFileResponse } from "@/lib/ics";
import { getLecturerTimetable } from "@/server/services/timetable.service";

/**
 * GET /giang-vien/lich-day/lich.ics — tải lịch dạy học kỳ hiện tại ra lịch (T4.05).
 * Route handler vì trả về FILE; kiểm phiên + vai trò dòng đầu; chỉ dữ liệu của chính giảng viên đang đăng nhập.
 */
export async function GET() {
  const guard = await requireRole("lecturer");
  if (!guard.ok) return new Response(guard.error, { status: guard.code === "UNAUTHENTICATED" ? 401 : 403 });
  const data = await getLecturerTimetable(guard.data, new Date());
  if (!data) return new Response("Chưa có học kỳ hiện tại.", { status: 404 });
  const ics = buildTimetableIcs({ calendarName: `Ntt.site — Lịch dạy ${data.semester.code}`, semesterStart: data.semester.startDate, sessions: data.items, now: new Date() });
  return icsFileResponse(ics, `lich-day-${data.semester.code}.ics`);
}
