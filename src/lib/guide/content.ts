import type { Role } from "@/lib/roles";
import { GUIDE_ANCHOR } from "./links";

/**
 * NỘI DUNG CHỮ của hướng dẫn sử dụng (Giai đoạn 8). Mỗi chức năng = 1 video (quay tự động, `tests/guide/*.record.ts`)
 * + danh sách bước. `steps[].id` PHẢI trùng `rec.step(id)` trong kịch bản quay — vitest kiểm khớp với `timeline.json`.
 *
 * Quy ước chữ: ngắn, động từ đầu câu, nói điều người dùng THẤY; không nhắc chữ "demo"/tên cũ (vitest quét).
 * `pageHref` = trang DANH SÁCH (không có id) — trang cần đăng nhập thì proxy tự chuyển sang /dang-nhap?next=.
 */

export type GuideStep = { id: string; label: string; text: string };

export type GuideContent = {
  id: string;
  role: Role;
  title: string;
  summary: string;
  pageHref: string;
  /** Có bản quay khổ điện thoại (chỉ các chức năng sinh viên — người dùng chính trên điện thoại). */
  mobile: boolean;
  steps: GuideStep[];
};

export const ROLE_SECTIONS: { role: Role; anchor: string; title: string; intro: string }[] = [
  { role: "student", anchor: GUIDE_ANCHOR.student, title: "Sinh viên", intro: "Đăng nhập, đăng ký học phần, xem lịch học và theo dõi tiến độ tốt nghiệp." },
  { role: "lecturer", anchor: GUIDE_ANCHOR.lecturer, title: "Giảng viên", intro: "Xem lớp được phân công và nhập điểm." },
  { role: "admin", anchor: GUIDE_ANCHOR.admin, title: "Phòng Đào tạo", intro: "Mở đợt đăng ký và mở lớp học phần cho học kỳ." },
];

