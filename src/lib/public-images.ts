import type { FieldGroupId } from "@/lib/fields-of-study";
import type { NewsCategorySlug } from "@/lib/news-categories";

/**
 * DANH MỤC ẢNH TRANG CÔNG KHAI (Gđ 16 — ADR G16-1…3) — NGUỒN SỰ THẬT DUY NHẤT cho: tệp ảnh, mô tả, nguồn gốc và ánh xạ
 * chuyên mục / khối ngành / khoa / trang → ảnh. Dữ liệu thuần (không import phía máy chủ) → dùng được ở mọi nơi.
 *
 * - Ảnh khuôn viên, hoạt động thuộc Trường ĐH Nguyễn Tất Thành (ntt.edu.vn + website các khoa), dùng cho mục đích học
 *   thuật (khóa luận) với sự đồng ý của GVHD (01/12/2026); GHI NGUỒN ở chân trang + `/gioi-thieu#nguon-anh` (dựng TỪ danh
 *   mục này). KHÔNG logo trường, không ảnh có chữ in sẵn, không bệnh nhân/trẻ em, không cận mặt 1 người (plan Ràng buộc 4).
 * - Tệp tạo lại được: `npm run images:build` đọc danh mục → tải `sourceUrl` → `sharp` (xoay theo EXIF, `crop` cắt dải
 *   logo/website in sẵn, thu nhỏ, JPEG mozjpeg, bỏ metadata) → `public/<file>`. Ảnh slide 24/11 (`kind: "slide"`) giữ tệp cũ.
 * - `alt` = mô tả nội dung ảnh (hiện ở mục Nguồn ảnh). Ở dải đầu trang / thẻ, ảnh là TRANG TRÍ → render `alt=""`.
 * - `position` = `object-position` (giữ người trong khung khi cắt theo khổ).
 * Canh bởi `tests/unit/public-images.test.ts` (dữ liệu, tệp) + `tests/e2e/public-images.spec.ts` (ảnh hiển thị ⊂ danh mục).
 */
export type PublicImageKind = "trang" | "chuyen-muc" | "khoi-nganh" | "khoa" | "slide";

export type PublicImage = {
  file: `/images/${string}.jpg`;
  alt: string;
  /** URL tệp ảnh GỐC (đã bỏ hậu tố -WxH của WordPress). */
  sourceUrl: string;
  /** Trang có ảnh đó (người đọc mở để kiểm nguồn). */
  sourcePage: string;
  position: `${number}% ${number}%`;
  kind: PublicImageKind;
  /** Vùng giữ lại (px trên ảnh gốc) — cắt dải logo/website/điện thoại in sẵn ở mép ảnh. */
  crop?: { left: number; top: number; width: number; height: number };
};

const NTT = "https://ntt.edu.vn";
const KHONG_GIAN = `${NTT}/khong-gian-hoc-tap-nhin-la-me-o-truong-dh-nguyen-tat-thanh/`;
const TIEN_ICH = `${NTT}/tien-ich/`;
const UP = `${NTT}/wp-content/uploads`;

