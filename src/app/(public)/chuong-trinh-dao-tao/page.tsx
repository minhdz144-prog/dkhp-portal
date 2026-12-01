import { ArrowRight, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { PageHero } from "@/components/features/public/page-hero";
import { SectionHeading } from "@/components/features/public/section-heading";
import { PageTransition } from "@/components/features/shell/page-transition";
import { fieldGroupOf, groupPrograms } from "@/lib/fields-of-study";
import { FIELD_GROUP_IMAGE, PAGE_IMAGE, PUBLIC_IMAGES } from "@/lib/public-images";
import { listPrograms, type PublicProgram } from "@/server/services/public.service";

export const metadata: Metadata = { title: "Chương trình đào tạo" };

/** Ảnh chụp bản đồ tuyến đã có (`public/media/san-pham/ctdt-<mã>.jpg`). Ngành mới có CTĐT dạng cây mà chưa chụp → ảnh khối ngành. */
const TREE_SHOTS = new Set(["7480103", "7480201"]);

const linkClass =
  "inline-flex items-center gap-1 rounded-sm text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * DANH MỤC NGÀNH + CTĐT (dữ liệu bảng ngành khóa 2025 của trường; ngành có CTĐT chi tiết → xem dạng cây).
 * Gđ 16 (góp ý GVHD 01/12 "toàn chữ"): bảng 76 dòng cao 6.206px → dải ảnh · 2 thẻ CTĐT dạng cây (ẢNH CHỤP CHÍNH phần mềm)
 * · 8 ô KHỐI NGÀNH có ảnh (neo nhảy tới nhóm) · danh sách gọn theo khối, chuyên ngành gói trong <details> (không cần JS).
 * Khối ngành = dữ liệu TRÌNH BÀY suy từ mã ngành (`src/lib/fields-of-study.ts`, ADR G16-4) — backend không đổi.
 */
export default async function ProgramsPage() {
  const programs = await listPrograms();
  // 1 mã ngành có thể có NHIỀU chương trình (vd. 7480201: đại trà + các bản "chuẩn quốc tế") nhưng CTĐT dạng cây
  // gắn theo NGÀNH → mỗi ngành 1 thẻ, lấy tên chương trình gốc (tên ngắn nhất). Phát hiện bằng tests/e2e/a11y.spec.ts.
  const detailed = Object.values(
    programs
      .filter((p) => p.hasCurriculum)
      .reduce<Record<string, PublicProgram>>((acc, p) => {
        if (!acc[p.code] || p.name.length < acc[p.code].name.length) acc[p.code] = p;
        return acc;
      }, {}),
  );
  const groups = groupPrograms(programs);

  return (
    <PageTransition>
      <PageHero
        kicker="Ntt.site · Đào tạo đại học · Khóa 2025"
        title="Chương trình đào tạo"
        description={`${programs.length} chương trình đào tạo trình độ đại học. Trang của trường chỉ công bố CTĐT dạng tệp PDF; Ntt.site hiển thị CTĐT dạng cây cho ${detailed.length} ngành (danh sách học phần mang tính tham khảo).`}
        image={PAGE_IMAGE.ctdt}
      />
      <div className="mx-auto max-w-7xl space-y-10 px-4 py-10 sm:px-6">
        {detailed.length > 0 && (
          <section aria-labelledby="ctdt-cay" className="space-y-5">
            <SectionHeading
              id="ctdt-cay"
              title="Xem CTĐT dạng cây"
              description="Bản đồ học phần theo học kỳ: tín chỉ, học phần tiên quyết, chuỗi môn dài nhất tô màu."
            />
            <ul className="grid gap-5 md:grid-cols-2">
              {detailed.map((p) => (
                <li key={p.code}>
                  <Link
                    href={`/chuong-trinh-dao-tao/${p.code}`}
                    className="fx-lift group flex h-full flex-col gap-4 overflow-hidden rounded-2xl border bg-surface p-3 shadow-xs hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:flex-row sm:items-center"
                  >
                    <span className="relative aspect-[16/10] shrink-0 overflow-hidden rounded-xl border bg-white sm:w-56">
                      {TREE_SHOTS.has(p.code) ? (
                        <Image
                          src={`/media/san-pham/ctdt-${p.code}.jpg`}
                          alt="Bản đồ tuyến: học phần theo học kỳ, chuỗi tiên quyết dài nhất tô đỏ"
                          fill
                          sizes="(min-width: 640px) 14rem, 100vw"
                          className="object-cover object-left-top"
                        />
                      ) : (
                        <Image src={PUBLIC_IMAGES[FIELD_GROUP_IMAGE[fieldGroupOf(p.code) ?? "cntt"]].file} alt="" fill sizes="(min-width: 640px) 14rem, 100vw" className="object-cover" />
                      )}
                    </span>
                    <span className="min-w-0 space-y-1 px-1 pb-1 sm:p-0">
                      <span className="block text-lg font-semibold group-hover:underline">{p.name}</span>
                      <span className="block text-sm text-muted-foreground">Mã ngành {p.code} · theo học kỳ, tín chỉ, học phần tiên quyết</span>
                      <span className="inline-flex items-center gap-1 text-sm font-medium text-primary">
                        Xem dạng cây <ArrowRight className="size-4" aria-hidden="true" />
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="khoi-nganh" className="space-y-5">
          <SectionHeading
            id="khoi-nganh"
            title="Khối ngành"
            description="Nhóm theo lĩnh vực đào tạo của Bộ GD&ĐT (3 chữ số đầu mã ngành, Thông tư 09/2022)."
          />
          <nav aria-label="Khối ngành">
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4 xl:grid-cols-8">
              {groups.map((g) => {
                const img = PUBLIC_IMAGES[FIELD_GROUP_IMAGE[g.id]];
                return (
                  <li key={g.id}>
                    <a
                      href={`#khoi-${g.id}`}
                      className="fx-lift group flex h-full flex-col overflow-hidden rounded-2xl border bg-surface shadow-xs hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <span className="relative aspect-[5/2] overflow-hidden bg-surface-muted xl:aspect-[4/3]">
                        <Image
                          src={img.file}
                          alt=""
                          fill
                          sizes="(min-width: 1280px) 10rem, (min-width: 640px) 25vw, 50vw"
                          className="object-cover transition-transform duration-500 group-hover:scale-[1.04] motion-reduce:transition-none"
                          style={{ objectPosition: img.position }}
                        />
                      </span>
                      <span className="flex flex-1 flex-col px-3 py-2">
                        <span className="text-sm leading-snug font-semibold group-hover:underline">{g.name}</span>
                        <span className="text-xs text-muted-foreground tabular-nums">{g.programs.length} chương trình</span>
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>
        </section>

        <div className="space-y-8">
          {groups.map((g) => {
            const img = PUBLIC_IMAGES[FIELD_GROUP_IMAGE[g.id]];
            return (
              <section key={g.id} id={`khoi-${g.id}`} data-field-group aria-labelledby={`khoi-${g.id}-tieu-de`} className="scroll-mt-24 space-y-3">
                <div className="flex items-center gap-3 border-b-2 border-foreground pb-1.5">
                  <span className="relative size-8 shrink-0 overflow-hidden rounded-lg bg-surface-muted">
                    <Image src={img.file} alt="" fill sizes="32px" className="object-cover" style={{ objectPosition: img.position }} />
                  </span>
                  <h2 id={`khoi-${g.id}-tieu-de`} className="text-lg font-semibold tracking-tight">
                    {g.name} <span className="text-sm font-normal text-muted-foreground tabular-nums">· {g.programs.length} chương trình</span>
                  </h2>
                </div>
                <ul className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
                  {g.programs.map((p, i) => (
                    <ProgramItem key={`${p.code}-${i}`} p={p} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">Nguồn: Phòng Quản lý Đào tạo – Trường ĐH Nguyễn Tất Thành. Liên kết PDF trỏ về tệp gốc của trường.</p>
      </div>
    </PageTransition>
  );
}

/** 1 chương trình: tên · mã + liên kết CTĐT / Quyết định · <details> tên tiếng Anh + chuyên ngành (không JS). */
function ProgramItem({ p }: { p: PublicProgram }) {
  const ext = (url: string | null, label: string) =>
    url ? (
      <a href={url} target="_blank" rel="noopener noreferrer" className={linkClass}>
        {label} <ExternalLink className="size-3" aria-hidden="true" />
        <span className="sr-only">ngành {p.name} (mở tab mới)</span>
      </a>
    ) : null;
  return (
    <li className="border-b py-2">
      <p className="text-sm leading-snug font-medium">{p.name}</p>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
        <span className="font-mono text-muted-foreground">{p.code}</span>
        {p.hasCurriculum ? (
          <Link href={`/chuong-trinh-dao-tao/${p.code}`} className="rounded-full bg-primary-subtle px-2 py-0.5 font-medium text-primary hover:underline">
            Xem dạng cây
          </Link>
        ) : (
          ext(p.curriculumUrl, "CTĐT (PDF)")
        )}
        {ext(p.decisionUrl, "Quyết định")}
        {(p.specializations.length > 0 || p.nameEn) && (
          <details>
            <summary className="w-fit cursor-pointer rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
              {p.specializations.length > 0 ? `${p.specializations.length} chuyên ngành` : "Tên tiếng Anh"}
            </summary>
            <div className="mt-1 space-y-1 text-muted-foreground">
              {p.nameEn && <p lang="en">{p.nameEn}</p>}
              {p.specializations.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-4">
                  {p.specializations.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        )}
      </div>
    </li>
  );
}
