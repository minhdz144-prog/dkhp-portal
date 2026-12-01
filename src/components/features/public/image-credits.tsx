import { ExternalLink } from "lucide-react";
import Image from "next/image";
import { IMAGE_KIND_LABEL, PUBLIC_IMAGES, type PublicImage, type PublicImageKind } from "@/lib/public-images";

const ORDER: PublicImageKind[] = ["slide", "trang", "chuyen-muc", "khoi-nganh", "khoa"];

const linkClass =
  "inline-flex items-center gap-1 rounded-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** "trang con.ntt.edu.vn/đường/dẫn" ngắn gọn để người đọc biết ảnh lấy ở đâu. */
function shortUrl(url: string) {
  const u = new URL(url);
  const p = decodeURIComponent(u.pathname).replace(/\/$/, "");
  return u.host + (p.length > 40 ? `${p.slice(0, 40)}…` : p);
}

/**
 * MỤC "NGUỒN ẢNH" (Gđ 16, ADR G16-2) — dựng 100% từ `PUBLIC_IMAGES`: mỗi ảnh trường đang dùng ở trang công khai = ảnh nhỏ +
 * mô tả + trang nguồn (tab mới) + tệp gốc. E2E `public-images.spec` kiểm: đủ số mục, mọi ảnh hiển thị ∈ danh mục.
 */
export function ImageCredits() {
  const entries = Object.values(PUBLIC_IMAGES) as PublicImage[];
  return (
    <section id="nguon-anh" aria-labelledby="nguon-anh-tieu-de" className="scroll-mt-24 space-y-5">
      <div className="space-y-2">
        <h2 id="nguon-anh-tieu-de" className="text-xl font-semibold tracking-tight">
          Nguồn ảnh
        </h2>
        <p className="text-sm text-muted-foreground">
          Ảnh khuôn viên, hoạt động thuộc Trường ĐH Nguyễn Tất Thành (ntt.edu.vn và website các khoa), dùng cho mục đích học thuật
          (khóa luận) với sự đồng ý của giảng viên hướng dẫn; ảnh màn hình là của Ntt.site. Ảnh đã được thu nhỏ và cắt bỏ phần chữ,
          logo in sẵn ở mép ảnh.
        </p>
      </div>
      {ORDER.map((kind) => {
        const items = entries.filter((e) => e.kind === kind);
        if (items.length === 0) return null;
        return (
          <div key={kind} className="space-y-2">
            <h3 className="text-sm font-semibold">
              {IMAGE_KIND_LABEL[kind]} <span className="font-normal text-muted-foreground">({items.length})</span>
            </h3>
            <ul className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
              {items.map((img) => (
                <li key={img.file} data-image={img.file} className="flex min-w-0 items-start gap-3 text-sm">
                  <span className="relative h-16 w-24 shrink-0 overflow-hidden rounded-lg bg-muted">
                    <Image src={img.file} alt="" fill sizes="96px" className="object-cover" style={{ objectPosition: img.position }} />
                  </span>
                  <span className="min-w-0 space-y-0.5">
                    <span className="block">{img.alt}</span>
                    <span className="flex flex-wrap gap-x-3 text-xs">
                      <a href={img.sourcePage} target="_blank" rel="noopener noreferrer" className={linkClass}>
                        Trang nguồn<span className="sr-only"> của ảnh: {img.alt} (mở tab mới)</span>
                        <ExternalLink className="size-3" aria-hidden="true" />
                      </a>
                      <a href={img.sourceUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
                        Tệp gốc<span className="sr-only"> của ảnh: {img.alt} (mở tab mới)</span>
                        <ExternalLink className="size-3" aria-hidden="true" />
                      </a>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{shortUrl(img.sourcePage)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
