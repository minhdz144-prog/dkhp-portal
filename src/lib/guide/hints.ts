import type { HintScreen } from "./hints-storage";

/**
 * GỢI Ý LẦN ĐẦU (T8.04) — chữ + phần tử đích (`data-guide="<target>"` gắn trên phần tử CÓ SẴN, không đổi hành vi).
 * vitest kiểm: mỗi `target` có `data-guide` tương ứng trong mã nguồn; `videoId` là chức năng có thật trên /huong-dan;
 * không chữ cấm. Đích không có / đang ẩn (vd. TKB chưa có lớp, điểm đã khóa) → bỏ bước đó.
 */
export type HintStep = {
  target: string;
  title: string;
  text: string;
  videoId?: string;
  /** Chỉ hiện bước khi có phần tử đích KHÔNG bị vô hiệu (vd. đợt đóng → mọi nút Chọn khóa; điểm đã khóa). */
  enabledOnly?: boolean;
};

export const HINT_SETS: Record<HintScreen, HintStep[]> = {
  "dang-ky-hoc-phan": [
    {
      target: "dang-ky.loc",
      title: "Tìm lớp nhanh",
      text: "Gõ mã hoặc tên học phần, hoặc lọc lớp còn chỗ, học phần trong kế hoạch, theo thứ trong tuần.",
      videoId: "dang-ky-hoc-phan",
    },
    {
      target: "dang-ky.chon",
      enabledOnly: true,
      title: "Chọn lớp",
      text: "Bấm Chọn ở lớp muốn học. Trùng lịch, thiếu tiên quyết hay vượt tín chỉ được báo ngay trên thẻ lớp — trước khi gửi.",
      videoId: "dang-ky-hoc-phan",
    },
    {
      target: "dang-ky.gui",
      title: "Gửi một lần",
      text: "Lớp đang chọn hiện trên thời khóa biểu xem trước. Chọn xong thì bấm Đăng ký — hệ thống kiểm tra lại và báo kết quả từng lớp.",
      videoId: "dang-ky-hoc-phan",
    },
  ],
  "thoi-khoa-bieu": [
    {
      target: "tkb.lich",
      title: "Lịch học theo tuần",
      text: "Mỗi buổi ghi tiết, giờ và phòng; buổi mờ là tuần đó không học. Trên điện thoại, lịch xếp theo ngày, hôm nay lên đầu.",
      videoId: "thoi-khoa-bieu",
    },
    {
      target: "tkb.ics",
      title: "Đưa vào lịch điện thoại",
      text: "Tải tệp .ics để thêm lịch học vào Google Calendar, Outlook hoặc lịch trên điện thoại.",
      videoId: "thoi-khoa-bieu",
    },
  ],
  "nhap-diem": [
    {
      target: "nhap-diem.o",
      enabledOnly: true,
      title: "Nhập điểm thành phần",
      text: "Điểm tổng kết và điểm chữ được tính ngay khi gõ; dùng được cả dấu phẩy (8,5).",
      videoId: "nhap-diem",
    },
    {
      target: "nhap-diem.luu",
      title: "Lưu trước, khóa sau",
      text: "Lưu điểm để ghi lại (vẫn sửa được). Khóa điểm chỉ bấm khi đã chốt — khóa rồi thì không sửa được nữa.",
      videoId: "nhap-diem",
    },
  ],
  "dot-dang-ky": [
    {
      target: "dot.tao",
      title: "Tạo đợt đăng ký",
      text: "Chọn học kỳ, đặt giờ mở, giờ đóng và hạn hủy (giờ Việt Nam); có thể chỉ mở cho một khóa hoặc ngành.",
      videoId: "mo-dot-dang-ky",
    },
    {
      target: "dot.trang-thai",
      title: "Theo dõi trạng thái",
      text: "Đợt chuyển Sắp mở → Đang mở → Đã đóng theo giờ thật; sinh viên chỉ đăng ký được khi đợt Đang mở.",
      videoId: "mo-dot-dang-ky",
    },
  ],
};

/**
 * Chờ `check()` trả về giá trị khác null: kiểm ngay, rồi kiểm lại mỗi khi `subscribe` báo có thay đổi (trình duyệt:
 * MutationObserver — nội dung trang stream sau <Suspense>). Quá `timeoutMs` hoặc `signal` hủy → null (gỡ theo dõi ngay).
 * Hàm thuần (không DOM) → unit test được.
 */
export function waitForValue<T>(
  check: () => T | null,
  subscribe: (onChange: () => void) => () => void,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T | null> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(null);
    const now = check();
    if (now !== null) return resolve(now);
    let done = false;
    let unsubscribe: () => void = () => {};
    const timer: { id?: ReturnType<typeof setTimeout> } = {}; // (đối tượng: finish có thể chạy trước khi đặt hẹn giờ)
    const finish = (value: T | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer.id);
      unsubscribe();
      resolve(value);
    };
    unsubscribe = subscribe(() => {
      const value = check();
      if (value !== null) finish(value);
    });
    if (done) return unsubscribe(); // báo thay đổi ngay trong lúc đăng ký
    timer.id = setTimeout(() => finish(null), timeoutMs);
    signal?.addEventListener("abort", () => finish(null), { once: true });
  });
}
