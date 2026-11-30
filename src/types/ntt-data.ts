/**
 * Kiểu dữ liệu của các file JSON trong `data/ntt/` — dữ liệu CÔNG KHAI thu thập từ
 * cổng Phòng Quản lý Đào tạo, Trường ĐH Nguyễn Tất Thành (scripts/crawl-ntt.ts).
 * Dùng chung cho: script crawl (ghi), script seed (đọc), giao diện (hiển thị).
 */

export const NTT_SOURCE_NAME = "Phòng Quản lý Đào tạo – Trường ĐH Nguyễn Tất Thành";

/** Mục menu của trang tham chiếu (dùng cho khảo sát + dựng menu công khai). */
export type NttMenuItem = {
  label: string;
  /** URL tuyệt đối, hoặc null nếu mục chỉ dùng để mở menu con */
  url: string | null;
  children: NttMenuItem[];
};

export type NttCampus = { name: string; address: string };

export type NttNewsCategory = {
  /** slug của Ntt.site, dùng trong URL `/thong-bao/[chuyenMuc]` */
  slug: string;
  name: string;
  /** slug chuyên mục trên trang gốc */
  sourceSlug: string;
  sourceUrl: string;
  /** tổng số tin của chuyên mục trên trang gốc (số liệu cho khảo sát) */
  sourceTotal: number | null;
};

export type NttSite = {
  crawledAt: string;
  sourceName: string;
  sourceUrl: string;
  menu: NttMenuItem[];
  contact: {
    unit: string[];
    hotline: string | null;
    hotlineNotes: string[];
    email: string | null;
    facebook: string | null;
  };
  campuses: NttCampus[];
  newsCategories: NttNewsCategory[];
  /** quan sát kỹ thuật về trang gốc (phục vụ Chương 2) */
  observations: {
    loginHasCaptcha: boolean;
    rootRedirectsTo: string | null;
  };
};

export type NttAttachment = { name: string; url: string };

export type NttNews = {
  /** slug giữ nguyên theo trang gốc (đã là ASCII không dấu) */
  slug: string;
  /** tiêu đề đã bỏ tiền tố dạng "[THÔNG BÁO]" */
  title: string;
  /** tiền tố đã tách, ví dụ "THÔNG BÁO" — null nếu không có */
  tag: string | null;
  category: string;
  /** ISO 8601, múi giờ Việt Nam */
  publishedAt: string;
  views: number | null;
  excerpt: string;
  /** HTML đã làm sạch (allowlist thẻ/thuộc tính) — an toàn để render */
  contentHtml: string;
  /** đường dẫn ảnh đại diện trong `public/` (ví dụ `/images/tin-tuc/abc-1.jpg`) hoặc null */
  thumbnail: string | null;
  attachments: NttAttachment[];
  sourceUrl: string;
};

export type NttFaculty = {
  slug: string;
  name: string;
  type: "khoa" | "vien" | "trung-tam";
  website: string | null;
};

export type NttMajor = {
  /** mã ngành 7 chữ số theo danh mục của Bộ GD&ĐT */
  code: string;
  name: string;
  nameEn: string;
};

/** Một dòng trong bảng "Ngành đào tạo trình độ đại học - khóa 2025" */
export type NttProgram = {
  code: string;
  name: string;
  specializations: string[];
  nameEn: string;
  decisionUrl: string | null;
  curriculumUrl: string | null;
  descriptionUrl: string | null;
};

export type NttRegulation = {
  title: string;
  group: string;
  publishedAt: string | null;
  sourceUrl: string;
};

/** CTĐT chi tiết (theo học kỳ). Trang gốc chỉ có PDF → file này do nhóm soạn, ghi rõ nguồn. */
export type NttCurriculum = {
  majorCode: string;
  majorName: string;
  cohort: number;
  source: "mo-phong";
  note: string;
  officialUrl: string | null;
  totalCredits: number;
  semesters: {
    index: number;
    courses: {
      code: string;
      name: string;
      credits: number;
      type: "bat-buoc" | "tu-chon";
      /** mã học phần tiên quyết */
      prerequisites: string[];
    }[];
  }[];
};
