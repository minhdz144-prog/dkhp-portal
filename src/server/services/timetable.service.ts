import type { CurrentUser } from "@/lib/auth-guard";
import { apiGetOrNull } from "@/lib/api/server";
import type { TimetableItem } from "@/types/timetable";

/**
 * THỜI KHÓA BIỂU (T2.04) — sinh viên (lớp đã đăng ký) và giảng viên (lớp được phân công) của học kỳ hiện tại.
 * Trả sẵn `TimetableItem[]` cho component `WeekTimetable`.
 *
 * Từ T6.04: dữ liệu do backend FastAPI tính (`GET /me/timetable`, `GET /lecturer/timetable` —
 * `backend/app/services/timetable_service.py`), đã đối chiếu golden master với bản TS cũ. `actor`/`now` giữ trong chữ ký
 * để trang không phải sửa — backend lấy người dùng từ phiên, giờ máy chủ. Tệp .ics vẫn đóng gói ở route handler.
 */

export type TimetableData = {
  semester: { code: string; name: string; startDate: string; endDate: string };
  /** tuần học hiện tại (1…), null nếu ngoài thời gian học kỳ */
  currentWeek: number | null;
  /** thứ hôm nay theo giờ VN: 2…8 */
  today: number;
  items: TimetableItem[];
  sections: { code: string; courseCode: string; courseName: string; credits: number; extra: string }[];
  totalCredits: number;
};

export async function getStudentTimetable(_actor: CurrentUser, _now: Date): Promise<TimetableData | null> {
  return apiGetOrNull<TimetableData>("/me/timetable");
}

export async function getLecturerTimetable(_actor: CurrentUser, _now: Date): Promise<TimetableData | null> {
  return apiGetOrNull<TimetableData>("/lecturer/timetable");
}
