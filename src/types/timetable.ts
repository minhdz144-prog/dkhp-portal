/** Một buổi trên thời khóa biểu (dùng chung service ↔ component `WeekTimetable`). */
export type TimetableItem = {
  key: string;
  courseCode: string;
  title: string;
  /** dòng phụ: mã lớp · phòng */
  subtitle: string;
  dayOfWeek: number;
  startPeriod: number;
  endPeriod: number;
  weeks: number[];
  /** enrolled = đã đăng ký · planned = đang chọn · conflict = đang chọn nhưng trùng lịch */
  tone?: "enrolled" | "planned" | "conflict";
  /** lớp VỪA đăng ký thành công ở lần gửi gần nhất (T7.03) → viền nhấn + nhãn "Vừa đăng ký" */
  highlight?: boolean;
};
