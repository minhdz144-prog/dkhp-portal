import { ArrowRight, PlayCircle } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ImageCredits } from "@/components/features/public/image-credits";
import { PageHero } from "@/components/features/public/page-hero";
import { PageTransition } from "@/components/features/shell/page-transition";
import { PAGE_IMAGE } from "@/lib/public-images";

export const metadata: Metadata = { title: "Giới thiệu" };

/**
 * 4 tính năng — Gđ 16 (góp ý GVHD 01/12 "toàn chữ"): mỗi tính năng kèm ẢNH MÀN HÌNH THẬT của Ntt.site (khung cuối video
 * hướng dẫn, quay tự động bằng Playwright — T8.01) + liên kết tới đúng video. Ảnh mang thông tin → `alt` mô tả màn hình.
 */
const points = [
  {
    title: "Đăng ký học phần thông minh",
    text: "Kiểm tra trùng lịch, tiên quyết, giới hạn tín chỉ và sĩ số ngay khi chọn lớp — trước khi gửi. Thời khóa biểu xem trước hiện ngay bên cạnh.",
    image: "/media/huong-dan/dang-ky-hoc-phan-may.jpg",
    alt: "Màn hình Đăng ký học phần trên máy tính: thông báo đăng ký thành công, đếm ngược hạn đợt và thời khóa biểu xem trước",
    guide: "dang-ky-hoc-phan",
    phone: false,
  },
  {
    title: "Đúng tuyệt đối khi đông người",
    text: "Giữ chỗ bằng cập nhật nguyên tử ngay trên cơ sở dữ liệu: 20 người tranh 1 chỗ cuối → đúng 1 người vào. Lớp đầy thì vào danh sách chờ, có người hủy là được chuyển chỗ.",
    image: "/media/huong-dan/hang-cho-may.jpg",
    alt: "Màn hình danh sách lớp: lớp đã đầy 15/15 có nút Vào hàng chờ, các lớp khác hiện thanh sĩ số",
    guide: "hang-cho",
    phone: false,
  },
  {
    title: "Dùng tốt trên điện thoại",
    text: "Thời khóa biểu theo ngày, thanh điều hướng dưới, chữ và nút đủ lớn; tải lịch học vào ứng dụng lịch của điện thoại.",
    image: "/media/huong-dan/thoi-khoa-bieu-dt.jpg",
    alt: "Thời khóa biểu trên điện thoại: học kỳ, số lớp và tín chỉ, các buổi học theo từng thứ",
    guide: "thoi-khoa-bieu",
    phone: true,
  },
  {
    title: "Một cổng cho mọi việc",
    text: "Thông báo, CTĐT, đăng ký, thời khóa biểu, kết quả học tập và lộ trình tốt nghiệp — không phải chuyển qua nhiều trang.",
    image: "/media/huong-dan/ket-qua-lo-trinh-may.jpg",
    alt: "Lộ trình tốt nghiệp: bản đồ học phần theo học kỳ, chuỗi môn găng tô đỏ và kế hoạch đề xuất từng học kỳ",
    guide: "ket-qua-lo-trinh",
    phone: false,
  },
];

/**
 * "BÊN TRONG MỘT LƯỢT ĐĂNG KÝ" (T8.05) — đúng kiến trúc ở CLAUDE.md mục 6 (giữ chỗ TRƯỚC ngoài transaction, transaction
 * SAU, trả chỗ / chuyển chỗ cho hàng chờ). Đã từng có câu sai "sĩ số cập nhật trong transaction" (review T7.07) → E2E
 * guide.spec kiểm thứ tự + thuật ngữ từng bước. Tĩnh (không hiệu ứng): ưu tiên đọc được.
 */
const insideSteps = [
  {
    title: "Xem trước ngay trên trình duyệt",
    layer: "Trình duyệt",
    text: "Khi bạn chọn lớp, trình duyệt chạy chính bộ luật đăng ký (thời gian đợt, tiên quyết, trùng lịch, giới hạn tín chỉ, trùng học phần) để báo ngay trên thẻ lớp. Lúc này chưa có gì được gửi đi.",
  },
  {
    title: "Gửi và kiểm tra quyền",
    layer: "Máy chủ Next.js",
    text: "Bấm Đăng ký: máy chủ kiểm tra lại dữ liệu gửi lên và phiên đăng nhập, rồi gọi dịch vụ đăng ký bằng khóa nội bộ — trình duyệt không gọi thẳng được dịch vụ này.",
  },
  {
    title: "Giữ chỗ trước",
    layer: "MongoDB · 1 lệnh nguyên tử",
    text: "Một lệnh duy nhất, chạy ngoài transaction: tăng sĩ số chỉ khi sĩ số còn nhỏ hơn sức chứa — so ngay trên bản ghi lúc ghi. Hàng trăm người bấm cùng lúc thì cơ sở dữ liệu xếp hàng các lệnh này, không bao giờ vượt sĩ số.",
  },
  {
    title: "Kiểm luật trong transaction",
    layer: "FastAPI · transaction",
    text: "Đã có chỗ mới mở transaction: khóa theo từng sinh viên (chặn 2 yêu cầu song song cùng vượt tín chỉ), kiểm lại tiên quyết, trùng lịch, giới hạn tín chỉ, trùng học phần, rồi ghi lượt đăng ký và nhật ký thao tác.",
  },
  {
    title: "Trả chỗ hoặc chuyển chỗ",
    layer: "FastAPI",
    text: "Không đạt luật hay gặp sự cố → trả lại chỗ vừa giữ. Khi có người hủy mà lớp có người chờ, chỗ được chuyển thẳng cho người đầu hàng chứ không trả về — người ngoài không chen ngang được.",
  },
  {
    title: "Kết quả và sĩ số mới",
    layer: "Trình duyệt",
    text: "Bạn thấy kết quả từng lớp và nhận thông báo; sĩ số trên màn hình đăng ký tự làm mới mỗi 30 giây — nhưng lúc gửi, máy chủ luôn kiểm tra lại.",
  },
];

