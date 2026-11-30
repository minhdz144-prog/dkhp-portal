import { apiGet, apiGetOrNull, apiSend, seg } from "@/lib/api/server";
import type { Prefs, WishCourse } from "@/lib/preference/canonical";
import type { VerificationData } from "@/lib/preference/verify";
import type { Slot } from "@/server/rules";
import type { ServiceResult } from "@/types/result";

/**
 * NGUYỆN VỌNG CỦA SINH VIÊN (Gđ 12) — facade gọi API `/me/preferences/*` (`backend/app/services/preference_service.py`).
 * Backend tự lấy SV từ phiên (cookie), KHÔNG nhận id người dùng; mọi luật (đợt mở, đối tượng, tiên quyết, giới hạn lưu) kiểm ở backend.
 * Kết quả từng SV + dữ liệu kiểm chứng CHỈ có sau khi Phòng Đào tạo ghi xong (`applied`) — trước đó backend trả 404/`NOT_READY`.
 */

export type PreferencePeriod = {
  id: string;
  name: string;
  openAt: string;
  closeAt: string;
  targetCohorts: number[];
  priority: "none" | "cohort";
  maxCourses: number;
  /** mã cam kết H(bí mật) công bố lúc tạo đợt */
  commitment: string;
  status: "upcoming" | "open" | "closed";
};

export type SavedWish = {
  courses: WishCourse[];
  prefs: Prefs;
  nonce: string;
  receipt: string;
  commitmentSeen: string;
  wishCanonical: string;
  updatedAt: string;
};

export type RunStatus = "frozen" | "computing" | "computed" | "applying" | "applied" | "stopped" | "undoing" | "undone";

export type PublicRun = {
  status: RunStatus;
  frozenAt: string;
  participants: number;
  /** dấu vân tay danh sách đã chốt */
  beacon: string | null;
  randomness: { mode: "drand" | "fake" | "off" | null; round: number | null; roundTime: string | null; link: string | null };
  /** biên nhận của SV có trong danh sách đã chốt */
  included: boolean;
  progress: { applied: number; total: number };
};

export type PreferenceState = {
  period: PreferencePeriod;
  semester: { id: string; code: string; name: string; maxCredits: number };
  wish: SavedWish | null;
  run: PublicRun | null;
  /** tóm tắt kết quả — chỉ khi lần chạy đã ghi xong */
  result: { position: number; total: number; tier: number; received: number; wanted: number } | null;
  serverNow: string;
};

export type PreviewPick = { courseId: string; sectionId: string; sectionCode: string; schedule: (Slot & { room: string })[] };
export type UnassignedView = { courseId: string; code: string; message: string };

export type SaveResult = {
  receipt: string;
  nonce: string;
  wishCanonical: string;
  commitmentSeen: string;
  updatedAt: string;
  /** "nếu bạn bốc thăm lượt đầu" — gói tốt nhất trên chỗ còn hiện tại (chỉ để tham khảo) */
  preview: { picks: PreviewPick[]; unassigned: UnassignedView[]; penalty: number[]; truncated: boolean };
};

export type ResultCourse = {
  courseId: string;
  code: string;
  name: string;
  credits: number;
  /** chỗ còn của các lớp chấp nhận TẠI LƯỢT của SV */
  seatsAtTurn: { sectionId: string; code: string; seats: number }[];
} & (
  | {
      status: "received";
      section: { id: string; code: string; schedule: (Slot & { room: string })[] };
      /** kết quả ghi: done / already / already_direct / failed / released / stopped / null (chưa ghi) */
      apply: string | null;
      applyMessage: string | null;
    }
  | { status: "unassigned"; code: string; message: string }
);

export type PreferenceResult = {
  runStatus: RunStatus;
  position: number;
  total: number;
  tier: number;
  received: number;
  wanted: number;
  courses: ResultCourse[];
  resultDigest: string | null;
  algorithm: string;
};

/** null = không có đợt nguyện vọng nào cho SV trong học kỳ hiện tại (trạng thái bình thường). */
export async function getPreferenceState(): Promise<PreferenceState | null> {
  return apiGet<PreferenceState | null>("/me/preferences/current");
}

export async function savePreference(periodId: string, input: { courses: WishCourse[]; prefs: Prefs }): Promise<ServiceResult<SaveResult>> {
  return apiSend<SaveResult>("PUT", `/me/preferences/${seg(periodId)}`, input);
}

export async function withdrawPreference(periodId: string): Promise<ServiceResult<{ withdrawn: boolean }>> {
  return apiSend<{ withdrawn: boolean }>("DELETE", `/me/preferences/${seg(periodId)}`);
}

/** null = chưa có kết quả (chưa ghi xong / không tham gia). */
export async function getPreferenceResult(periodId: string): Promise<PreferenceResult | null> {
  return apiGetOrNull<PreferenceResult>(`/me/preferences/${seg(periodId)}/result`);
}

/** null = chưa có dữ liệu kiểm chứng (chỉ công bố khi lần chạy đã ghi xong). */
export async function getLotteryVerification(periodId: string): Promise<VerificationData | null> {
  return apiGetOrNull<VerificationData>(`/me/preferences/${seg(periodId)}/verification`);
}