export const PUBLIC_IMAGES = {
  // ── Slide trang chủ (24/11 — tệp có sẵn, chỉ ghi nguồn) ────────────────────────────────────────────────────────────
  "slide-dang-ky": {
    file: "/images/trang-chu/dang-ky.jpg",
    alt: "Hai sinh viên xem máy tính bảng ở thư viện",
    sourceUrl: `${UP}/2025/03/A7400165-copy2.jpg`,
    sourcePage: `${NTT}/`,
    position: "50% 35%",
    kind: "slide",
  },
  "slide-chuong-trinh": {
    file: "/images/trang-chu/chuong-trinh.jpg",
    alt: "Tiết học Vật lý Y khoa trong phòng học hiện đại",
    sourceUrl: `${UP}/2026/04/Cung-NTTU-trai-nghiem-tiet-hoc-Vat-ly-Y-khoa-voi-khong-gian-hoc-tap-hien-dai-va-nhieu-diem-cong-thu-vi-cho-tuong-lai-nghe-nghiep-1.jpg`,
    sourcePage: `${NTT}/`,
    position: "50% 40%",
    kind: "slide",
  },
  "slide-xep-lich": {
    file: "/images/trang-chu/xep-lich.jpg",
    alt: "Sinh viên học tập tại thư viện cơ sở quận 12",
    sourceUrl: `${UP}/2021/07/thuvienQ12-18-1-1.jpg`,
    sourcePage: `${NTT}/`,
    position: "70% 50%",
    kind: "slide",
  },
  "slide-tro-ly": {
    file: "/images/trang-chu/tro-ly.jpg",
    alt: "Sinh viên thực hành trong phòng máy tính",
    sourceUrl: `${UP}/2025/08/A7402536-copy.jpg`,
    sourcePage: `${NTT}/`,
    position: "55% 30%",
    kind: "slide",
  },
  "slide-thong-bao": {
    file: "/images/trang-chu/thong-bao.jpg",
    alt: "Sinh viên đọc sách ở thư viện",
    sourceUrl: `${UP}/2026/07/741296537_1032245682923218_606252047035745144_n.jpg`,
    sourcePage: `${NTT}/`,
    position: "50% 30%",
    kind: "slide",
  },

  // ── Dải đầu trang ────────────────────────────────────────────────────────────────────────────────────────────────
  "trang-ctdt": {
    file: "/images/trang/ctdt.jpg",
    alt: "Giảng viên và sinh viên trong một buổi học trên lớp",
    sourceUrl: `${UP}/2023/08/4.jpg`,
    sourcePage: KHONG_GIAN,
    position: "50% 50%",
    kind: "trang",
  },
  "trang-khoa-vien": {
    file: "/images/trang/khoa-vien.jpg",
    alt: "Khuôn viên Trường ĐH Nguyễn Tất Thành nhìn từ trên cao",
    sourceUrl: `${UP}/2025/10/Fly_15.10.2025-12-scaled.jpg`,
    sourcePage: `${NTT}/gioi-thieu-chung/`,
    position: "50% 50%",
    kind: "trang",
    crop: { left: 0, top: 560, width: 2560, height: 1145 },
  },
  "trang-van-ban": {
    file: "/images/trang/van-ban.jpg",
    alt: "Không gian đọc sách của thư viện cơ sở quận 4",
    sourceUrl: `${UP}/2022/02/NTTU_thu-vien-quan-4-5-1-scaled.jpg`,
    sourcePage: TIEN_ICH,
    position: "50% 50%",
    kind: "trang",
    crop: { left: 0, top: 0, width: 2560, height: 1200 },
  },

  // ── Chuyên mục thông báo (dải đầu trang chuyên mục + tin nổi bật + bìa bài) ───────────────────────────────────────
  "cm-dao-tao": {
    file: "/images/chuyen-muc/dao-tao.jpg",
    alt: "Giảng đường đông sinh viên trong một buổi học",
    sourceUrl: "https://cntt.ntt.edu.vn/wp-content/uploads/2026/10/NTTU-50-scaled-1.jpg",
    sourcePage: "https://cntt.ntt.edu.vn/",
    position: "50% 50%",
    kind: "chuyen-muc",
    crop: { left: 0, top: 0, width: 2560, height: 1500 },
  },
  "cm-lich-hoc-lich-thi": {
    file: "/images/chuyen-muc/lich-hoc-lich-thi.jpg",
    alt: "Phòng máy tính nhiều dãy bàn ở thư viện cơ sở quận 4",
    sourceUrl: `${UP}/2022/02/NTTU_thu-vien-quan-4-6-1-scaled.jpg`,
    sourcePage: TIEN_ICH,
    position: "50% 50%",
    kind: "chuyen-muc",
    crop: { left: 0, top: 0, width: 2560, height: 1280 },
  },
  "cm-tan-sinh-vien": {
    file: "/images/chuyen-muc/tan-sinh-vien.jpg",
    alt: "Sinh viên đi bộ tới tòa nhà kính của trường",
    sourceUrl: "https://kientrucdesign.ntt.edu.vn/wp-content/uploads/2021/08/Trung-tam-phat-trien-CNC-1-scaled.jpg",
    sourcePage: "https://kientrucdesign.ntt.edu.vn/",
    position: "50% 50%",
    kind: "chuyen-muc",
    crop: { left: 0, top: 700, width: 2560, height: 1007 },
  },
  "cm-hoc-phi": {
    file: "/images/chuyen-muc/hoc-phi.jpg",
    alt: "Khu tự học có máy tính ở thư viện cơ sở quận 4",
    sourceUrl: `${UP}/2022/02/NTTU_thu-vien-quan-4-4-1-scaled.jpg`,
    sourcePage: TIEN_ICH,
    position: "50% 50%",
    kind: "chuyen-muc",
    crop: { left: 0, top: 0, width: 2560, height: 1280 },
  },
  "cm-hoc-vu": {
    file: "/images/chuyen-muc/hoc-vu.jpg",
    alt: "Giảng viên hướng dẫn sinh viên thực hành với cánh tay robot",
    sourceUrl: `${UP}/2024/07/Doi-ngu-giang-vien-NTT-gom-cac-chuyen-gia-tien-si-thac-si-giau-kinh-nghiem-gan-ket-chat-che-giua-ly-thuyet-va-thuc-tien-scaled.jpg`,
    sourcePage: KHONG_GIAN,
    position: "50% 50%",
    kind: "chuyen-muc",
  },
  // Review Gđ 16 #1: ảnh lễ tốt nghiệp (ttst DSC08246) có huy hiệu trường ở phông nền + bìa bằng + khăn "NTTU" → bỏ (ràng buộc
  // "không logo trường"); ảnh lễ tốt nghiệp nào của trường cũng đầy huy hiệu → dùng ảnh sinh viên reo mừng
  "cm-tot-nghiep": {
    file: "/images/chuyen-muc/tot-nghiep.jpg",
    alt: "Sinh viên reo mừng trong một sự kiện của khoa",
    sourceUrl: "https://ky.ntt.edu.vn/wp-content/uploads/2024/04/youthumb_pj1Hn4M1Sts_maxres.jpg",
    sourcePage: "https://ky.ntt.edu.vn/",
    position: "50% 40%",
    kind: "chuyen-muc",
    crop: { left: 0, top: 100, width: 1280, height: 620 },
  },
  "cm-cong-tac-sinh-vien": {
    file: "/images/chuyen-muc/cong-tac-sinh-vien.jpg",
    alt: "Sinh viên ngồi trò chuyện ở căng tin cơ sở quận 4",
    sourceUrl: `${UP}/2022/02/NTTU_can-tin-quan-4-1.jpg`,
    sourcePage: TIEN_ICH,
    position: "50% 50%",
    kind: "chuyen-muc",
  },

  // ── Khối ngành (trang CTĐT) ──────────────────────────────────────────────────────────────────────────────────────
  "kn-kinh-doanh": {
    file: "/images/khoi-nganh/kinh-doanh.jpg",
    alt: "Nhóm sinh viên trình bày ý tưởng khởi nghiệp trước ban giám khảo",
    sourceUrl: `${UP}/2026/11/NTTU-55-20.jpg`,
    sourcePage: `${NTT}/sinh-vien-nttu-dua-y-tuong-khoi-nghiep-den-gan-thi-truong-so/`,
    position: "50% 50%",
    kind: "khoi-nganh",
    crop: { left: 0, top: 0, width: 1920, height: 1130 },
  },
  "kn-cntt": {
    file: "/images/khoi-nganh/cntt.jpg",
    alt: "Lớp học tích hợp thực hành trong phòng máy khoa học dữ liệu",
    sourceUrl: `${UP}/2024/07/Mo-hinh-lop-hoc-tich-hop-thuc-hanh-tai-NTTU-giup-sinh-vien-rut-ngan-khoang-cach-giua-ly-thuyet-va-thuc-te-1-scaled.jpg`,
    sourcePage: KHONG_GIAN,
    position: "50% 50%",
    kind: "khoi-nganh",
  },
  "kn-ky-thuat": {
    file: "/images/khoi-nganh/ky-thuat.jpg",
    alt: "Sinh viên thực hành kiểm tra động cơ ô tô",
    sourceUrl: `${UP}/2024/07/Sinh-vien-Truong-DH-Nguyen-Tat-Thanh-thuc-hanh-nghe-nghiep-trong-moi-truong-hien-dai-gan-voi-thuc-te-3-scaled.jpg`,
    sourcePage: KHONG_GIAN,
    position: "50% 50%",
    kind: "khoi-nganh",
  },
  "kn-suc-khoe": {
    file: "/images/khoi-nganh/suc-khoe.jpg",
    alt: "Sinh viên quan sát mẫu dưới kính hiển vi trong phòng thí nghiệm",
    sourceUrl: `${UP}/2025/06/CNSH-51-scaled.jpg`,
    sourcePage: KHONG_GIAN,
    position: "50% 50%",
    kind: "khoi-nganh",
    crop: { left: 300, top: 0, width: 2260, height: 1707 },
  },
  "kn-nghe-thuat": {
    file: "/images/khoi-nganh/nghe-thuat.jpg",
    alt: "Lớp thanh nhạc bên đàn piano",
    sourceUrl: `${UP}/2023/08/16.jpg`,
    sourcePage: KHONG_GIAN,
    position: "50% 50%",
    kind: "khoi-nganh",
  },
  "kn-xa-hoi": {
    file: "/images/khoi-nganh/xa-hoi.jpg",
    alt: "Hai sinh viên truyền thông đeo tai nghe trong phòng thu",
    sourceUrl:
      "https://ttst.ntt.edu.vn/wp-content/uploads/2026/08/1787026159216_1677196545700570277_g7374065252805101238_07aacb018fb099822326a420bd09b683.jpg",
    sourcePage: "https://ttst.ntt.edu.vn/",
    position: "50% 50%",
    kind: "khoi-nganh",
  },
  "kn-du-lich": {
    file: "/images/khoi-nganh/du-lich.jpg",
    alt: "Sinh viên ngành nhà hàng – khách sạn trong trang phục đầu bếp",
    sourceUrl: `${UP}/2023/08/8.jpg`,
    sourcePage: KHONG_GIAN,
    position: "50% 50%",
    kind: "khoi-nganh",
  },

  // ── Khoa / viện / trung tâm (trang Khoa/Viện) ────────────────────────────────────────────────────────────────────
  "khoa-am-nhac-dien-anh": {
    file: "/images/khoa/khoa-am-nhac-dien-anh.jpg",
    alt: "Sinh viên biểu diễn trên sân khấu",
    sourceUrl: "https://an.ntt.edu.vn/wp-content/uploads/2024/05/NTTU-134-scaled.jpg",
    sourcePage: "https://an.ntt.edu.vn/",
    position: "50% 50%",
    kind: "khoa",
    crop: { left: 260, top: 240, width: 2300, height: 1010 },
  },
  "khoa-cong-nghe-thong-tin": {
    file: "/images/khoa/khoa-cong-nghe-thong-tin.jpg",
    alt: "Sinh viên công nghệ thông tin làm việc nhóm bên máy tính xách tay",
    sourceUrl: "https://cntt.ntt.edu.vn/wp-content/uploads/2025/04/2025-04-23_135148.jpg",
    sourcePage: "https://cntt.ntt.edu.vn/",
    position: "50% 50%",
    kind: "khoa",
  },
  "khoa-du-lich": {
    file: "/images/khoa/khoa-du-lich.jpg",
    alt: "Sinh viên thực hành nghiệp vụ quầy bar và lễ tân",
    sourceUrl: "https://dlvnh.ntt.edu.vn/wp-content/uploads/2024/03/z5263502871834_cffdfc6a568ff036dcc40107e5b13190.jpg",
    sourcePage: "https://dlvnh.ntt.edu.vn/",
    position: "50% 50%",
    kind: "khoa",
    crop: { left: 0, top: 0, width: 2560, height: 1560 },
  },
  "khoa-duoc": {
    file: "/images/khoa/khoa-duoc.jpg",
    alt: "Giảng viên hướng dẫn sinh viên dược bên máy sắc ký",
    sourceUrl: "https://kd.ntt.edu.vn/wp-content/uploads/2021/07/GioiThieuKhoaDuoc.jpg",
    sourcePage: "https://kd.ntt.edu.vn/",
    position: "60% 50%",
    kind: "khoa",
  },
  "khoa-khoa-hoc-ung-dung-va-cong-nghe": {
    file: "/images/khoa/khoa-khoa-hoc-ung-dung-va-cong-nghe.jpg",
    alt: "Sinh viên công nghệ thực phẩm thực hành chế biến",
    sourceUrl: "https://fast.ntt.edu.vn/wp-content/uploads/2025/05/QTKDTP.jpg",
    sourcePage: "https://fast.ntt.edu.vn/",
    position: "50% 40%",
    kind: "khoa",
  },
  "khoa-kien-truc-noi-that-my-thuat-ung-dung": {
    file: "/images/khoa/khoa-kien-truc-noi-that-my-thuat-ung-dung.jpg",
    alt: "Sinh viên mỹ thuật vẽ tranh bên giá vẽ",
    sourceUrl: "https://kientrucdesign.ntt.edu.vn/wp-content/uploads/2021/09/f41bf091a4e18f2312495cc0e975d9f7_L-2.jpg",
    sourcePage: "https://kientrucdesign.ntt.edu.vn/",
    position: "50% 50%",
    kind: "khoa",
    crop: { left: 0, top: 0, width: 800, height: 480 },
  },
  "khoa-ky-thuat-cong-nghe": {
    file: "/images/khoa/khoa-ky-thuat-cong-nghe.jpg",
    alt: "Sinh viên đấu nối tủ điện trong xưởng thực hành",
    sourceUrl: `${UP}/2024/07/A7403024-copy-scaled.jpg`,
    sourcePage: KHONG_GIAN,
    position: "50% 50%",
    kind: "khoa",
    crop: { left: 0, top: 0, width: 2560, height: 1520 },
  },
  "khoa-ky-thuat-xay-dung": {
    file: "/images/khoa/khoa-ky-thuat-xay-dung.jpg",
    alt: "Sinh viên xây dựng mặc áo phản quang tham quan công trường",
    sourceUrl: "https://ce.ntt.edu.vn/wp-content/uploads/2026/05/22dxd.jpg",
    sourcePage: "https://ce.ntt.edu.vn/",
    position: "50% 50%",
    kind: "khoa",
  },
  "khoa-ky-thuat-xet-nghiem-y-hoc": {
    file: "/images/khoa/khoa-ky-thuat-xet-nghiem-y-hoc.jpg",
    alt: "Phòng thí nghiệm với dãy kính hiển vi",
    sourceUrl: `${UP}/2023/08/12.jpg`,
    sourcePage: KHONG_GIAN,
    position: "50% 50%",
    kind: "khoa",
  },
  "khoa-luat": {
    file: "/images/khoa/khoa-luat.jpg",
    alt: "Sinh viên luật trong phòng xử án mô phỏng",
    sourceUrl: "https://kl.ntt.edu.vn/wp-content/uploads/2024/05/NTTU-63-scaled.jpg",
    sourcePage: "https://kl.ntt.edu.vn/",
    position: "50% 50%",
    kind: "khoa",
    crop: { left: 0, top: 220, width: 2560, height: 1490 },
  },
  "khoa-ngoai-ngu": {
    file: "/images/khoa/khoa-ngoai-ngu.jpg",
    alt: "Nhóm sinh viên học tập bên bàn",
    sourceUrl: "https://nn.ntt.edu.vn/wp-content/uploads/2021/07/video-3.jpg",
    sourcePage: "https://nn.ntt.edu.vn/",
    position: "50% 50%",
    kind: "khoa",
    crop: { left: 0, top: 0, width: 800, height: 570 },
  },
  "khoa-quan-tri-kinh-doanh": {
    file: "/images/khoa/khoa-quan-tri-kinh-doanh.jpg",
    alt: "Sinh viên quản trị kinh doanh mặc vest thảo luận hồ sơ",
    sourceUrl: "https://fba.ntt.edu.vn/wp-content/uploads/2021/09/quan-tri-marketing.jpg",
    sourcePage: "https://fba.ntt.edu.vn/",
    position: "50% 40%",
    kind: "khoa",
    crop: { left: 0, top: 0, width: 900, height: 425 },
  },
  "khoa-rang-ham-mat": {
    file: "/images/khoa/khoa-rang-ham-mat.jpg",
    alt: "Trung tâm mô phỏng lâm sàng Răng Hàm Mặt",
    sourceUrl: `${UP}/2025/07/Trung-tam-Mo-phong-va-Nghien-cuu-Lam-sang-Rang-Ham-Mat-%E2%80%93-to-hop-dao-tao-tich-hop-hien-dai-hang-dau-2-scaled.jpg`,
    sourcePage: KHONG_GIAN,
    position: "50% 50%",
    kind: "khoa",
  },
  "khoa-tai-chinh-ke-toan": {
    file: "/images/khoa/khoa-tai-chinh-ke-toan.jpg",
    alt: "Hai sinh viên học tập với sách và máy tính",
    sourceUrl: "https://ffa.ntt.edu.vn/wp-content/uploads/2021/09/nttu20-20pr20sinh20vien202892928129.jpg",
    sourcePage: "https://ffa.ntt.edu.vn/",
    position: "50% 40%",
    kind: "khoa",
  },
  "khoa-truyen-thong-sang-tao": {
    file: "/images/khoa/khoa-truyen-thong-sang-tao.jpg",
    alt: "Sinh viên truyền thông ghi hình trong trường quay",
    sourceUrl:
      "https://ttst.ntt.edu.vn/wp-content/uploads/2026/08/1787025981104_1677196545700570277_g7374065252805101238_4075a2cde418a12bbcfa2cb44089e465.jpg",
    sourcePage: "https://ttst.ntt.edu.vn/",
    position: "50% 50%",
    kind: "khoa",
  },
  "khoa-y": {
    file: "/images/khoa/khoa-y.jpg",
    alt: "Sinh viên y khoa mặc áo blouse ghi chép trong phòng thực hành",
    sourceUrl: `${UP}/2025/07/HINH-4-2-1-scaled.jpg`,
    sourcePage: KHONG_GIAN,
    position: "50% 40%",
    kind: "khoa",
    crop: { left: 0, top: 230, width: 2560, height: 1477 },
  },
} satisfies Record<string, PublicImage>;

