"use client";

import { CheckCircle2, CircleAlert, Search, SearchX, Send, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { estimateTuition, formatVnd } from "@/lib/tuition";
import { cn } from "@/lib/utils";
import { cancelEnrollmentAction, joinWaitlistAction, leaveWaitlistAction, registerClassAction } from "@/server/actions/enrollment";
import { dayLabel, evaluateRegistration, type EnrolledSection, type RuleViolation } from "@/server/rules";
import type { BoardCourse, BoardSection, RegistrationBoard as BoardData } from "@/server/services/registration-board.service";
import { WeekTimetable } from "@/components/features/timetable/week-timetable";
import { AutoSchedule } from "./auto-schedule";
import { buildTimetable, creditSummary } from "./board-model";
import { BLOCKING, OfferingCard, VIOLATION_LABEL, type SectionView } from "./offering-card";
import { PeriodBanner } from "./period-banner";

/**
 * MÀN HÌNH ĐĂNG KÝ HỌC PHẦN (T2.03).
 *
 * "Xem trước" chạy CHÍNH các luật thuần của server (`evaluateRegistration`) ngay trên trình duyệt:
 * chọn lớp nào là thấy ngay trùng lịch / thiếu tiên quyết / vượt tín chỉ + thời khóa biểu tạm.
 * Khi gửi, server kiểm tra LẠI toàn bộ trong transaction (registerClassAction) — kết quả cuối cùng do server quyết.
 * Sĩ số tự làm mới mỗi 30 giây khi tab đang mở (router.refresh giữ nguyên lựa chọn đang có).
 *
 * Bố cục v3 (T7.03): ≥ 1280px chia đôi — trái: lọc + danh sách lớp; phải (dính): TKB xem trước + tổng tín chỉ + nút
 * chính duy nhất. < 1280px: tab "Thời khóa biểu" + thanh tín chỉ dính đáy như trước. Mỗi thứ chỉ 1 bản trong DOM
 * (cột phải là `display: contents` dưới xl → aside + thanh là con trực tiếp của khối, thanh vẫn dính suốt danh sách).
 */

type Result = { sectionId: string; code: string; ok: boolean; message: string };
const REFRESH_MS = 30_000;
/** = Tailwind `xl` (bố cục chia đôi) */
const XL_QUERY = "(min-width: 80rem)";
const NONE: ReadonlySet<string> = new Set();

export function RegistrationBoard({ data }: { data: BoardData }) {
  const router = useRouter();
  const [planned, setPlanned] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [onlyPlan, setOnlyPlan] = useState(() => data.courses.some((c) => c.inPlan));
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [day, setDay] = useState<number | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [toCancel, setToCancel] = useState<BoardSection | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  /** lớp vừa đăng ký thành công ở lần gửi gần nhất → đánh dấu trên TKB xem trước (T7.03) */
  const [justEnrolled, setJustEnrolled] = useState<ReadonlySet<string>>(NONE);
  const resultsRef = useRef<HTMLElement>(null);
  /** hộp thoại xác nhận đóng VÌ vừa gửi xong (không phải "Xem lại") */
  const submittedRef = useRef(false);
  const [tab, setTab] = useState("chon");
  const [pending, startTransition] = useTransition();

  const isOpen = data.period.kind === "open";
  const canCancel = data.period.kind === "open" ? data.period.canCancel : data.period.kind !== "upcoming" && data.period.canCancel;
  const limits = { minCredits: data.semester.minCredits, maxCredits: data.semester.maxCredits };

  // Làm mới sĩ số định kỳ khi đợt đang mở và tab đang hiển thị
  useEffect(() => {
    if (!isOpen) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [isOpen, router]);

  // Tab "Thời khóa biểu" chỉ có dưới xl → kéo cửa sổ rộng ra khi đang ở tab đó thì về "Chọn lớp"
  useEffect(() => {
    const mq = window.matchMedia(XL_QUERY);
    const onChange = () => {
      if (mq.matches) setTab((t) => (t === "tkb" ? "chon" : t));
    };
    onChange(); // trang hiện lại từ <Activity> sau khi cửa sổ đổi cỡ → effect gắn lại, kiểm ngay
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Có kết quả gửi mới → focus khối kết quả (trình đọc màn hình đọc ngay; hộp thoại đóng cũng trả focus về đây — finalFocus)
  useEffect(() => {
    if (results.length > 0) resultsRef.current?.focus();
  }, [results]);

  // ---------- chỉ mục ----------
  const { sectionById, courseById } = useMemo(() => {
    const sectionById = new Map<string, BoardSection>();
    const courseById = new Map<string, BoardCourse>();
    for (const c of data.courses) {
      courseById.set(c.id, c);
      for (const s of c.sections) sectionById.set(s.id, s);
    }
    return { sectionById, courseById };
  }, [data.courses]);

  const enrolledIds = useMemo(() => new Set(data.enrolledSectionIds), [data.enrolledSectionIds]);
  // Lớp vừa đăng ký thành công (sau refresh) → bỏ khỏi danh sách "đang chọn"
  const plannedIds = useMemo(() => planned.filter((id) => !enrolledIds.has(id) && sectionById.has(id)), [planned, enrolledIds, sectionById]);

  const toEnrolledSection = (s: BoardSection): EnrolledSection => {
    const c = courseById.get(s.courseId)!;
    return { classSectionId: s.id, classCode: s.code, courseId: c.id, courseName: c.name, credits: c.credits, schedule: s.schedule };
  };
  const scores = useMemo(() => new Map(Object.entries(data.prerequisiteScores)), [data.prerequisiteScores]);
  const enrolledSections = useMemo(() => data.enrolledSectionIds.map((id) => sectionById.get(id)).filter((s): s is BoardSection => Boolean(s)), [data.enrolledSectionIds, sectionById]);

  /** Chạy luật 2–6 cho 1 lớp so với: lớp đã đăng ký + các lớp đang chọn KHÁC (trừ lớp cùng học phần — chọn sẽ thay thế). */
  const evaluate = (s: BoardSection, others: BoardSection[]): RuleViolation[] => {
    const c = courseById.get(s.courseId)!;
    return evaluateRegistration({
      section: { id: s.id, code: s.code, courseId: c.id, courseCode: c.code, courseName: c.name, credits: c.credits, capacity: s.capacity, enrolledCount: s.enrolledCount, status: s.status, schedule: s.schedule },
      prerequisites: c.prerequisites,
      scores,
      enrolled: others.map(toEnrolledSection),
      limits,
    });
  };

  const plannedSections = plannedIds.map((id) => sectionById.get(id)!);
  const plannedViolations = new Map(
    plannedSections.map((s) => [s.id, evaluate(s, [...enrolledSections, ...plannedSections.filter((p) => p.id !== s.id && p.courseId !== s.courseId)])]),
  );

  const { enrolledCredits, plannedCredits, total: totalCredits, overMax, belowMin } = creditSummary({ enrolled: enrolledSections, planned: plannedSections, limits, courseById });
  const tuitionPrice = data.semester.tuitionPerCredit;
  const prereqMet = Object.fromEntries(
    data.courses.flatMap((c) => c.prerequisites).map((p) => [p.courseId, (scores.get(p.courseId) ?? -1) >= p.minScore]),
  );

  // ---------- lọc ----------
  const q = query.trim().toLowerCase();
  const visibleCourses = data.courses
    .filter((c) => !onlyPlan || c.inPlan || c.sections.some((s) => enrolledIds.has(s.id)))
    .filter((c) => !q || c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
    .map((c) => {
      const sections: SectionView[] = c.sections
        .filter((s) => day === null || s.schedule.some((x) => x.dayOfWeek === day))
        .filter((s) => !onlyAvailable || s.enrolledCount < s.capacity || enrolledIds.has(s.id))
        .map((s) => {
          const state = enrolledIds.has(s.id) ? "enrolled" : plannedIds.includes(s.id) ? "planned" : "available";
          const others = [...enrolledSections.filter((e) => e.id !== s.id), ...plannedSections.filter((p) => p.id !== s.id && p.courseId !== s.courseId)];
          return { ...s, state, violations: state === "enrolled" ? [] : evaluate(s, others) };
        });
      return { course: c, sections };
    })
    .filter((x) => x.sections.length > 0);

  // ---------- thời khóa biểu xem trước ----------
  const timetable = buildTimetable({ enrolled: enrolledSections, planned: plannedSections, plannedViolations, justEnrolled, courseById });

  // ---------- hành động ----------
  const toggle = (sectionId: string) => {
    const s = sectionById.get(sectionId);
    if (!s) return;
    setJustEnrolled(NONE);
    setPlanned((prev) =>
      prev.includes(sectionId)
        ? prev.filter((id) => id !== sectionId)
        : // chọn lớp khác của cùng học phần → thay thế
          [...prev.filter((id) => sectionById.get(id)?.courseId !== s.courseId), sectionId],
    );
  };

  const submit = () =>
    startTransition(async () => {
      const out: Result[] = [];
      // Gửi TUẦN TỰ theo thứ tự đã chọn — mỗi lớp là 1 transaction độc lập; kết quả từng lớp hiển thị riêng
      for (const s of plannedSections) {
        const res = await registerClassAction(s.id);
        out.push({ sectionId: s.id, code: s.code, ok: res.ok, message: res.ok ? `Đã đăng ký · tổng ${res.data.totalCredits} tín chỉ` : res.error });
      }
      submittedRef.current = true;
      setResults(out);
      const okIds = out.filter((r) => r.ok).map((r) => r.sectionId);
      setJustEnrolled(new Set(okIds));
      setConfirmOpen(false);
      const okCount = okIds.length;
      // Màn hẹp: TKB nằm trong tab → tự mở để thấy lớp vừa đăng ký (≥ xl đã hiện sẵn bên phải)
      if (okCount > 0 && !window.matchMedia(XL_QUERY).matches) setTab("tkb");
      setPlanned((prev) => prev.filter((id) => !out.some((r) => r.ok && r.sectionId === id)));
      if (okCount === out.length) toast.success(`Đăng ký thành công ${okCount} lớp`);
      else toast.warning(`Thành công ${okCount}/${out.length} lớp`, { description: "Xem lý do các lớp bị từ chối ở đầu trang." });
      router.refresh();
    });

  const confirmCancel = () =>
    startTransition(async () => {
      if (!toCancel) return;
      const res = await cancelEnrollmentAction(toCancel.id);
      if (res.ok) {
        toast.success(`Đã hủy lớp ${res.data.classCode}`, {
          description: res.data.belowMinCredits ? `Còn ${res.data.totalCredits} tín chỉ — dưới mức tối thiểu ${res.data.minCredits}.` : `Còn ${res.data.totalCredits} tín chỉ.`,
        });
        setToCancel(null);
        router.refresh();
      } else {
        toast.error("Chưa hủy được", { description: res.error });
      }
    });

  /** Áp dụng phương án xếp tự động (T5.04): thay các lớp đang chọn của những học phần đó, rồi mở TKB xem trước */
  const applySchedule = (sectionIds: string[]) => {
    const courses = new Set(sectionIds.map((id) => sectionById.get(id)?.courseId));
    setPlanned((prev) => [...prev.filter((id) => !courses.has(sectionById.get(id)?.courseId)), ...sectionIds]);
    setJustEnrolled(NONE);
    if (!window.matchMedia(XL_QUERY).matches) setTab("tkb"); // ≥ xl: TKB xem trước đã hiện sẵn bên phải
    toast.success(`Đã đưa ${sectionIds.length} lớp vào danh sách đang chọn`, { description: "Kiểm tra thời khóa biểu rồi bấm Đăng ký để gửi." });
  };

  // ---------- danh sách chờ (T5.05) ----------
  const waitlist = Object.fromEntries(data.myWaitlist.map((w) => [w.sectionId, { position: w.position, total: w.total }]));
  const joinWaitlist = (s: BoardSection) =>
    startTransition(async () => {
      const res = await joinWaitlistAction(s.id);
      if (!res.ok) toast.error("Chưa vào được danh sách chờ", { description: res.error });
      else if (res.data.position === 0) toast.success(`Có chỗ trống — bạn đã được đăng ký lớp ${res.data.classCode}`);
      else toast.success(`Đã vào danh sách chờ lớp ${res.data.classCode}`, { description: `Vị trí ${res.data.position}/${res.data.total}. Có người hủy là bạn được đăng ký tự động và nhận thông báo.` });
      router.refresh();
    });
  const leaveWaitlist = (s: BoardSection) =>
    startTransition(async () => {
      const res = await leaveWaitlistAction(s.id);
      if (res.ok) toast.success(`Đã rời danh sách chờ lớp ${res.data.classCode}`);
      else toast.error("Chưa rời được danh sách chờ", { description: res.error });
      router.refresh();
    });

  const days = [2, 3, 4, 5, 6, 7, 8];
  const hasBlocking = plannedSections.some((s) => plannedViolations.get(s.id)?.some((v) => BLOCKING.includes(v.code)));
  /**
   * Hộp thoại xác nhận đóng sau khi gửi → focus KHỐI kết quả. Base UI mặc định trả focus về nút mở hộp thoại; nếu đưa
   * phần tử tabIndex=-1 thì nó lại focus nút đầu tiên BÊN TRONG ("Ẩn") — đo bằng focusin ở E2E → tự focus rồi trả false.
   */
  const focusResultsOnClose = () => {
    const el = resultsRef.current;
    if (!el || !submittedRef.current) return true; // đóng mà không gửi (Xem lại) → về nút mở như mặc định
    submittedRef.current = false;
    el.focus();
    return false;
  };
  const okResults = results.filter((r) => r.ok).length;
  const allOk = okResults === results.length;

  return (
    <div className="space-y-5">
      <PeriodBanner state={data.period} serverNow={data.serverNow} />

      {results.length > 0 && (
        <section
          ref={resultsRef}
          tabIndex={-1}
          aria-live="polite"
          aria-label="Kết quả đăng ký"
          className={cn("rounded-2xl border p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring", allOk ? "border-success/30 bg-success-subtle" : "border-warning/40 bg-warning-subtle")}
        >
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              {allOk ? <CheckCircle2 className="size-4 text-success" aria-hidden="true" /> : <CircleAlert className="size-4 text-warning" aria-hidden="true" />}
              {allOk ? `Đăng ký thành công ${okResults} lớp` : `Thành công ${okResults}/${results.length} lớp — xem lý do bên dưới`}
            </h2>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setResults([]);
                setJustEnrolled(NONE);
              }}
            >
              Ẩn
            </Button>
          </div>
          <ul className="space-y-1.5">
            {results.map((r) => (
              <li key={r.sectionId} className="flex gap-2 text-sm">
                {r.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />}
                <span>
                  <span className="font-mono font-semibold">{r.code}</span> — {r.message}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="space-y-5 xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(22rem,26rem)] xl:items-start xl:gap-6 xl:space-y-0">
      <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="min-w-0">
        <TabsList className="w-full overflow-x-auto sm:w-auto">
          <TabsTrigger value="chon">Chọn lớp</TabsTrigger>
          <TabsTrigger value="xep">Xếp tự động</TabsTrigger>
          <TabsTrigger value="tkb" className="xl:hidden">
            Thời khóa biểu ({enrolledSections.length + plannedSections.length})
          </TabsTrigger>
          <TabsTrigger value="da-dang-ky">Đã đăng ký ({enrolledSections.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="chon" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2" data-guide="dang-ky.loc">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm mã hoặc tên học phần…" className="pl-9" aria-label="Tìm học phần" />
            </div>
            <FilterChip active={onlyPlan} onClick={() => setOnlyPlan((v) => !v)}>Kế hoạch học kỳ này</FilterChip>
            <FilterChip active={onlyAvailable} onClick={() => setOnlyAvailable((v) => !v)}>Còn chỗ</FilterChip>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Lọc theo thứ">
              {days.map((d) => (
                <FilterChip key={d} active={day === d} onClick={() => setDay((cur) => (cur === d ? null : d))}>
                  {d === 8 ? "CN" : `T${d}`}
                </FilterChip>
              ))}
            </div>
          </div>

          {visibleCourses.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card px-6 py-12 text-center">
              <SearchX className="size-8 text-muted-foreground" aria-hidden="true" />
              <p className="font-semibold">Không có lớp phù hợp bộ lọc</p>
              <Button
                variant="outline"
                onClick={() => {
                  setQuery("");
                  setOnlyPlan(false);
                  setOnlyAvailable(false);
                  setDay(null);
                }}
              >
                Xóa bộ lọc
              </Button>
            </div>
          ) : (
            <div className="grid gap-4">
              {visibleCourses.map(({ course, sections }) => (
                <OfferingCard
                  key={course.id}
                  course={course}
                  sections={sections}
                  prereqMet={prereqMet}
                  onToggle={toggle}
                  onCancel={setToCancel}
                  canCancel={canCancel}
                  waitlist={waitlist}
                  onJoinWaitlist={joinWaitlist}
                  onLeaveWaitlist={leaveWaitlist}
                  canWaitlist={isOpen && !pending}
                />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="xep" className="mt-4">
          <AutoSchedule courses={data.courses} enrolledSections={enrolledSections} enrolledCredits={enrolledCredits} maxCredits={limits.maxCredits} onApply={applySchedule} />
        </TabsContent>

        {/* TKB chỉ có 1 bản trong DOM — nằm ở cột phải (aside bên dưới); dưới xl tab này làm aside hiện ra */}
        <TabsContent value="tkb" className="xl:hidden">
          <p className="sr-only">Thời khóa biểu xem trước hiển thị ngay bên dưới.</p>
        </TabsContent>

        <TabsContent value="da-dang-ky" className="mt-4">
          {enrolledSections.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">Bạn chưa đăng ký lớp nào trong học kỳ này.</p>
          ) : (
            <ul className="divide-y rounded-2xl border bg-surface shadow-xs">
              {enrolledSections.map((s) => {
                const c = courseById.get(s.courseId)!;
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 p-4">
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-medium">
                        <span className="font-mono">{s.code}</span> · {c.name}
                      </p>
                      <p className="text-muted-foreground tabular-nums">
                        {c.credits} TC · {s.schedule.map((x) => `${dayLabel(x.dayOfWeek)} tiết ${x.startPeriod}–${x.endPeriod}${x.room ? ` (${x.room})` : ""}`).join("; ")}
                      </p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => setToCancel(s)} disabled={!canCancel}>
                      Hủy đăng ký
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          {!canCancel && enrolledSections.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Đã hết hạn hủy đăng ký.</p>}
        </TabsContent>
      </Tabs>

      {/* ---------- Cột phải (≥ xl, dính): TKB xem trước + tổng tín chỉ + nút chính. Dưới xl: `contents` → như cũ ---------- */}
      <div className="contents xl:sticky xl:top-20 xl:flex xl:max-h-[calc(100dvh-6rem)] xl:flex-col xl:gap-3 xl:self-start">
        <aside
          aria-label="Thời khóa biểu xem trước"
          className={cn(
            "space-y-3 max-xl:mt-4 xl:flex xl:min-h-0 xl:flex-1 xl:flex-col xl:rounded-2xl xl:border xl:bg-surface xl:p-3 xl:shadow-xs",
            tab !== "tkb" && "max-xl:hidden",
          )}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 className="text-sm font-semibold">Thời khóa biểu xem trước</h2>
            <p className="text-xs text-muted-foreground tabular-nums">
              {enrolledSections.length} đã đăng ký · {plannedSections.length} đang chọn
            </p>
          </div>
          <ul className="flex flex-wrap gap-1.5 text-xs text-muted-foreground" aria-label="Chú thích thời khóa biểu">
            <li className="rounded-full border px-2 py-0.5">Viền liền: đã đăng ký</li>
            <li className="rounded-full border border-dashed border-primary px-2 py-0.5">Nét đứt xanh: đang chọn</li>
            <li className="rounded-full border border-dashed border-destructive px-2 py-0.5">Nét đứt đỏ: trùng lịch</li>
          </ul>
          <div className="xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
            <WeekTimetable items={timetable} density="compact" emptyText="Chưa đăng ký hoặc chọn lớp nào." />
          </div>
        </aside>

        {/* Thanh tín chỉ + nút chính: dưới xl dính đáy (trên bottom nav ở mobile); ≥ xl nằm cuối cột phải.
            Gđ 16 (A1): từ md chừa 5rem bên phải cho nút nổi "Hỏi Trợ lý AI" (góc phải dưới) → không đè nút Đăng ký */}
        <section aria-label="Tổng tín chỉ" className="sticky bottom-20 z-20 max-xl:mt-5 md:bottom-4 xl:static">
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-surface/95 p-3 shadow-lg backdrop-blur sm:p-4 md:pr-20 xl:shadow-sm">
          <div className="min-w-0 flex-1">
            <p className="text-sm">
              <span className={cn("text-lg font-bold tabular-nums", overMax && "text-destructive")}>{totalCredits}</span>
              <span className="text-muted-foreground tabular-nums"> / {limits.maxCredits} tín chỉ</span>
              {plannedCredits > 0 && <span className="text-muted-foreground"> (đang chọn +{plannedCredits})</span>}
            </p>
            <p className={cn("text-xs", overMax ? "text-destructive" : belowMin ? "text-warning" : "text-muted-foreground")}>
              {overMax
                ? `Vượt mức tối đa ${limits.maxCredits} tín chỉ — bỏ bớt lớp.`
                : belowMin
                  ? `Dưới mức tối thiểu ${limits.minCredits} tín chỉ (được phép, nhưng nên đăng ký đủ).`
                  : `Trong giới hạn ${limits.minCredits}–${limits.maxCredits} tín chỉ.`}
            </p>
            {/* Gđ 14 — chỉ khi học kỳ đã công bố đơn giá. Tín chỉ = đã đăng ký + đang chọn (cùng `creditSummary`). Không
                `aria-live`: thanh tín chỉ đã có thông báo riêng (tránh đọc 2 lần). Điện thoại: 1 dòng ≈ để không đẩy nút. */}
            {tuitionPrice !== undefined && (
              <p className="text-xs text-muted-foreground tabular-nums" data-testid="hoc-phi-tam-tinh">
                <span className="max-sm:hidden">
                  Học phí tạm tính: <span className="whitespace-nowrap">{totalCredits} TC × {formatVnd(tuitionPrice)}</span> ={" "}
                  <span className="font-medium whitespace-nowrap text-foreground">{formatVnd(estimateTuition(totalCredits, tuitionPrice))}</span>{" "}
                  <span className="whitespace-nowrap">(tham khảo)</span>
                </span>
                <span className="sm:hidden">
                  Học phí ≈ <span className="font-medium text-foreground">{formatVnd(estimateTuition(totalCredits, tuitionPrice))}</span>
                </span>
              </p>
            )}
          </div>
          <Button size="lg" data-guide="dang-ky.gui" disabled={plannedSections.length === 0 || !isOpen || pending} onClick={() => {
              submittedRef.current = false; // chỉ lần gửi của CHÍNH lần mở này mới chuyển focus vào kết quả
              setConfirmOpen(true);
            }} title={isOpen ? undefined : "Chưa đến/đã hết thời gian đăng ký"}>
            <Send className="size-4" aria-hidden="true" />
            {plannedSections.length > 0 ? `Đăng ký ${plannedSections.length} lớp` : "Đăng ký"}
          </Button>
        </div>
        </section>
      </div>
      </div>

      {/* ---------- Xác nhận trước khi gửi ---------- */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-lg" finalFocus={focusResultsOnClose}>
          <DialogHeader>
            <DialogTitle>Xác nhận đăng ký {plannedSections.length} lớp</DialogTitle>
            <DialogDescription>Hệ thống sẽ kiểm tra lại từng lớp tại thời điểm gửi (sĩ số có thể thay đổi).</DialogDescription>
          </DialogHeader>
          <ul className="max-h-72 space-y-2 overflow-y-auto">
            {plannedSections.map((s) => {
              const c = courseById.get(s.courseId)!;
              const v = plannedViolations.get(s.id) ?? [];
              return (
                <li key={s.id} className="rounded-xl border p-3 text-sm">
                  <p className="font-medium">
                    <span className="font-mono">{s.code}</span> · {c.name} <span className="text-muted-foreground tabular-nums">({c.credits} TC)</span>
                  </p>
                  {v.map((x) => (
                    <p key={x.code} className="mt-1 flex gap-1 text-xs text-destructive">
                      <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                      {VIOLATION_LABEL[x.code] ?? x.code}: {x.message}
                    </p>
                  ))}
                </li>
              );
            })}
          </ul>
          {(hasBlocking || plannedSections.some((s) => (plannedViolations.get(s.id)?.length ?? 0) > 0)) && (
            <p role="alert" className="rounded-xl bg-warning-subtle px-3 py-2 text-sm">
              Có lớp đang vi phạm luật đăng ký — các lớp này sẽ bị từ chối. Bạn vẫn có thể gửi để đăng ký các lớp còn lại.
            </p>
          )}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Xem lại</DialogClose>
            <Button onClick={submit} disabled={pending}>
              {pending ? "Đang đăng ký…" : "Gửi đăng ký"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- Xác nhận hủy ---------- */}
      <Dialog open={toCancel !== null} onOpenChange={(o) => !o && setToCancel(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Hủy đăng ký lớp {toCancel?.code}?</DialogTitle>
            <DialogDescription>
              Chỗ của bạn sẽ được trả lại cho sinh viên khác. Bạn có thể đăng ký lại nếu lớp còn chỗ và đợt còn mở.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Giữ lại</DialogClose>
            <Button variant="destructive" onClick={confirmCancel} disabled={pending}>
              {pending ? "Đang hủy…" : "Hủy đăng ký"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "h-9 rounded-full border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active ? "border-primary bg-primary-subtle text-primary" : "bg-surface text-muted-foreground hover:bg-surface-muted",
      )}
    >
      {children}
    </button>
  );
}
