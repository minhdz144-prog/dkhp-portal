"use client";

import { Wand2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Kicker } from "@/components/brand/editorial";
import { Button } from "@/components/ui/button";
import { courseColorClass } from "@/lib/course-color";
import { MAX_PERIOD_PER_DAY } from "@/lib/constants";
import { cn } from "@/lib/utils";
import {
  buildSchedules,
  DEFAULT_PREFERENCES,
  type SchedulePreferences,
  type Slot,
} from "@/server/rules";
import type { BoardCourse, BoardSection } from "@/server/services/registration-board.service";
import { PreferenceToggles } from "./preference-toggles";

/**
 * XẾP THỜI KHÓA BIỂU TỰ ĐỘNG (T5.04) — tab trong màn hình đăng ký.
 * SV chọn học phần + sở thích → `buildSchedules` (quay lui + nhánh-và-cận, chạy ngay trên trình duyệt) → 5 phương án tốt nhất
 * → "Áp dụng" đổ các lớp vào danh sách ĐANG CHỌN; SV gửi như bình thường và server kiểm tra lại mọi luật.
 */
export function AutoSchedule({
  courses,
  enrolledSections,
  enrolledCredits,
  maxCredits,
  onApply,
}: {
  courses: BoardCourse[];
  enrolledSections: BoardSection[];
  enrolledCredits: number;
  maxCredits: number;
  onApply: (sectionIds: string[]) => void;
}) {
  const candidates = useMemo(() => {
    const enrolledCourseIds = new Set(enrolledSections.map((s) => s.courseId));
    return courses.filter(
      (c) => !enrolledCourseIds.has(c.id) && c.sections.some((s) => s.status === "open"),
    );
  }, [courses, enrolledSections]);
  const [picked, setPicked] = useState<string[]>(() =>
    candidates.filter((c) => c.inPlan && c.type !== "tu-chon").map((c) => c.id),
  );
  const [prefs, setPrefs] = useState<SchedulePreferences>(DEFAULT_PREFERENCES);

  const selectedCourses = candidates.filter((c) => picked.includes(c.id));
  // Tính lại ngay khi đổi học phần / sở thích (vài ms — đã đo ở T5.04)
  const result = useMemo(
    () =>
      buildSchedules({
        courses: candidates
          .filter((c) => picked.includes(c.id))
          .map((c) => ({
            id: c.id,
            code: c.code,
            name: c.name,
            credits: c.credits,
            sections: c.sections
              .filter((s) => s.status === "open")
              .map((s) => ({
                id: s.id,
                code: s.code,
                schedule: s.schedule,
                full: s.enrolledCount >= s.capacity,
              })),
          })),
        fixed: enrolledSections.map((s) => ({ code: s.code, schedule: s.schedule })),
        fixedCredits: enrolledCredits,
        maxCredits,
        prefs,
      }),
    [candidates, picked, prefs, enrolledSections, enrolledCredits, maxCredits],
  );

  const sectionById = new Map(
    courses.flatMap((c) => c.sections.map((s) => [s.id, { s, c }] as const)),
  );
  const pickedCredits = selectedCourses.reduce((n, c) => n + c.credits, 0);
  const toggleCourse = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    // Container query (T8.01): chia 2 cột theo bề rộng CỦA KHỐI, không theo màn hình — 1280–1439px trang đăng ký đã chia
    // đôi (T7.03) nên khối chỉ còn ~560px → chia 2 cột theo `lg:` làm cột phương án ~1 chữ/dòng, lưới mini đè tiêu đề.
    <div className="@container">
    <div className="grid gap-8 @3xl:grid-cols-[18rem_minmax(0,1fr)]">
      {/* ---- Đầu vào ---- */}
      <div className="space-y-6">
        <div className="space-y-1">
          <Kicker>Xếp lịch tự động</Kicker>
          <p className="text-sm text-muted-foreground">
            Chọn học phần và sở thích — hệ thống thử mọi cách ghép lớp không trùng lịch và đưa ra 5
            phương án tốt nhất.
          </p>
        </div>

        <PreferenceToggles value={prefs} onChange={(patch) => setPrefs((p) => ({ ...p, ...patch }))} />

        <fieldset className="space-y-2 border-t pt-4">
          <legend className="mb-2 text-sm font-semibold">
            Học phần{" "}
            <span className="font-normal text-muted-foreground tabular-nums">
              ({pickedCredits} TC + {enrolledCredits} TC đã đăng ký)
            </span>
          </legend>
          {candidates.length === 0 && (
            <p className="text-sm text-muted-foreground">Không còn học phần nào để xếp.</p>
          )}
          {candidates
            .filter((c) => c.inPlan)
            .map((c) => (
              <CourseOption
                key={c.id}
                c={c}
                checked={picked.includes(c.id)}
                onToggle={toggleCourse}
              />
            ))}
          {candidates.some((c) => !c.inPlan) && (
            <details className="pt-1">
              <summary className="cursor-pointer text-sm text-primary">
                Học phần khác đang mở ({candidates.filter((c) => !c.inPlan).length}) — học lại, học
                vượt
              </summary>
              <div className="mt-2 space-y-2">
                {candidates
                  .filter((c) => !c.inPlan)
                  .map((c) => (
                    <CourseOption
                      key={c.id}
                      c={c}
                      checked={picked.includes(c.id)}
                      onToggle={toggleCourse}
                    />
                  ))}
              </div>
            </details>
          )}
        </fieldset>
      </div>

      {/* ---- Kết quả ---- */}
      <section
        aria-live="polite"
        aria-label="Phương án xếp lịch"
        className="space-y-4 @3xl:border-l @3xl:pl-8"
      >
        {selectedCourses.length === 0 ? (
          <p className="text-sm text-muted-foreground">Chọn ít nhất 1 học phần.</p>
        ) : result.problem ? (
          <Problem problem={result.problem} />
        ) : (
          <>
            <p className="text-xs text-muted-foreground tabular-nums">
              Đã thử {result.explored.toLocaleString("vi-VN")} trên{" "}
              {result.combinations.toLocaleString("vi-VN")} tổ hợp (phần còn lại bị cắt nhánh)
              {result.truncated &&
                " · dừng sớm vì quá nhiều tổ hợp — bỏ bớt học phần để tìm kỹ hơn"}
            </p>
            <ol className="divide-y border-y">
              {result.options.map((o, i) => (
                <li
                  key={o.picks.map((p) => p.sectionId).join()}
                  className="grid gap-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto]"
                >
                  <div className="space-y-2">
                    <h3 className="text-xl font-semibold">
                      Phương án {i + 1}
                      {i === 0 && (
                        <span className="ml-2 align-middle font-sans text-xs font-semibold tracking-wide text-coral-text uppercase">
                          tốt nhất
                        </span>
                      )}
                    </h3>
                    <p className="text-sm text-muted-foreground">{o.reasons.join(" · ")}</p>
                    <p className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs">
                      {o.picks.map((p) => (
                        <span key={p.sectionId}>{p.sectionCode}</span>
                      ))}
                    </p>
                    <Button
                      size="sm"
                      onClick={() => onApply(o.picks.map((p) => p.sectionId))}
                      aria-label={`Áp dụng phương án ${i + 1}`}
                    >
                      <Wand2 aria-hidden="true" /> Áp dụng
                    </Button>
                  </div>
                  <MiniWeek
                    fixed={enrolledSections.flatMap((s) => s.schedule)}
                    blocks={o.picks.flatMap((p) =>
                      sectionById
                        .get(p.sectionId)!
                        .s.schedule.map((slot) => ({ slot, code: p.courseCode })),
                    )}
                    label={`Lưới thời khóa biểu phương án ${i + 1}`}
                  />
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
    </div>
    </div>
  );
}

function CourseOption({
  c,
  checked,
  onToggle,
}: {
  c: BoardCourse;
  checked: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-1 size-4 accent-[var(--primary)]"
        checked={checked}
        onChange={() => onToggle(c.id)}
      />
      <span>
        <span className="font-mono text-xs">{c.code}</span> {c.name}
        <span className="block text-xs text-muted-foreground">
          {c.credits} TC · {c.sections.filter((s) => s.status === "open").length} lớp
          {c.type === "tu-chon" ? " · tự chọn" : ""}
        </span>
      </span>
    </label>
  );
}

function Problem({
  problem,
}: {
  problem: NonNullable<ReturnType<typeof buildSchedules>["problem"]>;
}) {
  const text =
    problem.kind === "credits"
      ? `Tổng ${problem.total} tín chỉ vượt mức tối đa ${problem.max} — bỏ bớt học phần.`
      : problem.kind === "no-section"
        ? `Không còn lớp phù hợp cho: ${problem.courses
            .map(
              (c) =>
                `${c.code} (${c.why === "full" ? "mọi lớp đã đầy" : c.why === "conflict-enrolled" ? "mọi lớp trùng lớp bạn đã đăng ký" : "chưa mở lớp"})`,
            )
            .join(", ")}.`
        : problem.pairs.length > 0
          ? `Không thể ghép: ${problem.pairs.map(([a, b]) => `${a} và ${b} luôn trùng lịch (mọi lớp của môn này trùng mọi lớp của môn kia)`).join("; ")}. Bỏ 1 trong 2 môn.`
          : "Không có cách ghép lớp nào không trùng lịch — thử bỏ bớt học phần.";
  return <p className="border-l-4 border-warning bg-warning-subtle px-4 py-3 text-sm">{text}</p>;
}

/** Lưới tuần thu nhỏ (Thứ 2–7 × 16 tiết): lớp đã đăng ký màu xám, lớp của phương án màu theo học phần. */
function MiniWeek({
  fixed,
  blocks,
  label,
}: {
  fixed: Slot[];
  blocks: { slot: Slot; code: string }[];
  label: string;
}) {
  const days = [2, 3, 4, 5, 6, 7];
  const cell = (slot: Slot) => ({
    gridColumn: slot.dayOfWeek - 1 + 1,
    gridRow: `${slot.startPeriod + 1} / ${slot.endPeriod + 2}`,
  });
  return (
    <div
      role="img"
      aria-label={label}
      className="grid w-44 gap-px self-start rounded-sm border bg-rule"
      style={{
        gridTemplateColumns: "repeat(6, 1fr)",
        gridTemplateRows: `14px repeat(${MAX_PERIOD_PER_DAY}, 5px)`,
      }}
    >
      {days.map((d, i) => (
        <span
          key={d}
          className="bg-surface text-center text-[9px] leading-[14px] text-muted-foreground"
          style={{ gridColumn: i + 1, gridRow: 1 }}
        >
          {d === 8 ? "CN" : `T${d}`}
        </span>
      ))}
      {/* nền ô trống */}
      <span
        className="bg-surface"
        style={{ gridColumn: "1 / -1", gridRow: `2 / ${MAX_PERIOD_PER_DAY + 2}` }}
      />
      {fixed
        .filter((s) => s.dayOfWeek <= 7)
        .map((s, i) => (
          <span key={`f${i}`} className="z-10 bg-muted-foreground/40" style={cell(s)} />
        ))}
      {blocks
        .filter((b) => b.slot.dayOfWeek <= 7)
        .map((b, i) => (
          <span
            key={`b${i}`}
            className={cn("z-10 border border-foreground/20", courseColorClass(b.code))}
            style={cell(b.slot)}
          />
        ))}
    </div>
  );
}
