import { apiGet, apiSend, seg } from "@/lib/api/server";
import type { CurrentUser } from "@/lib/auth-guard";
import type { ServiceResult } from "@/types/result";
import type { PeriodStatus, RegistrationPeriodInput, RegistrationPeriodListQuery } from "@/validations/registration-period";
import type { Paginated } from "./course.service";

/* T6.04 (đọc, đối chiếu golden master) + T6.05 (ghi): mọi hàm của tệp này gọi backend FastAPI. */

/**
 * NGHIỆP VỤ ĐỢT ĐĂNG KÝ (T1.16) — theo MẪU course.service.ts. Đợt quyết định luật 1 (thời gian + đối tượng).
 * Ràng buộc thêm: không xóa / không đổi học kỳ của đợt ĐANG MỞ (sinh viên đang đăng ký trong đợt đó).
 */

export type RegistrationPeriodRow = {
  id: string;
  semesterId: string;
  semesterCode: string;
  name: string;
  openAt: string;
  closeAt: string;
  cancelDeadline: string | null;
  targetCohorts: number[];
  targetMajorIds: string[];
  targetMajorNames: string[];
  status: PeriodStatus;
};

export type MajorOption = { id: string; code: string; name: string };

export async function listRegistrationPeriods(query: RegistrationPeriodListQuery, _now: Date): Promise<Paginated<RegistrationPeriodRow>> {
  // trạng thái đợt (upcoming/open/closed) tính theo giờ máy chủ backend
  return apiGet<Paginated<RegistrationPeriodRow>>("/admin/registration-periods", {
    query: { semesterId: query.semesterId, page: query.page, pageSize: query.pageSize },
  });
}

export async function listMajorOptions(): Promise<MajorOption[]> {
  return apiGet<MajorOption[]>("/admin/major-options");
}

/* T6.05: các hàm GHI cũng gọi backend FastAPI (`registration_period_service.py`: không xóa/chuyển học kỳ đợt đang mở). Lỗi nghiệp vụ → { ok: false, error, code } như bản TS cũ;
 * `actor` giữ trong chữ ký cho Server Action, backend tự xác định người dùng từ cookie phiên. */

export async function saveRegistrationPeriod(
  id: string | null,
  input: RegistrationPeriodInput,
  _actor: CurrentUser,
  _now?: Date,
): Promise<ServiceResult<{ id: string }>> {
  return id === null
    ? apiSend("POST", "/admin/registration-periods", input)
    : apiSend("PUT", `/admin/registration-periods/${seg(id)}`, input);
}

export async function deleteRegistrationPeriod(id: string, _actor: CurrentUser, _now?: Date): Promise<ServiceResult<{ id: string }>> {
  return apiSend<{ id: string }>("DELETE", `/admin/registration-periods/${seg(id)}`);
}