/** GIỚI THIỆU — mục đích, phạm vi dữ liệu, câu "cổng độc lập — không phải trang chính thức" (T7.07: bỏ chữ demo). */
export default function AboutPage() {
  return (
    <PageTransition>
      <PageHero
        kicker="Ntt.site · Sản phẩm khóa luận tốt nghiệp"
        title="Giới thiệu Ntt.site"
        description={
          <>
            Cổng thông tin đào tạo và đăng ký học phần trực tuyến dành cho sinh viên, giảng viên Trường ĐH Nguyễn Tất Thành. Đây
            là cổng độc lập, <strong className="text-hero-foreground">không phải</strong> trang chính thức của trường.
          </>
        }
        image={PAGE_IMAGE["gioi-thieu"]}
      />
      <div className="mx-auto max-w-5xl space-y-14 px-4 py-12 sm:px-6">
        <ul className="space-y-12 lg:space-y-16">
          {points.map((p, i) => (
            <li key={p.title} data-feature className="grid items-center gap-6 md:grid-cols-2 md:gap-10">
              <div className={i % 2 === 1 ? "md:order-2" : undefined}>
                <div
                  className={
                    p.phone
                      ? "relative mx-auto aspect-[9/16] w-52 overflow-hidden rounded-[1.75rem] border-4 border-foreground/80 bg-surface shadow-lg"
                      : "relative aspect-[16/10] overflow-hidden rounded-2xl border bg-surface shadow-lg"
                  }
                >
                  <Image src={p.image} alt={p.alt} fill sizes={p.phone ? "13rem" : "(min-width: 768px) 30rem, 100vw"} className="object-cover object-top" />
                </div>
              </div>
              <div className="space-y-3">
                <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{p.title}</h2>
                <p className="text-muted-foreground">{p.text}</p>
                <Link
                  href={`/huong-dan#${p.guide}`}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <PlayCircle className="size-4" aria-hidden="true" /> Xem video: {p.title.toLowerCase()}
                </Link>
              </div>
            </li>
          ))}
        </ul>
        <section aria-labelledby="ben-trong" className="space-y-5">
          <div className="space-y-2">
            <h2 id="ben-trong" className="text-xl font-semibold tracking-tight">
              Bên trong một lượt đăng ký
            </h2>
            <p className="text-muted-foreground">
              Điều gì xảy ra từ lúc bạn bấm Chọn đến khi có tên trong lớp — kể cả khi hàng trăm sinh viên cùng bấm một lúc.
            </p>
          </div>
          <ol className="ml-3.5 space-y-6 border-l-2 pl-7">
            {insideSteps.map((step, i) => (
              <li key={step.title} className="relative">
                <span
                  aria-hidden="true"
                  className="absolute top-0 -left-[calc(1.75rem+1px+0.875rem)] grid size-7 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground tabular-nums"
                >
                  {i + 1}
                </span>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <h3 className="font-semibold">{step.title}</h3>
                  <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">{step.layer}</span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{step.text}</p>
              </li>
            ))}
          </ol>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border bg-surface p-5">
              <dt className="text-sm text-muted-foreground">Tranh chỗ cuối cùng</dt>
              <dd className="mt-1 font-semibold">20 yêu cầu tranh 5 chỗ → đúng 5 thành công</dd>
              <dd className="mt-1 text-xs text-muted-foreground">Kiểm thử tự động của dịch vụ đăng ký, chạy lại sau mỗi thay đổi.</dd>
            </div>
            <div className="rounded-2xl border bg-surface p-5">
              <dt className="text-sm text-muted-foreground">200 sinh viên tranh 50 chỗ</dt>
              <dd className="mt-1 font-semibold">135 giây, chỉ 17 người vào được → 18,2 giây, đủ 50/50</dd>
              <dd className="mt-1 text-xs text-muted-foreground">Trước: cả sĩ số lẫn luật trong 1 transaction. Sau: giữ chỗ trước, transaction sau.</dd>
            </div>
          </dl>
          <Link
            href="/huong-dan#dang-ky-hoc-phan"
            className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            Xem video đăng ký học phần <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </section>
        <section className="space-y-2 rounded-2xl border bg-surface-muted p-5 text-sm">
          <h2 className="font-semibold">Về dữ liệu</h2>
          <p>
            Thông báo, khoa/viện, danh mục ngành và văn bản quy định là dữ liệu <strong>công khai</strong> thu thập có giới hạn từ cổng Phòng Quản lý Đào tạo, mỗi
            mục đều ghi nguồn và liên kết bài gốc. Danh sách học phần trong chương trình đào tạo chỉ mang tính <strong>tham khảo</strong> (trường công bố bản chính thức dạng PDF).
          </p>
          <p>Tài khoản đăng nhập do Ntt.site cấp, tách biệt với tài khoản trên cổng của trường.</p>
          <p>
            Thông tin chính thức: <a href="https://phongdaotao.ntt.edu.vn" target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">phongdaotao.ntt.edu.vn</a>
            {" · "}
            <Link href="/dang-nhap" className="text-primary underline-offset-2 hover:underline">Đăng nhập</Link>
          </p>
        </section>
        <ImageCredits />
      </div>
    </PageTransition>
  );
}
