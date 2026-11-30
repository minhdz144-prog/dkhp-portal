import { requireRole } from "@/lib/auth-guard";
import { buildTimetableIcs, icsFileResponse } from "@/lib/ics";
import { getStudentTimetable } from "@/server/services/timetable.service";

/**
 * GET /sinh-vien/thoi-khoa-bieu/lich.ics — tải TKB học kỳ hiện tại ra lịch (T4.05).
 * Route handler (không phải Server Action) vì trả về FILE. Kiểm phiên + vai trò ngay dòng đầu như mọi Server Action;
 * chỉ trả dữ liệu của chính người đang đăng nhập (không nhận id từ URL → không có IDOR).
 */
export async function GET() {
  const guard = await requireRole("student");
  if (!guard.ok) return new Response(guard.error, { status: guard.code === "UNAUTHENTICATED" ? 401 : 403 });
  const data = await getStudentTimetable(guard.data, new Date());
  if (!data) return new Response("Chưa có học kỳ hiện tại.", { status: 404 });
  const ics = buildTimetableIcs({ calendarName: `Ntt.site — TKB ${data.semester.code}`, semesterStart: data.semester.startDate, sessions: data.items, now: new Date() });
  return icsFileResponse(ics, `tkb-${data.semester.code}.ics`);
}
