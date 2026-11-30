import { Check, Clock, ExternalLink, Route, RotateCcw } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/features/common/empty-state";
import { CurriculumMap, type MapCourse } from "@/components/features/curriculum/curriculum-map";
import { PageHeader } from "@/components/features/shell/page-header";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requirePageUser } from "@/lib/auth-guard";
import { cn } from "@/lib/utils";
import { getCurriculumProgress, type ProgressCourse } from "@/server/services/transcript.service";
import { PageTransition } from "@/components/features/shell/page-transition";

export const metadata: Metadata = { title: "Tiến độ chương trình đào tạo" };

const STATUS: Record<
  ProgressCourse["status"],
  { label: string; icon: typeof Check; className: string }
> = {
  passed: { label: "Đã đạt", icon: Check, className: "bg-success-subtle text-success" },
  studying: { label: "Đang học", icon: Clock, className: "bg-info-subtle text-info" },
  failed: { label: "Cần học lại", icon: RotateCcw, className: "bg-danger-subtle text-destructive" },
  planned: { label: "Chưa học", icon: Route, className: "bg-surface-muted text-muted-foreground" },
};

/**
 * TIẾN ĐỘ CTĐT — tab "Bản đồ tuyến" (T5.03: lộ trình tốt nghiệp, chuỗi găng, mô phỏng nếu rớt)
 * + tab "Danh sách" (T3.02: cây theo học kỳ, trạng thái từng học phần, % tín chỉ).
 */
export default async function CurriculumProgressPage() {
  const user = await requirePageUser("student"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  const p = await getCurriculumProgress(user);
  if (!p) {
    return (
      <PageTransition>
        <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
          <PageHeader icon={Route} title="Chương trình đào tạo" />
          <EmptyState
            icon={Route}
            title="Chưa có chương trình đào tạo"
            description="Chưa có CTĐT cho ngành và khóa của bạn. Vui lòng liên hệ Phòng Đào tạo."
          />
        </div>
      </PageTransition>
    );
  }
  const percent = Math.min(100, Math.round((p.earnedCredits / p.totalCredits) * 100));
  const mapCourses: MapCourse[] = p.semesters.flatMap((s) =>
    s.courses.map((c) => ({
      code: c.code,
      name: c.name,
      credits: c.credits,
      prerequisites: c.prerequisites,
      status: c.status,
      suggested: s.index,
      type: c.type,
    })),
  );

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <PageHeader icon={Route} title="Chương trình đào tạo" description={p.name} />

        {p.source === "mo-phong" && (
          <p className="rounded-lg bg-warning-subtle px-4 py-3 text-sm">
            Danh sách học phần chỉ mang tính <strong>tham khảo</strong> (trường công bố CTĐT chính thức
            dạng PDF) — không phải số liệu chính thức.
            {p.officialUrl && (
              <>
                {" "}
                <a
                  href={p.officialUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-primary underline-offset-2 hover:underline"
                >
                  Xem CTĐT chính thức <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              </>
            )}
          </p>
        )}

        <Tabs defaultValue="ban-do">
          <TabsList>
            <TabsTrigger value="ban-do">Bản đồ tuyến</TabsTrigger>
            <TabsTrigger value="danh-sach">Danh sách</TabsTrigger>
          </TabsList>
          <TabsContent value="ban-do" className="mt-6">
            <CurriculumMap
              courses={mapCourses}
              currentIndex={p.currentIndex}
              maxCredits={p.maxCredits}
              totalCredits={p.totalCredits}
              cohort={p.cohort}
              mode="student"
            />
          </TabsContent>
          <TabsContent value="danh-sach" className="mt-6 space-y-6">
            <section className="rounded-2xl border bg-surface p-5" aria-label="Tiến độ tích lũy">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <p className="text-sm text-muted-foreground">Tín chỉ đã tích lũy</p>
                <p className="text-2xl font-bold tabular-nums">
                  {p.earnedCredits}
                  <span className="text-base font-normal text-muted-foreground">
                    {" "}
                    / {p.totalCredits} TC · {percent}%
                  </span>
                </p>
              </div>
              <div
                className="mt-3 h-3 overflow-hidden rounded-full bg-surface-muted"
                role="progressbar"
                aria-valuenow={percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Phần trăm tín chỉ đã tích lũy"
              >
                <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
              </div>
              <ul className="mt-4 flex flex-wrap gap-2 text-xs">
                {Object.entries(STATUS).map(([k, v]) => (
                  <li
                    key={k}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-1",
                      v.className,
                    )}
                  >
                    <v.icon className="size-3.5" aria-hidden="true" /> {v.label}
                  </li>
                ))}
              </ul>
            </section>

            <ol className="relative space-y-4 border-l-2 border-border pl-6">
              {p.semesters.map((s) => {
                const isCurrent = s.index === p.currentIndex;
                return (
                  <li key={s.index} className="relative">
                    <span
                      className={cn(
                        "absolute top-3 -left-[33px] flex size-4 items-center justify-center rounded-full border-2 bg-background",
                        isCurrent
                          ? "border-primary bg-primary"
                          : s.courses.every((c) => c.status === "passed")
                            ? "border-success bg-success"
                            : "border-border",
                      )}
                      aria-hidden="true"
                    />
                    <section
                      className={cn(
                        "rounded-2xl border bg-surface",
                        isCurrent && "border-primary shadow-sm",
                      )}
                      aria-labelledby={`hk-${s.index}`}
                    >
                      <h2
                        id={`hk-${s.index}`}
                        className="flex flex-wrap items-center gap-2 border-b px-4 py-3 text-sm font-semibold"
                      >
                        Học kỳ {s.index}
                        <span className="font-normal text-muted-foreground tabular-nums">
                          · {s.credits} tín chỉ
                        </span>
                        {isCurrent && (
                          <Badge className="bg-primary text-primary-foreground">
                            Học kỳ hiện tại
                          </Badge>
                        )}
                      </h2>
                      <ul className="divide-y">
                        {s.courses.map((c) => {
                          const st = STATUS[c.status];
                          return (
                            <li
                              key={c.code}
                              className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm"
                            >
                              <span className="w-16 font-mono text-xs text-muted-foreground">
                                {c.code}
                              </span>
                              <span className="min-w-0 flex-1">
                                {c.name}
                                {c.type === "tu-chon" && (
                                  <span className="ml-1 text-xs text-muted-foreground">
                                    (tự chọn)
                                  </span>
                                )}
                                {c.prerequisites.length > 0 && (
                                  <span className="block text-xs text-muted-foreground">
                                    Tiên quyết: {c.prerequisites.join(", ")}
                                  </span>
                                )}
                              </span>
                              <span className="w-10 text-right text-muted-foreground tabular-nums">
                                {c.credits} TC
                              </span>
                              <span
                                className={cn(
                                  "inline-flex w-32 items-center justify-center gap-1 rounded-full px-2 py-0.5 text-xs",
                                  st.className,
                                )}
                              >
                                <st.icon className="size-3.5" aria-hidden="true" />
                                {st.label}
                                {c.bestScore !== null && ` · ${c.bestScore}`}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  </li>
                );
              })}
            </ol>
          </TabsContent>
        </Tabs>
      </div>
    </PageTransition>
  );
}
