import type { CurrentUser } from "@/lib/auth-guard";
import { apiGetOrNull } from "@/lib/api/server";
import type { Slot } from "@/server/rules";

/**
 * DỮ LIỆU MÀN HÌNH ĐĂNG KÝ HỌC PHẦN (T2.03) — CHỈ ĐỌC.
 * Gom 1 lần mọi thứ màn hình cần: đợt đăng ký, lớp mở, lớp đã đăng ký, điểm tiên quyết của SV.
 * Màn hình chạy lại CÁC LUẬT THUẦN (`evaluateRegistration`) ngay trên trình duyệt để "xem trước";
 * server vẫn kiểm tra lại toàn bộ khi gửi — trình duyệt không phải nơi bảo đảm.
 *
 * Từ T6.03: dữ liệu do backend FastAPI tính (`GET /me/registration-board` —
 * `backend/app/services/registration_board_service.py`), đã đối chiếu golden master với bản TS cũ: khớp 100%
 * (bản TS cũ xem lịch sử git trước commit T6.03). Mọi giá trị là JSON thuần (id chuỗi, ngày ISO).
 */

export type BoardSlot = Slot & { room: string };

export type BoardSection = {
  id: string;
  code: string;
  courseId: string;
  lecturerName: string | null;
  capacity: number;
  enrolledCount: number;
  status: "open" | "cancelled";
  schedule: BoardSlot[];
  /** số SV đang trong danh sách chờ (T5.05) */
  waitingCount: number;
};

export type BoardCourse = {
  id: string;
  code: string;
  name: string;
  credits: number;
  /** thuộc kế hoạch học kỳ này trong CTĐT của SV */
  inPlan: boolean;
  /** loại trong CTĐT (nếu thuộc CTĐT) */
  type: "bat-buoc" | "tu-chon" | null;
  /** điểm cao nhất đã có của chính học phần này (học lại / cải thiện) */
  bestScore: number | null;
  prerequisites: { courseId: string; code: string; name: string; minScore: number }[];
  sections: BoardSection[];
};

export type BoardPeriodState =
  | { kind: "open"; period: PeriodView; canCancel: boolean }
  | { kind: "upcoming"; period: PeriodView; message: string }
  | { kind: "closed" | "none" | "not-eligible"; message: string; canCancel: boolean; period: PeriodView | null };

export type PeriodView = { id: string; name: string; openAt: string; closeAt: string; cancelDeadline: string };

export type RegistrationBoard = {
  /** `tuitionPerCredit`/`tuitionDueAt` (Gđ 14): chỉ khi học kỳ đã có đơn giá → học phí tạm tính */
  semester: { id: string; code: string; name: string; minCredits: number; maxCredits: number; tuitionPerCredit?: number; tuitionDueAt?: string };
  student: { name: string; studentCode: string; cohort: number; semesterIndex: number | null };
  period: BoardPeriodState;
  courses: BoardCourse[];
  /** id lớp đã đăng ký */
  enrolledSectionIds: string[];
  /** các lớp SV đang chờ + vị trí trong hàng (T5.05) */
  myWaitlist: { sectionId: string; position: number; total: number }[];
  /** điểm cao nhất theo courseId — chỉ các học phần là tiên quyết của học phần đang mở */
  prerequisiteScores: Record<string, number>;
  /** thời điểm server tạo dữ liệu (ISO) — đồng hồ đếm ngược bù lệch giờ máy SV */
  serverNow: string;
};

/**
 * `actor`/`now` giữ trong chữ ký để trang không phải sửa; backend tự lấy người dùng từ phiên (cookie) và giờ máy chủ.
 * Không phải sinh viên / chưa có học kỳ hiện tại → null (backend trả 404 NOT_FOUND).
 * `semesterId` (Gđ 12): trang Nguyện vọng đọc lớp mở theo ĐÚNG học kỳ của đợt (mặc định: học kỳ hiện tại).
 */
export async function getRegistrationBoard(_actor: CurrentUser, _now: Date, semesterId?: string): Promise<RegistrationBoard | null> {
  return apiGetOrNull<RegistrationBoard>("/me/registration-board", semesterId ? { query: { semesterId } } : {});
}
