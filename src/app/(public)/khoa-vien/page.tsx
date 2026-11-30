import { Building2, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { listFaculties } from "@/server/services/public.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Khoa/Viện" };

const GROUPS = [
  { type: "khoa", label: "Khoa" },
  { type: "vien", label: "Viện" },
  { type: "trung-tam", label: "Trung tâm" },
] as const;

/** KHOA / VIỆN / TRUNG TÂM — dữ liệu công khai của trường; khoa có ngành trong hệ thống → liên kết CTĐT. */
export default async function FacultiesPage() {
  const faculties = await listFaculties();
  return (
    <PageTransition>
      <div className="mx-auto max-w-7xl space-y-10 px-4 py-10 sm:px-6">
        <header className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Khoa, viện, trung tâm</h1>
          <p className="text-sm text-muted-foreground">{faculties.length} đơn vị đào tạo của Trường ĐH Nguyễn Tất Thành. Nguồn: Phòng Quản lý Đào tạo.</p>
        </header>
        {GROUPS.map((g) => {
          const list = faculties.filter((f) => f.type === g.type);
          if (list.length === 0) return null;
          return (
            <section key={g.type} aria-labelledby={`nhom-${g.type}`} className="space-y-3">
              <h2 id={`nhom-${g.type}`} className="text-base font-semibold">
                {g.label} <span className="font-normal text-muted-foreground">({list.length})</span>
              </h2>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((f) => (
                  <li key={f.slug} className="flex flex-col gap-3 rounded-2xl border bg-surface p-5 shadow-sm">
                    <div className="flex gap-3">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-subtle text-primary">
                        <Building2 className="size-5" aria-hidden="true" />
                      </span>
                      <p className="font-semibold leading-snug">{f.name}</p>
                    </div>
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
                      <a href={f.website} target="_blank" rel="noopener noreferrer" className="mt-auto inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary">
                        Website đơn vị <ExternalLink className="size-3.5" aria-hidden="true" />
                        <span className="sr-only">(mở tab mới)</span>
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </PageTransition>
  );
}