export type ImageKey = keyof typeof PUBLIC_IMAGES;

/** Đọc 1 mục theo khóa (kiểu rộng — tránh phải khai kiểu từng mục). */
export function publicImage(key: ImageKey): PublicImage {
  return PUBLIC_IMAGES[key];
}

export const NEWS_CATEGORY_IMAGE: Record<NewsCategorySlug, ImageKey> = {
  "dao-tao": "cm-dao-tao",
  "lich-hoc-lich-thi": "cm-lich-hoc-lich-thi",
  "tan-sinh-vien": "cm-tan-sinh-vien",
  "hoc-phi": "cm-hoc-phi",
  "hoc-vu": "cm-hoc-vu",
  "tot-nghiep": "cm-tot-nghiep",
  "cong-tac-sinh-vien": "cm-cong-tac-sinh-vien",
  "tuyen-sinh": "trang-khoa-vien", // khuôn viên nhìn từ trên cao (cùng ảnh đầu trang Khoa/Viện)
};

/** Ảnh chuyên mục của 1 tin (chuyên mục lạ → ảnh "Đào tạo"). */
export function newsCategoryImage(slug: string): PublicImage {
  return PUBLIC_IMAGES[NEWS_CATEGORY_IMAGE[slug as NewsCategorySlug] ?? "cm-dao-tao"];
}

