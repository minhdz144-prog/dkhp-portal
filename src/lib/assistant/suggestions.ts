/**
 * 4 câu gợi ý TĨNH (red team #12: không tính theo dữ liệu — không tốn lệnh DB mỗi lần mở trang). Mỗi câu có kịch bản AI
 * giả (`backend/app/assistant/fake_scripts.py`, vitest đối chiếu) + câu trong bộ câu vàng P6.
 * SE4999-01 (Khóa luận tốt nghiệp) có trong dữ liệu mẫu và SV năm 3 chưa đủ tiên quyết → minh họa "vì sao".
 */
export const SUGGESTIONS = [
  "Mình còn thiếu bao nhiêu tín chỉ để tốt nghiệp?",
  "Đợt đăng ký đang mở tới khi nào?",
  "Vì sao mình chưa đăng ký được lớp SE4999-01?",
  "Cách xếp thời khóa biểu tự động?",
] as const;

/** Dòng trạng thái khi Trợ lý đang tra dữ liệu (vùng `role="status"` — đọc ≤ 1 lần mỗi pha). */
export const TOOL_PHASE_LABEL: Record<string, string> = {
  get_timetable: "Đang xem thời khóa biểu…",
  get_grades: "Đang xem kết quả học tập…",
  get_curriculum_progress: "Đang xem chương trình đào tạo…",
  get_registration_board: "Đang xem đợt đăng ký học phần…",
  explain_registration: "Đang kiểm tra điều kiện đăng ký…",
  search_news: "Đang tìm thông báo…",
  get_guide: "Đang xem hướng dẫn sử dụng…",
};
export const WRITING_LABEL = "Đang soạn câu trả lời…";

export const MAX_QUESTION_CHARS = 2000;
export const COUNTER_FROM = 1800;
