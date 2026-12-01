import { ExternalLink, FileText } from "lucide-react";
import type { Metadata } from "next";
import { PageHero } from "@/components/features/public/page-hero";
import { formatDateVN } from "@/lib/datetime";
import { PAGE_IMAGE } from "@/lib/public-images";
import { listRegulations } from "@/server/services/public.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Văn bản, quy định" };

/** VĂN BẢN, QUY ĐỊNH — nhóm theo cấp ban hành; mỗi văn bản liên kết về bài gốc của trường. Lọc bằng neo (#nhom-…), không cần JS. */
export default function RegulationsPage() {
  const regulations = listRegulations();
  const groups = [...new Set(regulations.map((r) => r.group))];
  const anchor = (g: string) => `nhom-${groups.indexOf(g) + 1}`;
  return (
    <PageTransition>
      {/* Gđ 16: dải ảnh đầu trang; danh sách văn bản GIỮ NGUYÊN (văn bản pháp quy — chữ là đúng bản chất) */}
      <PageHero
        kicker="Ntt.site · Quy chế đào tạo"
        title="Văn bản, quy định"
        description={`${regulations.length} văn bản. Nguồn: Phòng Quản lý Đào tạo – Trường ĐH Nguyễn Tất Thành.`}
        image={PAGE_IMAGE["van-ban"]}
      />
      <div className="mx-auto max-w-5xl space-y-8 px-4 py-10 sm:px-6">
        <nav aria-label="Nhóm văn bản">
          <ul className="flex flex-wrap gap-2">
            {groups.map((g) => (
              <li key={g}>
                <a href={`#${anchor(g)}`} className="inline-flex h-9 items-center rounded-full border bg-surface px-4 text-sm font-medium text-muted-foreground hover:bg-surface-muted">
                  {g} ({regulations.filter((r) => r.group === g).length})
                </a>
              </li>
            ))}
          </ul>
        </nav>
        {groups.map((g) => (
          <section key={g} id={anchor(g)} aria-labelledby={`${anchor(g)}-h`} className="scroll-mt-24 space-y-3">
            <h2 id={`${anchor(g)}-h`} className="text-base font-semibold">
              {g}
            </h2>
            <ul className="divide-y rounded-2xl border bg-surface">
              {regulations
                .filter((r) => r.group === g)
                .map((r) => (
                  <li key={r.sourceUrl}>
                    <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer" className="flex gap-3 px-4 py-3 text-sm hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <FileText className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                      <span className="flex-1">
                        {r.title}
                        {r.publishedAt && <span className="block text-xs text-muted-foreground tabular-nums">Đăng ngày {formatDateVN(new Date(r.publishedAt))}</span>}
                      </span>
                      <ExternalLink className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="sr-only">(mở bài gốc, tab mới)</span>
                    </a>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </PageTransition>
  );
}
