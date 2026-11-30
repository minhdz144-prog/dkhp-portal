import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { PolicyToc, type PolicySection } from "@/components/features/public/policy-toc";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = {
  title: "Điều khoản sử dụng",
  description: "Cách dùng Ntt.site: tài khoản, đăng ký học phần, thông tin tham khảo, Trợ lý AI. Cổng độc lập, không phải trang chính thức của trường.",
};

const linkClass =
  "rounded-sm text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/**
 * ĐIỀU KHOẢN SỬ DỤNG (T11.01) — trang công khai TĨNH. Chỉ nói điều hệ thống thật sự làm (mỗi câu khớp hành vi đang có);
 * KHÔNG tuyên bố tuân thủ luật; khi cần hỗ trợ chỉ tới "người đã cấp tài khoản Ntt.site", KHÔNG đẩy người đọc về Phòng
 * Đào tạo thật của trường (quy tắc RT12 của Giai đoạn 8 — cổng này không phải của trường).
 */
const SECTIONS: (PolicySection & { body: ReactNode })[] = [
  {
    id: "ntt-site-la-gi",
    title: "Ntt.site là gì",
    body: (
      <>
        <p>
          Ntt.site là cổng thông tin đào tạo và đăng ký học phần trực tuyến dành cho sinh viên, giảng viên Trường ĐH Nguyễn Tất
          Thành. Đây là{" "}
          <strong className="font-medium text-foreground">
            cổng độc lập, không phải trang chính thức của Trường ĐH Nguyễn Tất Thành
          </strong>
          .
        </p>
        <p>
          Tin tức, khoa, ngành và văn bản lấy từ trang công khai của trường đều ghi nguồn. Khi có khác biệt, trang của trường là
          bản đúng.
        </p>
      </>
    ),
  },
  {
    id: "tai-khoan",
    title: "Tài khoản và mật khẩu",
    body: (
      <ul className="list-disc space-y-1.5 pl-5">
        <li>Tài khoản do người quản trị Ntt.site cấp, dùng cho một người. Không chia sẻ mật khẩu cho người khác.</li>
        <li>Không dùng mật khẩu cổng của trường trên Ntt.site.</li>
        <li>
          Mật khẩu được cấp chỉ để vào lần đầu: bắt buộc đổi ngay, hết hạn sau 14 ngày hoặc khi nhập sai 10 lần — khi đó hãy báo người
          đã cấp tài khoản Ntt.site.
        </li>
        <li>Sai mật khẩu 5 lần liên tiếp thì tài khoản bị khóa 15 phút.</li>
        <li>Dùng máy chung (phòng máy, thư viện): hãy Đăng xuất khi dùng xong.</li>
      </ul>
    ),
  },
  {
    id: "dung-dung-muc-dich",
    title: "Dùng đúng mục đích",
    body: (
      <ul className="list-disc space-y-1.5 pl-5">
        <li>Không dò mật khẩu, không truy cập dữ liệu của người khác, không gửi yêu cầu tự động hàng loạt.</li>
        <li>
          Ntt.site ghi nhật ký các lượt đăng ký, hủy học phần và thao tác quản trị để đối soát (xem{" "}
          <Link href="/quyen-rieng-tu#may-chu" className={linkClass}>
            Máy chủ lưu gì
          </Link>
          ).
        </li>
      </ul>
    ),
  },
  {
    id: "dang-ky-hoc-phan",
    title: "Đăng ký học phần trên Ntt.site",
    body: (
      <ul className="list-disc space-y-1.5 pl-5">
        <li>
          Kết quả đăng ký chỉ có giá trị khi máy chủ báo thành công. Cảnh báo hiện lúc chọn lớp là xem trước; máy chủ kiểm tra
          lại mọi điều kiện khi bạn gửi.
        </li>
        <li>Lớp đã đầy, bạn có thể vào danh sách chờ; có người hủy thì chỗ được chuyển cho người đứng đầu hàng còn đủ điều kiện.</li>
        <li>Đăng ký trên Ntt.site không thay cho đăng ký trên hệ thống của trường.</li>
      </ul>
    ),
  },
  {
    id: "thong-tin-tham-khao",
    title: "Thông tin tham khảo",
    body: (
      <p>
        Chương trình đào tạo chi tiết (học phần, tín chỉ, tiên quyết), lộ trình tốt nghiệp và gợi ý xếp thời khóa biểu mang tính
        tham khảo. Hãy đối chiếu với thông báo của trường trước khi quyết định.
      </p>
    ),
  },
  {
    id: "tro-ly",
    title: "Trợ lý AI",
    body: (
      <p>
        Trợ lý AI chỉ xem dữ liệu, không đăng ký hay hủy thay bạn, và <strong className="font-medium text-foreground">có thể trả lời sai</strong>
        {" "}— hãy kiểm tra lại ở trang tương ứng. Dữ liệu nào được gửi cho Google:{" "}
        <Link href="/quyen-rieng-tu#tro-ly-ai" className={linkClass}>
          Quyền riêng tư — Trợ lý AI
        </Link>
        .
      </p>
    ),
  },
  {
    id: "thay-doi-lien-he",
    title: "Thay đổi và liên hệ",
    body: (
      <p>
        Điều khoản có thể thay đổi theo tính năng; ngày cập nhật ghi ở đầu trang. Cần hỗ trợ tài khoản, hãy báo người đã cấp tài
        khoản Ntt.site cho bạn.
      </p>
    ),
  },
];

export default function TermsPage() {
  return (
    <PageTransition>
      <div className="mx-auto max-w-4xl space-y-10 px-4 py-10 sm:px-6">
        <header className="space-y-3">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Điều khoản sử dụng</h1>
          <p className="text-muted-foreground">
            Những điều cần biết khi dùng Ntt.site. Cập nhật ngày <time dateTime="2026-11-22">22/11/2026</time>.
          </p>
        </header>
        <PolicyToc sections={SECTIONS} />
        {SECTIONS.map((s) => (
          <section key={s.id} aria-labelledby={s.id} className="space-y-3">
            <h2 id={s.id} className="scroll-mt-24 text-lg font-semibold tracking-tight">
              {s.title}
            </h2>
            <div className="space-y-3 text-sm text-muted-foreground">{s.body}</div>
          </section>
        ))}
        <p className="text-sm text-muted-foreground">
          Xem thêm:{" "}
          <Link href="/quyen-rieng-tu" className={linkClass}>
            Quyền riêng tư &amp; cookie
          </Link>
          .
        </p>
      </div>
    </PageTransition>
  );
}
