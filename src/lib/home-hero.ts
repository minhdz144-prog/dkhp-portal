/**
 * Slide đầu trang chủ (24/11 — Minh chọn, kiểu EduTalk): 5 ảnh của Trường ĐH Nguyễn Tất Thành (ntt.edu.vn), mỗi slide
 * 1 tiêu đề lớn + 1 câu + 1 nút PHỤ (nút chính duy nhất của trang chủ vẫn là "Đăng nhập để đăng ký" ở thẻ Lịch đăng ký).
 *
 * Ảnh: `public/images/trang-chu/` — thu về rộng 1920px, nén JPEG, bỏ metadata; đã CẮT dải logo/website/điện thoại in sẵn
 * ở mép dưới (`tro-ly`, `thong-bao`) và logo góc trái trên (`chuong-trinh`). Nguồn gốc ghi ở `docs/TASKS.md`.
 * `position` = `object-position` (giữ người trong khung khi cắt theo khổ màn hình).
 * Canh bởi `tests/unit/home-hero.test.ts` (dữ liệu) + `tests/e2e/home-hero.spec.ts` (hành vi).
 */
export type HeroSlide = {
  id: string;
  title: string;
  text: string;
  cta: { label: string; href: string };
  image: string;
  position: string;
};

/** Khoảng tự chuyển — đủ đọc câu phụ; tự chuyển luôn dừng được (nút Tạm dừng, WCAG 2.2.2). */
export const HERO_INTERVAL_MS = 6000;

export const HERO_SLIDES: readonly HeroSlide[] = [
  {
    id: "dang-ky",
    title: "Đăng ký học phần tại NTTU",
    text: "Chọn lớp, xem trước thời khóa biểu và biết ngay lớp nào trùng lịch, thiếu tiên quyết — trước khi gửi.",
    cta: { label: "Xem cách đăng ký", href: "/huong-dan#dang-ky-hoc-phan" },
    image: "/images/trang-chu/dang-ky.jpg",
    position: "50% 35%",
  },
  {
    id: "chuong-trinh",
    title: "Tra cứu chương trình đào tạo",
    text: "Bản đồ học phần theo học kỳ: tín chỉ, môn tiên quyết, môn nào mở khóa môn nào.",
    cta: { label: "Xem chương trình đào tạo", href: "/chuong-trinh-dao-tao" },
    image: "/images/trang-chu/chuong-trinh.jpg",
    position: "50% 40%",
  },
  {
    id: "xep-lich",
    title: "Xếp thời khóa biểu tự động",
    text: "Chọn học phần, ngày muốn trống, tránh buổi tối — hệ thống đề xuất phương án không trùng lịch.",
    cta: { label: "Xem cách xếp lịch", href: "/huong-dan#xep-tkb-tu-dong" },
    image: "/images/trang-chu/xep-lich.jpg",
    position: "70% 50%",
  },
  {
    id: "tro-ly",
    title: "Hỏi Trợ lý AI về học vụ",
    text: "Còn thiếu bao nhiêu tín chỉ, vì sao lớp chưa đăng ký được — hỏi bằng tiếng Việt, trả lời từ dữ liệu của bạn.",
    cta: { label: "Đăng nhập để hỏi", href: "/sinh-vien/tro-ly" },
    image: "/images/trang-chu/tro-ly.jpg",
    position: "55% 30%",
  },
  {
    id: "thong-bao",
    title: "Thông báo của Phòng Đào tạo",
    text: "Lịch học, học phí, tốt nghiệp — tin của Phòng Quản lý Đào tạo, chia theo chuyên mục.",
    cta: { label: "Đọc thông báo mới", href: "/thong-bao" },
    image: "/images/trang-chu/thong-bao.jpg",
    position: "50% 30%",
  },
];
