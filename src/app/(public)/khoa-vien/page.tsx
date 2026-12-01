import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { PageHero } from "@/components/features/public/page-hero";
import { SectionHeading } from "@/components/features/public/section-heading";
import { PageTransition } from "@/components/features/shell/page-transition";
import { FACULTY_IMAGE, PAGE_IMAGE, PUBLIC_IMAGES } from "@/lib/public-images";
import { listFaculties } from "@/server/services/public.service";

export const metadata: Metadata = { title: "Khoa/Viện" };

const GROUPS = [
  { type: "khoa", label: "Khoa" },
  { type: "vien", label: "Viện" },
  { type: "trung-tam", label: "Trung tâm" },
] as const;

/**
 * KHOA / VIỆN / TRUNG TÂM — dữ liệu công khai của trường; khoa có ngành trong hệ thống → liên kết CTĐT.
 * Gđ 16 (góp ý GVHD 01/12): 23 thẻ chỉ có tên + 1 icon giống hệt → thẻ có ẢNH từng khoa (website đơn vị / ntt.edu.vn;
 * khoa không có ảnh đạt chuẩn → ảnh khối ngành gần nhất — `FACULTY_IMAGE`). Ảnh trang trí → `alt=""`, lazy.
 */
export default async function FacultiesPage() {
  const faculties = await listFaculties();
  return (
    <PageTransition>
      <PageHero
        kicker="Ntt.site · Đơn vị đào tạo"
        title="Khoa, viện, trung tâm"
        description={`${faculties.length} đơn vị đào tạo của Trường ĐH Nguyễn Tất Thành. Nguồn: Phòng Quản lý Đào tạo.`}
        image={PAGE_IMAGE["khoa-vien"]}
      />
      <div className="mx-auto max-w-7xl space-y-12 px-4 py-10 sm:px-6">
        {GROUPS.map((g) => {
          const list = faculties.filter((f) => f.type === g.type);
          if (list.length === 0) return null;
          return (
            <section key={g.type} aria-labelledby={`nhom-${g.type}`} className="space-y-5">
              <SectionHeading id={`nhom-${g.type}`} title={`${g.label} (${list.length})`} />
              <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((f) => {
                  const img = PUBLIC_IMAGES[FACULTY_IMAGE[f.slug] ?? "trang-khoa-vien"];
                  return (
                    <li key={f.slug} data-faculty={f.slug} className="fx-lift flex flex-col overflow-hidden rounded-2xl border bg-surface shadow-xs hover:shadow-md">
                      <div className="relative aspect-[16/9] overflow-hidden bg-surface-muted">
                        <Image src={img.file} alt="" fill sizes="(min-width: 1024px) 26rem, (min-width: 640px) 50vw, 100vw" className="object-cover" style={{ objectPosition: img.position }} />
                      </div>
                      <div className="flex flex-1 flex-col gap-3 p-5">
                        <h3 className="leading-snug font-semibold">{f.name}</h3>
                        {f.majors.length > 0 && (
                          <ul className="space-y-1 text-sm">
                            {f.majors.map((m) => (
                              <li key={m.code}>
                                <Link href={`/chuong-trinh-dao-tao/${m.code}`} className="text-primary underline-offset-2 hover:underline">
                                  {m.name}
                                </Link>{" "}
                                <span className="font-mono text-xs text-muted-foreground">{m.code}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {f.website && (
                          <a href={f.website} target="_blank" rel="noopener noreferrer" className="mt-auto inline-flex w-fit items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                            Website đơn vị <ExternalLink className="size-3.5" aria-hidden="true" />
                            <span className="sr-only">{f.name} (mở tab mới)</span>
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </PageTransition>
  );
}
