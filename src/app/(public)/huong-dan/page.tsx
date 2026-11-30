import type { Metadata } from "next";
import { GuideFaq } from "@/components/features/guide/guide-faq";
import { GuidePlayer } from "@/components/features/guide/guide-player";
import { HintsReset } from "@/components/features/guide/hints-reset";
import { PageTransition } from "@/components/features/shell/page-transition";
import { guidesByRole, ROLE_SECTIONS } from "@/lib/guide";

export const metadata: Metadata = {
  title: "Hướng dẫn sử dụng",
  description: "Video ngắn và các bước cho từng chức năng của Ntt.site: sinh viên, giảng viên, Phòng Đào tạo.",
};

const FAQ_ANCHOR = "cau-hoi-thuong-gap";
const tocLinkClass =
  "inline-flex h-11 items-center rounded-full border bg-surface px-4 text-sm font-medium transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/**
 * HƯỚNG DẪN SỬ DỤNG (T8.02) — trang CÔNG KHAI, không đọc phiên → prerender tĩnh.
 * Mỗi vai trò 1 `<section>` có neo (`#sinh-vien`, `#giang-vien`, `#phong-dao-tao` — menu người dùng trỏ tới) + 1 trình phát.
 * Video do `npm run guide:record` quay tự động (T8.01); cả 3 vai trò công khai (Minh chọn 16/11).
 */
export default function GuidePage() {
  return (
    <PageTransition>
      <div className="mx-auto max-w-7xl space-y-14 px-4 py-10 sm:px-6">
        <header className="max-w-3xl space-y-4">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Hướng dẫn sử dụng</h1>
          <p className="text-muted-foreground">
            Mỗi chức năng có một video ngắn quay trên chính Ntt.site. Bấm vào một bước để tua tới đúng đoạn đó, hoặc bấm Xem cỡ lớn
            để xem rõ hơn.
          </p>
          <nav aria-label="Mục lục hướng dẫn">
            <ul className="flex flex-wrap gap-2">
              {ROLE_SECTIONS.map((s) => (
                <li key={s.anchor}>
                  <a href={`#${s.anchor}`} className={tocLinkClass}>
                    {s.title}
                  </a>
                </li>
              ))}
              <li>
                <a href={`#${FAQ_ANCHOR}`} className={tocLinkClass}>
                  Câu hỏi thường gặp
                </a>
              </li>
            </ul>
          </nav>
        </header>

        {ROLE_SECTIONS.map((s) => (
          <section key={s.anchor} id={s.anchor} aria-labelledby={`${s.anchor}-tieu-de`} className="scroll-mt-24 border-t pt-10">
            <GuidePlayer
              features={guidesByRole(s.role)}
              aside={
                <div className="space-y-2">
                  <h2 id={`${s.anchor}-tieu-de`} className="text-xl font-bold tracking-tight">
                    {s.title}
                  </h2>
                  <p className="text-sm text-muted-foreground">{s.intro}</p>
                </div>
              }
            />
          </section>
        ))}

        <section id={FAQ_ANCHOR} aria-labelledby="cau-hoi-tieu-de" className="max-w-3xl scroll-mt-24 space-y-4 border-t pt-10">
          <h2 id="cau-hoi-tieu-de" className="text-xl font-bold tracking-tight">
            Câu hỏi thường gặp
          </h2>
          <GuideFaq />
          <div className="space-y-2 rounded-2xl border bg-surface p-4 sm:p-5">
            <h3 className="font-medium">Gợi ý từng bước trong các màn</h3>
            <p className="text-sm text-muted-foreground">
              Lần đầu mở Đăng ký học phần, Thời khóa biểu, Nhập điểm hay Đợt đăng ký, Ntt.site chỉ vào nút cần bấm. Đã tắt hoặc
              đã xem hết mà muốn xem lại thì bật lại ở đây (lưu trên trình duyệt này).
            </p>
            <HintsReset />
          </div>
        </section>
      </div>
    </PageTransition>
  );
}