export const FIELD_GROUP_IMAGE: Record<FieldGroupId, ImageKey> = {
  "kinh-doanh": "kn-kinh-doanh",
  cntt: "kn-cntt",
  "ky-thuat": "kn-ky-thuat",
  "suc-khoe": "kn-suc-khoe",
  "nghe-thuat": "kn-nghe-thuat",
  "xa-hoi": "kn-xa-hoi",
  // Luật: dùng ảnh phòng xử án mô phỏng của Khoa Luật (trang Khoa/Viện cũng dùng) — ảnh khối ngành riêng chỉ có ảnh ghép chữ
  luat: "khoa-luat",
  "du-lich": "kn-du-lich",
};

/**
 * 23 khoa/viện/trung tâm (`data/ntt/faculties.json`). Không có ảnh riêng đạt chuẩn → ảnh khối ngành / slide gần nhất —
 * mỗi đơn vị 1 ảnh KHÁC NHAU (trang Khoa/Viện không lặp ảnh — vitest canh).
 */
export const FACULTY_IMAGE: Record<string, ImageKey> = {
  "khoa-am-nhac-dien-anh": "khoa-am-nhac-dien-anh",
  "khoa-cong-nghe-thong-tin": "khoa-cong-nghe-thong-tin",
  "khoa-dieu-duong": "kn-suc-khoe", // website trỏ về trang Khoa Dược — không có ảnh điều dưỡng không có bệnh nhân
  "khoa-du-lich": "khoa-du-lich",
  "khoa-duoc": "khoa-duoc",
  "khoa-khoa-hoc-ung-dung-va-cong-nghe": "khoa-khoa-hoc-ung-dung-va-cong-nghe",
  "khoa-kien-truc-noi-that-my-thuat-ung-dung": "khoa-kien-truc-noi-that-my-thuat-ung-dung",
  "khoa-ky-thuat-cong-nghe": "khoa-ky-thuat-cong-nghe",
  "khoa-ky-thuat-xay-dung": "khoa-ky-thuat-xay-dung",
  "khoa-ky-thuat-xet-nghiem-y-hoc": "khoa-ky-thuat-xet-nghiem-y-hoc",
  "khoa-luat": "khoa-luat",
  "khoa-ngoai-ngu": "khoa-ngoai-ngu",
  "khoa-quan-tri-kinh-doanh": "khoa-quan-tri-kinh-doanh",
  "khoa-rang-ham-mat": "khoa-rang-ham-mat",
  "khoa-tai-chinh-ke-toan": "khoa-tai-chinh-ke-toan",
  "khoa-tam-ly-giao-duc": "kn-xa-hoi", // website không có ảnh (dò 01/12)
  "khoa-truyen-thong-sang-tao": "khoa-truyen-thong-sang-tao",
  "khoa-y": "khoa-y",
  "khoa-y-hoc-co-truyen-quan-ly-y-te": "slide-chuong-trinh", // chỉ có ảnh tập thể + banner chữ → ảnh tiết học Vật lý Y khoa
  "vien-e-learning": "slide-tro-ly", // chỉ có ảnh tập thể + banner chữ → ảnh phòng máy
  "vien-dao-tao-quoc-te-ntt": "kn-kinh-doanh", // website ngoài ntt.edu.vn (niie.edu.vn) — không lấy
  "trung-tam-ngoai-ngu": "slide-xep-lich", // ảnh chỉ rộng 640px (< 800px tối thiểu) → ảnh SV học ở thư viện
  "trung-tam-tin-hoc": "kn-cntt", // trang Facebook — không lấy
};

export const PAGE_IMAGE_KEYS = ["thong-bao", "ctdt", "khoa-vien", "van-ban", "gioi-thieu"] as const;
export type PageImageKey = (typeof PAGE_IMAGE_KEYS)[number];

/** Dải ảnh đầu trang. Thông báo / Giới thiệu dùng lại ảnh slide cùng chủ đề. Trang Đăng nhập KHÔNG có ảnh (T16.05 — cắt). */
export const PAGE_IMAGE: Record<PageImageKey, ImageKey> = {
  "thong-bao": "slide-thong-bao",
  ctdt: "trang-ctdt",
  "khoa-vien": "trang-khoa-vien",
  "van-ban": "trang-van-ban",
  "gioi-thieu": "slide-dang-ky",
};

/** Nhóm hiển thị ở mục "Nguồn ảnh" (thứ tự + tên nhóm). */
export const IMAGE_KIND_LABEL: Record<PublicImageKind, string> = {
  slide: "Slide trang chủ",
  trang: "Ảnh đầu trang",
  "chuyen-muc": "Chuyên mục thông báo",
  "khoi-nganh": "Khối ngành (trang Chương trình đào tạo)",
  khoa: "Khoa, viện (trang Khoa/Viện)",
};
