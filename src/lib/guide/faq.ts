/**
 * CÂU HỎI THƯỜNG GẶP trên `/huong-dan` (T8.02). Văn bản thường (không HTML), mỗi phần tử `a` là 1 đoạn.
 *
 * ⚠ RT12: chân trang có liên hệ THẬT của trường → câu trả lời KHÔNG được đẩy người đọc tới Phòng Đào tạo của trường
 * về tài khoản Ntt.site (tài khoản do Ntt.site cấp, tách biệt). vitest `guide.test.ts` quét chữ cấm + câu tuyên bố.
 */
export type GuideFaqItem = { id: string; q: string; a: string[] };

export const GUIDE_FAQ: GuideFaqItem[] = [
  {
    id: "trung-lich",
    q: "Lớp tôi chọn bị trùng lịch thì sao?",
    a: [
      "Màn hình đăng ký báo Trùng lịch ngay khi bạn chọn, trước khi gửi. Chọn lớp khác của cùng học phần, hoặc bỏ lớp đang trùng rồi chọn lại.",
      "Lúc gửi, hệ thống kiểm tra lại mọi điều kiện nên không thể đăng ký hai lớp trùng giờ.",
    ],
  },
  {
    id: "hang-cho",
    q: "Lớp đã đầy thì danh sách chờ hoạt động thế nào?",
    a: [
      "Lớp hết chỗ có nút Vào danh sách chờ (chỉ khi bạn đạt mọi điều kiện khác). Mỗi học phần chờ được một lớp.",
      "Khi có người hủy, chỗ được chuyển thẳng cho người đầu hàng — không ai chen ngang được — và bạn nhận thông báo khi được xếp vào lớp.",
    ],
  },
  {
    id: "quen-mat-khau",
    q: "Tôi quên mật khẩu thì làm sao?",
    a: [
      "Nếu trang đăng nhập có liên kết Quên mật khẩu: bấm vào đó, nhập mã đăng nhập, rồi nhập mã 8 số gửi tới email trường cấp của bạn (hết hạn sau 10 phút) để tự đặt mật khẩu mới.",
      "Không có liên kết đó, không nhận được mã, hoặc tài khoản chưa có email: hãy báo người đã cấp tài khoản Ntt.site cho bạn. Người quản trị Ntt.site đặt lại được và đưa bạn mật khẩu tạm (chỉ hiện một lần, phải đổi ngay khi vào lần đầu).",
      "Nhập sai mật khẩu 5 lần liên tiếp thì tài khoản tạm khóa 15 phút để chống dò mật khẩu.",
    ],
  },
  {
    id: "tai-khoan",
    q: "Tài khoản Ntt.site do ai cấp? Có dùng chung với cổng của trường không?",
    a: [
      "Tài khoản do Ntt.site cấp, tách biệt với tài khoản trên các cổng của trường. Không dùng mật khẩu cổng của trường để đăng nhập ở đây, và đừng nhập mật khẩu đó vào Ntt.site.",
    ],
  },
  {
    id: "cong-chinh-thuc",
    q: "Ntt.site có phải cổng chính thức của trường không?",
    a: [
      "Không. Ntt.site là cổng độc lập, không phải trang chính thức của Trường ĐH Nguyễn Tất Thành. Thông báo lấy từ cổng của trường đều ghi nguồn và liên kết bài gốc; thông tin chính thức xem tại trang của trường.",
    ],
  },
  {
    id: "video",
    q: "Video hướng dẫn có giống màn hình tôi thấy không?",
    a: [
      "Video được quay tự động trên chính Ntt.site bằng dữ liệu mẫu, nên tên lớp, ngày giờ có thể khác học kỳ của bạn; các bước bấm thì giống hệt.",
    ],
  },
];