export const GUIDE_CONTENT: GuideContent[] = [
  {
    id: "dang-nhap",
    role: "student",
    title: "Đăng nhập",
    summary: "Dùng mã sinh viên (hoặc mã giảng viên) và mật khẩu Ntt.site được cấp.",
    pageHref: "/dang-nhap",
    mobile: true,
    steps: [
      { id: "mo-trang", label: "Mở trang Đăng nhập", text: "Bấm Đăng nhập ở góc trên của trang chủ." },
      { id: "nhap-ma", label: "Nhập mã", text: "Gõ mã sinh viên hoặc mã giảng viên vào ô đầu tiên." },
      { id: "nhap-mat-khau", label: "Nhập mật khẩu", text: "Gõ mật khẩu Ntt.site được cấp — không dùng mật khẩu cổng của trường." },
      { id: "vao-tong-quan", label: "Vào trang Tổng quan", text: "Bấm Đăng nhập. Trang Tổng quan hiện lịch đăng ký, buổi học hôm nay và lộ trình của bạn." },
    ],
  },
  {
    id: "dang-ky-hoc-phan",
    role: "student",
    title: "Đăng ký học phần",
    summary: "Chọn lớp, xem trước lỗi và thời khóa biểu ngay trên màn hình, rồi gửi một lần.",
    pageHref: "/sinh-vien/dang-ky-hoc-phan",
    mobile: true,
    steps: [
      { id: "xem-dot", label: "Xem đợt đăng ký", text: "Dải trên cùng cho biết đợt đang mở và còn bao lâu thì đóng." },
      { id: "chon-lop", label: "Chọn lớp", text: "Bấm Chọn ở lớp muốn học. Lớp trùng lịch, thiếu môn tiên quyết hay vượt tín chỉ được báo ngay, trước khi gửi." },
      { id: "xem-tkb", label: "Xem trước thời khóa biểu", text: "Lớp đang chọn hiện ngay trên thời khóa biểu xem trước, cạnh các lớp đã đăng ký." },
      { id: "gui", label: "Gửi đăng ký", text: "Bấm Đăng ký rồi xác nhận. Hệ thống kiểm tra lại từng lớp và báo kết quả từng lớp." },
      { id: "huy", label: "Hủy khi đổi ý", text: "Mở thẻ Đã đăng ký và bấm Hủy đăng ký — được hủy tới hạn hủy của đợt." },
    ],
  },
  {
    id: "xep-tkb-tu-dong",
    role: "student",
    title: "Xếp thời khóa biểu tự động",
    summary: "Để hệ thống tìm các cách xếp lớp không trùng lịch theo ngày bạn muốn nghỉ.",
    pageHref: "/sinh-vien/dang-ky-hoc-phan",
    mobile: true,
    steps: [
      { id: "mo-tab", label: "Mở thẻ Xếp tự động", text: "Hệ thống tìm sẵn các cách xếp không trùng lịch cho học phần trong kế hoạch học kỳ." },
      { id: "chon-ngay-trong", label: "Chọn ngày muốn trống", text: "Chọn thứ muốn nghỉ; các phương án được xếp lại. Không trống được ngày đó thì hệ thống nói rõ lý do." },
      { id: "xem-phuong-an", label: "So sánh phương án", text: "Mỗi phương án ghi số buổi, ngày trống và giờ chờ giữa các buổi." },
      { id: "ap-dung", label: "Áp dụng phương án", text: "Bấm Áp dụng: các lớp được đưa vào danh sách đang chọn. Kiểm tra lại rồi gửi đăng ký như thường lệ." },
    ],
  },
  {
    id: "hang-cho",
    role: "student",
    title: "Danh sách chờ",
    summary: "Lớp đã đầy vẫn có thể xếp hàng — có người hủy, chỗ được chuyển cho người đầu hàng.",
    pageHref: "/sinh-vien/dang-ky-hoc-phan",
    mobile: true,
    steps: [
      { id: "lop-day", label: "Gặp lớp đã đầy", text: "Lớp hết chỗ có nút Vào danh sách chờ thay cho nút Chọn." },
      { id: "vao-hang", label: "Vào danh sách chờ", text: "Bạn thấy vị trí của mình trong hàng. Khi có người hủy, chỗ được chuyển thẳng cho người đầu hàng và bạn nhận thông báo." },
      { id: "roi-hang", label: "Rời hàng khi không cần", text: "Bấm Rời danh sách chờ để nhường lượt cho người sau." },
    ],
  },
  {
    id: "thoi-khoa-bieu",
    role: "student",
    title: "Thời khóa biểu",
    summary: "Xem lịch học theo tuần và đưa lịch vào ứng dụng lịch trên điện thoại.",
    pageHref: "/sinh-vien/thoi-khoa-bieu",
    mobile: true,
    steps: [
      { id: "xem-tuan", label: "Xem lịch theo tuần", text: "Mỗi buổi ghi tiết, giờ và phòng học. Buổi mờ là tuần đó không học." },
      { id: "danh-sach", label: "Xem danh sách lớp", text: "Cuối trang là danh sách lớp đã đăng ký, kèm số tín chỉ và giảng viên." },
      { id: "tai-ics", label: "Thêm vào lịch", text: "Bấm Thêm vào lịch (.ics) để đưa lịch học vào Google Calendar, Outlook hoặc lịch điện thoại." },
    ],
  },
  {
    id: "ket-qua-lo-trinh",
    role: "student",
    title: "Kết quả học tập và lộ trình",
    summary: "Xem điểm, điểm trung bình và dự kiến học kỳ tốt nghiệp.",
    pageHref: "/sinh-vien/ket-qua",
    mobile: true,
    steps: [
      { id: "xem-diem", label: "Xem điểm", text: "Bảng điểm theo từng học kỳ, điểm trung bình tích lũy hệ 4 và xếp loại." },
      { id: "ban-do", label: "Mở bản đồ chương trình", text: "Mỗi học phần là một ga trên tuyến. Đường đỏ cam là chuỗi môn không được học trễ." },
      { id: "neu-tre", label: "Thử học trễ một kỳ", text: "Bấm một môn rồi bấm Nếu học trễ 1 kỳ? để xem ngày tốt nghiệp có bị lùi không." },
    ],
  },
  {
    id: "nop-nguyen-vong",
    role: "student",
    title: "Nộp nguyện vọng",
    summary: "Xếp học phần theo thứ tự ưu tiên và chọn lớp chấp nhận — bốc thăm công khai, ai cũng tự kiểm được.",
    pageHref: "/sinh-vien/nguyen-vong",
    mobile: true,
    steps: [
      { id: "them", label: "Thêm học phần", text: "Bấm Thêm ở học phần muốn học — học phần thêm trước được ưu tiên trước." },
      { id: "xep-thu-tu", label: "Xếp thứ tự ưu tiên", text: "Dùng mũi tên lên, xuống để đổi thứ tự; học phần ở trên được xét trước." },
      { id: "chon-lop", label: "Chọn lớp và sở thích", text: "Đánh dấu lớp chấp nhận (không chọn = lớp nào cũng được) và sở thích lịch học." },
      { id: "luu", label: "Lưu nguyện vọng", text: "Bấm Lưu nguyện vọng: bạn nhận mã biên nhận và xem trước nếu bạn bốc thăm lượt đầu." },
      { id: "tai-bien-nhan", label: "Tải biên nhận", text: "Bấm Tải biên nhận (.json) và giữ lại — khi có kết quả, dùng tệp này để tự kiểm tra bốc thăm." },
    ],
  },
  {
    id: "nhap-diem",
    role: "lecturer",
    title: "Nhập điểm",
    summary: "Nhập điểm thành phần cho lớp được phân công; điểm tổng kết tự tính.",
    pageHref: "/giang-vien/lop-hoc-phan",
    mobile: false,
    steps: [
      { id: "chon-lop", label: "Chọn lớp", text: "Mở một lớp trong danh sách lớp được phân công." },
      { id: "nhap", label: "Nhập điểm thành phần", text: "Điểm tổng kết và điểm chữ được tính ngay khi gõ; dùng được cả dấu phẩy (8,5)." },
      { id: "luu", label: "Lưu điểm", text: "Bấm Lưu điểm. Khóa điểm chỉ bấm khi đã chốt — khóa rồi thì không sửa được nữa." },
    ],
  },
  {
    id: "mo-dot-dang-ky",
    role: "admin",
    title: "Mở đợt đăng ký",
    summary: "Đặt thời gian mở, đóng, hạn hủy và đối tượng được đăng ký.",
    pageHref: "/quan-tri/dot-dang-ky",
    mobile: false,
    steps: [
      { id: "tao", label: "Tạo đợt", text: "Bấm Tạo đợt đăng ký, chọn học kỳ và đặt tên đợt." },
      { id: "thoi-gian", label: "Đặt thời gian và đối tượng", text: "Nhập giờ mở, giờ đóng và hạn hủy (giờ Việt Nam); chọn khóa hoặc ngành nếu chỉ mở cho một nhóm." },
      { id: "luu", label: "Lưu và kiểm tra", text: "Đợt mới hiện trong bảng với trạng thái Sắp mở; tới giờ mở, sinh viên đăng ký được ngay." },
    ],
  },
  {
    id: "lop-hoc-phan",
    role: "admin",
    title: "Mở lớp học phần",
    summary: "Mở lớp, phân công giảng viên, xếp lịch — hệ thống chặn trùng phòng và trùng giờ giảng viên.",
    pageHref: "/quan-tri/lop-hoc-phan",
    mobile: false,
    steps: [
      { id: "mo-hop-thoai", label: "Mở lớp mới", text: "Bấm Mở lớp học phần và chọn học phần; mã lớp được gợi ý sẵn." },
      { id: "xep-lich", label: "Phân công và xếp lịch", text: "Chọn giảng viên, sĩ số và buổi học: thứ, tiết, phòng, tuần học." },
      { id: "bao-trung", label: "Hệ thống báo trùng", text: "Trùng phòng hoặc trùng giờ của giảng viên thì không lưu được, kèm tên lớp bị trùng." },
      { id: "luu", label: "Sửa và lưu", text: "Đổi phòng hoặc giờ rồi lưu lại; lớp mới hiện trong danh sách lớp học phần." },
    ],
  },
  {
    id: "phan-bo-nguyen-vong",
    role: "admin",
    title: "Phân bổ nguyện vọng",
    summary: "Chạy thử, chốt danh sách, bốc thăm và xếp lớp theo nguyện vọng, ghi kết quả rồi kiểm toán.",
    pageHref: "/quan-tri/dot-nguyen-vong",
    mobile: false,
    steps: [
      { id: "chay-thu", label: "Chạy thử", text: "Chạy thử vài lần để thấy học phần nào thiếu chỗ — mở thêm lớp trước khi chốt." },
      { id: "chot", label: "Chốt danh sách", text: "Sau giờ đóng, bấm Chốt danh sách: nguyện vọng không sửa được nữa, dấu vân tay danh sách được công bố." },
      { id: "phan-bo", label: "Phân bổ chính thức", text: "Bấm Phân bổ chính thức: hệ thống bốc thăm thứ tự và giữ chỗ ngay cho mọi lớp được chia." },
      { id: "ghi", label: "Ghi kết quả", text: "Bấm Ghi kết quả và theo dõi tiến độ; tạm dừng rồi ghi tiếp được bất cứ lúc nào." },
      { id: "kiem-toan", label: "Kiểm toán", text: "Bấm Kiểm toán: 6 bước tính lại từ đầu đều phải khớp; tải CSV kết quả cho từng sinh viên." },
    ],
  },
];
