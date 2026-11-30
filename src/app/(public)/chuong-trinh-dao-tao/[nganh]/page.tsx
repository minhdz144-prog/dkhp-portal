import { ArrowLeft, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Kicker } from "@/components/brand/editorial";
import { CurriculumMap } from "@/components/features/curriculum/curriculum-map";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { courseColorClass } from "@/lib/course-color";
import { cn } from "@/lib/utils";
import { getPublicCurriculum } from "@/server/services/public.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export async function generateMetadata({ params }: PageProps<"/chuong-trinh-dao-tao/[nganh]">): Promise<Metadata> {
  const { nganh } = await params;
  const c = await getPublicCurriculum(nganh);
  return { title: c ? `CTĐT ${c.majorName}` : "Chương trình đào tạo" };
}

/**
 * CTĐT CÔNG KHAI: bản đồ tuyến (T5.03 — tiên quyết là đường nối, tô chuỗi tiên quyết dài nhất)
 * + danh sách theo học kỳ (bấm mã tiên quyết để nhảy tới học phần; dùng khi in).
 */
export default function CurriculumTreePage({ params }: PageProps<"/chuong-trinh-dao-tao/[nganh]">) {
  return (
    <PageTransition>
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <Suspense fallback={<Skeleton className="h-[32rem] w-full rounded-xl" />}>
          <Tree params={params} />
        </Suspense>
      </div>
    </PageTransition>
  );
}

async function Tree({ params }: { params: PageProps<"/chuong-trinh-dao-tao/[nganh]">["params"] }) {
  const { nganh } = await params;
  const c = await getPublicCurriculum(nganh);
  if (!c) notFound();
  const totalCourses = c.semesters.reduce((n, s) => n + s.courses.length, 0);

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" render={<Link href="/chuong-trinh-dao-tao" />}>
        <ArrowLeft className="size-4" aria-hidden="true" /> Chương trình đào tạo
      </Button>
      <header className="space-y-2">
        <Kicker>Mã ngành {c.majorCode}</Kicker>
        <h1 className="text-4xl leading-tight font-semibold sm:text-5xl">{c.majorName}</h1>
        <p className="text-sm text-muted-foreground tabular-nums">
          Khóa {c.cohort} · {c.semesters.length} học kỳ · {totalCourses} học phần · {c.totalCredits} tín chỉ
        </p>
      </header>
      {c.source === "mo-phong" && (
        <p className="rounded-lg bg-warning-subtle px-4 py-3 text-sm">
          Danh sách học phần chỉ mang tính <strong>tham khảo</strong> (trường công bố CTĐT chính thức dạng PDF) — không phải số liệu chính thức.
          {c.officialUrl && (
            <>
              {" "}
              <a href={c.officialUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-primary underline-offset-2 hover:underline">
                CTĐT chính thức <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            </>
          )}
        </p>
      )}

      <section aria-labelledby="ban-do" className="space-y-4 print:hidden">
        <h2 id="ban-do" className="border-b-2 border-foreground pb-2 text-2xl font-semibold">
          Bản đồ tuyến
        </h2>
        <CurriculumMap
          mode="public"
          courses={c.semesters.flatMap((s) =>
            s.courses.map((x) => ({ code: x.code, name: x.name, credits: x.credits, prerequisites: x.prerequisites, status: "planned" as const, suggested: s.index, type: x.type === "tu-chon" ? ("tu-chon" as const) : ("bat-buoc" as const) })),
          )}
          currentIndex={null}
          maxCredits={25}
          totalCredits={c.totalCredits}
          cohort={c.cohort}
        />
      </section>

      <h2 className="border-b-2 border-foreground pb-2 text-2xl font-semibold">Danh sách theo học kỳ</h2>
      <ol className="relative space-y-4 border-l-2 border-border pl-6">
        {c.semesters.map((s) => (
          <li key={s.index} className="relative">
            <span className="absolute top-3 -left-[33px] flex size-4 rounded-full border-2 border-primary bg-background" aria-hidden="true" />
            <section className="rounded-2xl border bg-surface" aria-labelledby={`hk-${s.index}`}>
              <h3 id={`hk-${s.index}`} className="border-b px-4 py-3 text-sm font-semibold">
                Học kỳ {s.index} <span className="font-normal text-muted-foreground tabular-nums">· {s.credits} tín chỉ</span>
              </h3>
              <ul className="divide-y">
                {s.courses.map((course) => (
                  <li key={course.code} id={`hp-${course.code}`} className="flex scroll-mt-24 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm target:bg-primary-subtle">
                    <span className={cn("size-2.5 shrink-0 rounded-full", courseColorClass(course.code))} aria-hidden="true" />
                    <span className="w-16 font-mono text-xs text-muted-foreground">{course.code}</span>
                    <span className="min-w-0 flex-1">
                      {course.name}
                      {course.type === "tu-chon" && <span className="ml-1 text-xs text-muted-foreground">(tự chọn)</span>}
                      {course.prerequisites.length > 0 && (
                        <span className="block text-xs text-muted-foreground">
                          Tiên quyết:{" "}
                          {course.prerequisites.map((p, i) => (
                            <span key={p}>
                              {i > 0 && ", "}
                              <a href={`#hp-${p}`} className="font-mono text-primary underline-offset-2 hover:underline">
                                {p}
                              </a>
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                    <span className="text-muted-foreground tabular-nums">{course.credits} TC</span>
                  </li>
                ))}
              </ul>
            </section>
          </li>
        ))}
      </ol>
    </div>
  );
}
