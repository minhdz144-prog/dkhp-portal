"use client";

/**
 * MỘT vùng `role="status"` có sẵn từ lúc tải (trình đọc màn hình chỉ đọc vùng live đã tồn tại TRƯỚC khi nội dung đổi):
 * báo pha ("Đang xem thời khóa biểu…") ≤ 1 lần mỗi pha, xong đọc câu trả lời 1 lần (dài → câu ngắn).
 * Ẩn khỏi mắt — người nhìn thấy pha ngay trong bong bóng trả lời.
 */
export function StatusRegion({ text }: { text: string }) {
  return (
    <div role="status" aria-label="Trạng thái Trợ lý AI" className="sr-only" data-assistant-status>
      {text}
    </div>
  );
}
