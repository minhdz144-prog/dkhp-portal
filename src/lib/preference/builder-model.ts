import type { Prefs, WishCourse } from "./canonical";

/**
 * Bộ soạn nguyện vọng (Gđ 12) — reducer THUẦN (test bằng vitest, không cần trình duyệt). Danh sách học phần THEO THỨ TỰ ƯU TIÊN
 * (phần tử đầu quan trọng nhất), mỗi học phần có TẬP lớp chấp nhận (rỗng = "Lớp nào cũng được") + sở thích lịch chung.
 * Không bao giờ có học phần trùng; không vượt số học phần tối đa của đợt / 6 lớp chấp nhận; ↑ ở đầu và ↓ ở cuối không đổi gì.
 */

export const MAX_SECTIONS = 6;

export const NO_PREFS: Prefs = { avoidEarly: false, avoidEvening: false, compactDays: false, freeDay: null, minimizeGaps: false };

export type BuilderState = {
  courses: WishCourse[];
  prefs: Prefs;
  /** số học phần tối đa của đợt (1…10) */
  max: number;
  /** khác bản đã lưu → "Bạn có thay đổi chưa lưu" */
  dirty: boolean;
};

export type BuilderAction =
  | { type: "add"; courseId: string }
  | { type: "remove"; courseId: string }
  | { type: "moveUp"; courseId: string }
  | { type: "moveDown"; courseId: string }
  | { type: "toggleSection"; courseId: string; sectionId: string }
  | { type: "setPrefs"; prefs: Partial<Prefs> }
  | { type: "reset"; courses: WishCourse[]; prefs: Prefs };

export function initialBuilder(courses: WishCourse[], prefs: Prefs, max: number): BuilderState {
  return { courses: courses.map((c) => ({ courseId: c.courseId, sectionIds: [...c.sectionIds] })), prefs: { ...prefs }, max, dirty: false };
}

function swap<T>(list: T[], i: number, j: number): T[] {
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export function builderReducer(state: BuilderState, action: BuilderAction): BuilderState {
  const index = "courseId" in action ? state.courses.findIndex((c) => c.courseId === action.courseId) : -1;
  switch (action.type) {
    case "add":
      if (index >= 0 || state.courses.length >= state.max) return state;
      return { ...state, courses: [...state.courses, { courseId: action.courseId, sectionIds: [] }], dirty: true };
    case "remove":
      if (index < 0) return state;
      return { ...state, courses: state.courses.filter((c) => c.courseId !== action.courseId), dirty: true };
    case "moveUp":
      if (index <= 0) return state;
      return { ...state, courses: swap(state.courses, index, index - 1), dirty: true };
    case "moveDown":
      if (index < 0 || index >= state.courses.length - 1) return state;
      return { ...state, courses: swap(state.courses, index, index + 1), dirty: true };
    case "toggleSection": {
      if (index < 0) return state;
      const current = state.courses[index];
      const has = current.sectionIds.includes(action.sectionId);
      if (!has && current.sectionIds.length >= MAX_SECTIONS) return state;
      const sectionIds = has ? current.sectionIds.filter((s) => s !== action.sectionId) : [...current.sectionIds, action.sectionId];
      const courses = state.courses.map((c, i) => (i === index ? { ...c, sectionIds } : c));
      return { ...state, courses, dirty: true };
    }
    case "setPrefs":
      return { ...state, prefs: { ...state.prefs, ...action.prefs }, dirty: true };
    case "reset":
      return initialBuilder(action.courses, action.prefs, state.max);
  }
}

/** Lý do nút "Thêm" bị khóa (thiếu tiên quyết / đã có lớp / đủ số tối đa) — null = thêm được. */
export function addBlockReason(
  state: BuilderState,
  course: { id: string; prerequisitesMet: boolean; prerequisiteText: string; enrolledClassCode: string | null },
): string | null {
  if (state.courses.some((c) => c.courseId === course.id)) return "Đã có trong nguyện vọng.";
  if (course.enrolledClassCode) return `Bạn đã đăng ký lớp ${course.enrolledClassCode} của học phần này.`;
  if (!course.prerequisitesMet) return course.prerequisiteText;
  if (state.courses.length >= state.max) return `Đã đủ ${state.max} học phần tối đa của đợt.`;
  return null;
}

/** Dữ liệu gửi lên (đúng thứ tự ưu tiên; lớp chấp nhận đã sắp — cùng dạng chuẩn hóa với biên nhận). */
export function toPayload(state: BuilderState): { courses: WishCourse[]; prefs: Prefs } {
  return { courses: state.courses.map((c) => ({ courseId: c.courseId, sectionIds: [...c.sectionIds].sort() })), prefs: { ...state.prefs } };
}
