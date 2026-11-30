import type { CurrentUser } from "@/lib/auth-guard";
import { apiGetOrNull } from "@/lib/api/server";

/**
 * KẾT QUẢ HỌC TẬP + TIẾN ĐỘ CTĐT (T3.02) — chỉ đọc, chỉ dữ liệu của CHÍNH sinh viên đang đăng nhập.
 * Từ T6.04: backend FastAPI (`GET /me/transcript`, `GET /me/curriculum-progress` —
 * `backend/app/services/transcript_service.py`), đã đối chiếu golden master với bản TS cũ (GPA khớp tới từng chữ số).
 */

export type TranscriptCourse = {
  courseCode: string;
  courseName: string;
  credits: number;
  attendance: number | null;
  midterm: number | null;
  final: number | null;
  finalScore: number | null;
  letter: string | null;
  passed: boolean;
  locked: boolean;
};

export type TranscriptSemester = {
  code: string;
  name: string;
  courses: TranscriptCourse[];
  /** GPA học kỳ (mọi lần học trong kỳ, kể cả trượt) */
  term: { gpa10: number; gpa4: number; credits: number } | null;
  /** GPA tích lũy tính đến hết học kỳ này */
  cumulative: { gpa10: number; gpa4: number; credits: number } | null;
};

export type Transcript = {
  student: { name: string; code: string; className: string; majorName: string; cohort: number };
  semesters: TranscriptSemester[];
  summary: { gpa10: number; gpa4: number; creditsEarned: number; rank: string; failedPending: number } | null;
};

export async function getTranscript(_actor: CurrentUser): Promise<Transcript | null> {
  return apiGetOrNull<Transcript>("/me/transcript");
}

export type ProgressCourse = {
  code: string;
  name: string;
  credits: number;
  type: "bat-buoc" | "tu-chon";
  prerequisites: string[];
  status: "passed" | "failed" | "studying" | "planned";
  bestScore: number | null;
};

export type CurriculumProgress = {
  name: string;
  source: "chinh-thuc" | "mo-phong";
  officialUrl: string | null;
  totalCredits: number;
  earnedCredits: number;
  currentIndex: number | null;
  /** khóa tuyển sinh (đổi chỉ số học kỳ → "HK2 2027–2028") */
  cohort: number;
  /** tín chỉ tối đa mỗi học kỳ (học kỳ hiện tại) — dùng cho lộ trình tốt nghiệp (T5.03) */
  maxCredits: number;
  semesters: { index: number; credits: number; courses: ProgressCourse[] }[];
};

/** Tiến độ CTĐT: mỗi học phần ở trạng thái đã đạt / trượt (cần học lại) / đang học (đã ĐK kỳ này) / chưa học. */
export async function getCurriculumProgress(_actor: CurrentUser): Promise<CurriculumProgress | null> {
  return apiGetOrNull<CurriculumProgress>("/me/curriculum-progress");
}
