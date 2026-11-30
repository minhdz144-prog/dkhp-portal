"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Kicker } from "@/components/brand/editorial";
import { RouteLine } from "@/components/features/route/route-line";
import { Button } from "@/components/ui/button";
import { termLabelOf } from "@/lib/academic";
import { delayIfFail, planGraduation, type PlanCourse } from "@/lib/graduation-plan";
import { layoutMetro, METRO } from "@/lib/metro-layout";
import type { StationState } from "@/lib/route";
import { cn } from "@/lib/utils";

export type MapCourse = PlanCourse & { name: string };

const STATUS_LABEL: Record<PlanCourse["status"], string> = {
  passed: "đã đạt",
  studying: "đang học",
  failed: "cần học lại",
  planned: "chưa học",
};

/**
 * BẢN ĐỒ TUYẾN CTĐT + LỘ TRÌNH TỐT NGHIỆP (T5.03).
 * - Sinh viên: ga đã đạt nằm ở học kỳ đề xuất; ga chưa đạt nằm ở học kỳ được XẾP bởi `planGraduation`
 *   → bản đồ là chính lộ trình tới tốt nghiệp; chuỗi găng tô đỏ cam; bấm ga → chi tiết + "nếu rớt/hoãn".
 * - Công khai: ga ở học kỳ đề xuất, tô chuỗi tiên quyết dài nhất (không có trạng thái cá nhân).
 * Thuật toán chạy ngay trên trình duyệt (~0,1 ms) — không cần gọi server khi mô phỏng.
 */
export function CurriculumMap({
  courses,
  currentIndex,
  maxCredits,
  totalCredits,
  cohort,
  mode,
}: {
  courses: MapCourse[];
  currentIndex: number | null;
  maxCredits: number;
  totalCredits: number;
  cohort: number | null;
  mode: "student" | "public";
}) {
  const byCode = useMemo(() => new Map(courses.map((c) => [c.code, c])), [courses]);
  const input = useMemo(
    () =>
      mode === "student"
        ? { courses, currentIndex, maxCredits, totalCredits }
        : // công khai: mọi môn "chưa học", không giới hạn tín chỉ → chỉ còn ràng buộc tiên quyết → chuỗi dài nhất
          {
            courses: courses.map((c) => ({ ...c, status: "planned" as const })),
            currentIndex: 1,
            maxCredits: Number.MAX_SAFE_INTEGER,
            totalCredits,
          },
    [courses, currentIndex, maxCredits, totalCredits, mode],
  );
  const plan = useMemo(() => planGraduation(input), [input]);
  const chain = plan.ok ? plan.criticalChain : [];

  const columnOf = (c: MapCourse) =>
    mode === "student" && plan.ok && plan.timing[c.code]
      ? plan.timing[c.code].scheduled
      : c.suggested;
  const lastCol = Math.max(8, ...courses.map(columnOf));
  const columns = Array.from({ length: lastCol }, (_, i) => i + 1);
  // bố cục rất nhẹ (vài chục ga) → tính mỗi lần render, không cần memo
  const layout = layoutMetro(
    courses.map((c) => ({ code: c.code, column: columnOf(c), prerequisites: c.prerequisites })),
    columns,
  );

  const [selected, setSelected] = useState<string | null>(chain[0] ?? courses[0]?.code ?? null);
  // Mở trang → cuộn bản đồ tới học kỳ hiện tại (phần tương lai là phần cần xem nhất)
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (mode === "student" && currentIndex && scroller.current)
      scroller.current.scrollLeft = Math.max(0, (currentIndex - 2) * METRO.colWidth);
  }, [mode, currentIndex]);
  const [whatIf, setWhatIf] = useState<{ code: string; delay: number | null } | null>(null);

  const label = (i: number) => (cohort ? termLabelOf(cohort, i) : `Học kỳ ${i}`);
  const inPlan = (code: string) => plan.ok && Boolean(plan.timing[code]);
  const optional = (c: MapCourse) =>
    mode === "student" && c.type === "tu-chon" && c.status !== "passed" && !inPlan(c.code);
  const critical = (code: string) => plan.ok && plan.timing[code]?.critical;
  // Cạnh găng: cả 2 đầu găng và môn sau học NGAY kỳ kế môn trước (không còn dư thời gian giữa 2 môn).
  // Công khai: dùng chuỗi dài nhất (mọi môn chưa học nên "găng" theo nghĩa khác).
  const chainEdge = (a: string, b: string) =>
    mode === "student" && plan.ok
      ? Boolean(plan.timing[a]?.critical && plan.timing[b]?.critical && plan.timing[b].earliest === plan.timing[a].earliest + 1)
      : chain.includes(a) && chain.indexOf(b) === chain.indexOf(a) + 1;
  const succs = (code: string) =>
    courses.filter((c) => c.prerequisites.includes(code)).map((c) => c.code);
  const sel = selected ? byCode.get(selected) : undefined;

  return (
    <div className="space-y-8">
      {/* ---- Tóm tắt lộ trình ---- */}
      {!plan.ok ? (
        <p
          role="alert"
          className="border-l-4 border-destructive bg-danger-subtle px-4 py-3 text-sm"
        >
          CTĐT có chu trình tiên quyết ({plan.cycle.join(" → ")}) — không tính được lộ trình. Vui
          lòng báo Phòng Đào tạo.
        </p>
      ) : mode === "student" ? (
        <div className="grid gap-6 border-y py-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
          <div className="space-y-2">
            <Kicker>Lộ trình tốt nghiệp</Kicker>
            <p className="text-2xl leading-tight font-semibold tracking-tight sm:text-3xl">
              {plan.termsLeft === 0 ? (
                "Đã hoàn thành chương trình"
              ) : (
                <>Dự kiến tốt nghiệp {label(plan.graduationIndex)}</>
              )}
            </p>
            {plan.termsLeft > 0 && (
              <p className="text-sm text-muted-foreground">
                Còn {plan.termsLeft} học kỳ · {plan.remainingCredits} tín chỉ · tối đa {maxCredits}{" "}
                TC/kỳ
                {plan.termsLeft > plan.lowerBound &&
                  ` · giới hạn tín chỉ kéo dài thêm ${plan.termsLeft - plan.lowerBound} kỳ so với chuỗi tiên quyết`}
              </p>
            )}
          </div>
          {chain.length > 0 && (
            <div className="text-sm md:text-right">
              <p className="text-xs text-muted-foreground">
                Chuỗi găng — trễ 1 môn là trễ tốt nghiệp
              </p>
              <p className="font-mono font-semibold text-line-2">{chain.join(" → ")}</p>
            </div>
          )}
        </div>
      ) : (
        chain.length > 1 && (
          <p className="border-y py-3 text-sm">
            Chuỗi tiên quyết dài nhất ({chain.length} học kỳ liên tiếp):{" "}
            <span className="font-mono font-semibold text-line-2">{chain.join(" → ")}</span>
          </p>
        )
      )}

      {/* ---- Bản đồ (toàn chiều ngang) ---- */}
      <figure className="min-w-0 space-y-3">
        <div ref={scroller} className="overflow-x-auto rounded-sm border bg-surface">
          <svg
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            width={layout.width}
            height={layout.height}
            className="block"
            role="group"
            aria-label="Bản đồ tuyến chương trình đào tạo — mỗi cột là một học kỳ, mỗi ga là một học phần"
          >
            {/* dải học kỳ hiện tại + nhãn cột */}
            {columns.map((col, i) => {
              const x = METRO.padX + i * METRO.colWidth;
              const isNow = mode === "student" && col === currentIndex;
              const isGrad =
                mode === "student" && plan.ok && col === plan.graduationIndex && plan.termsLeft > 0;
              return (
                <g key={col}>
                  {isNow && (
                    <rect
                      x={x - 14}
                      y={0}
                      width={METRO.colWidth - 8}
                      height={layout.height}
                      className="fill-primary-subtle"
                    />
                  )}
                  <text
                    x={x - 6}
                    y={22}
                    className={cn(
                      "fill-foreground text-[12px] font-semibold",
                      isNow && "fill-primary",
                    )}
                  >
                    HK{col}
                    {isNow ? " · hiện tại" : isGrad ? " · tốt nghiệp" : ""}
                  </text>
                  <text x={x - 6} y={38} className="fill-muted-foreground text-[10px]">
                    {cohort ? label(col).replace(/^HK\d /, "") : ""}
                  </text>
                </g>
              );
            })}
            {/* đường nối tiên quyết */}
            {layout.edges.map((e) => {
              const onChain = chainEdge(e.from, e.to);
              const done =
                mode === "student" &&
                byCode.get(e.from)?.status === "passed" &&
                byCode.get(e.to)?.status === "passed";
              return (
                <path
                  key={`${e.from}-${e.to}`}
                  d={e.path}
                  fill="none"
                  className={cn(
                    onChain ? "stroke-line-2" : done ? "stroke-line-1/60" : "stroke-rule",
                  )}
                  strokeWidth={onChain ? 3.5 : done ? 2 : 1.5}
                  strokeDasharray={!onChain && !done && mode === "student" ? "4 4" : undefined}
                />
              );
            })}
            {/* ga */}
            {courses.map((c) => {
              const p = layout.stations[c.code];
              if (!p) return null;
              const isSel = selected === c.code;
              const crit = critical(c.code);
              const opt = optional(c);
              const st = mode === "public" ? "planned" : c.status;
              return (
                <g
                  key={c.code}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSel}
                  aria-label={`${c.code} ${c.name}, ${c.credits} tín chỉ${mode === "student" ? `, ${STATUS_LABEL[c.status]}` : ""}${crit ? ", trên chuỗi găng" : ""}`}
                  onClick={() => {
                    setSelected(c.code);
                    setWhatIf(null);
                  }}
                  onFocus={() => {
                    setSelected(c.code);
                    setWhatIf(null);
                  }}
                  className={cn("cursor-pointer outline-none", opt && "opacity-45")}
                >
                  <rect
                    x={p.x - 12}
                    y={p.y - 12}
                    width={88}
                    height={38}
                    rx={6}
                    className={cn(
                      isSel ? "fill-surface-muted stroke-foreground" : "fill-transparent",
                    )}
                    strokeWidth={1}
                  />
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={st === "studying" ? 7.5 : 7}
                    strokeWidth={st === "passed" ? 0 : crit ? 3 : 2}
                    strokeDasharray={opt ? "2 2" : undefined}
                    className={cn(
                      st === "passed" && "fill-line-1",
                      st === "studying" && "fill-paper stroke-line-1",
                      st === "failed" && "fill-paper stroke-destructive",
                      st === "planned" &&
                        (crit ? "fill-paper stroke-line-2" : "fill-paper stroke-muted-foreground"),
                    )}
                  />
                  {st === "studying" && (
                    <circle cx={p.x} cy={p.y} r={2.5} className="fill-line-1" />
                  )}
                  <text
                    x={p.x - 6}
                    y={p.y + 21}
                    className={cn(
                      "font-mono text-[11px]",
                      crit ? "fill-line-2 font-bold" : "fill-foreground",
                      isSel && "font-bold",
                    )}
                  >
                    {c.code}
                    <tspan className="fill-muted-foreground font-sans text-[9px] font-normal">
                      {" "}
                      {c.credits}TC
                    </tspan>
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
        <figcaption className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
          {mode === "student" ? (
            <>
              <Legend dot="fill-line-1" label="Đã đạt" />
              <Legend dot="fill-paper stroke-line-1" label="Đang học" />
              <Legend dot="fill-paper stroke-destructive" label="Cần học lại" />
              <Legend dot="fill-paper stroke-muted-foreground" label="Chưa học (ở kỳ được xếp)" />
              <Legend dot="fill-paper stroke-line-2" label="Găng" />
            </>
          ) : (
            <span>
              Đường đỏ cam: chuỗi tiên quyết dài nhất. Bấm một ga để xem tiên quyết và môn được mở
              khóa.
            </span>
          )}
          <span className="sm:hidden">Vuốt ngang để xem hết bản đồ.</span>
        </figcaption>
      </figure>

      <div className="grid gap-8 lg:grid-cols-[22rem_minmax(0,1fr)]">
        {/* ---- Chi tiết ga đang chọn ---- */}
        <aside aria-live="polite" className="space-y-4">
          {sel ? (
            <>
              <div className="space-y-1">
                <Kicker>
                  {sel.code} · {sel.credits} tín chỉ{sel.type === "tu-chon" ? " · tự chọn" : ""}
                </Kicker>
                <h3 className="text-2xl leading-tight font-semibold">{sel.name}</h3>
                {mode === "student" && (
                  <p className="text-sm text-muted-foreground">
                    Trạng thái: {STATUS_LABEL[sel.status]}
                  </p>
                )}
              </div>
              <dl className="divide-y border-y text-sm">
                <Row term="Tiên quyết">
                  <CodeList codes={sel.prerequisites} onPick={setSelected} empty="Không có" />
                </Row>
                <Row term="Mở khóa">
                  <CodeList codes={succs(sel.code)} onPick={setSelected} empty="Không môn nào" />
                </Row>
                {mode === "student" && plan.ok && plan.timing[sel.code] && (
                  <>
                    <Row term="Xếp vào">{label(plan.timing[sel.code].scheduled)}</Row>
                    <Row term="Thời gian">
                      {plan.timing[sel.code].critical ? (
                        <span className="font-semibold text-line-2">Găng — không được trễ</span>
                      ) : (
                        `Có thể lùi ${plan.timing[sel.code].slack} học kỳ`
                      )}
                    </Row>
                  </>
                )}
              </dl>
              {mode === "student" && plan.ok && plan.timing[sel.code] && (
                <div className="space-y-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setWhatIf({ code: sel.code, delay: delayIfFail(input, sel.code) })
                    }
                  >
                    {sel.status === "studying" ? "Nếu rớt môn này?" : "Nếu học trễ 1 kỳ?"}
                  </Button>
                  {whatIf?.code === sel.code && (
                    <p
                      className={cn(
                        "text-sm",
                        whatIf.delay ? "font-semibold text-line-2" : "text-success",
                      )}
                    >
                      {whatIf.delay === null
                        ? "Không mô phỏng được."
                        : whatIf.delay === 0
                          ? "Không ảnh hưởng — vẫn tốt nghiệp đúng dự kiến."
                          : `Tốt nghiệp trễ ${whatIf.delay} học kỳ (${label(plan.graduationIndex + whatIf.delay)}).`}
                    </p>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Chọn một ga trên bản đồ.</p>
          )}
        </aside>

        {/* ---- Kế hoạch từng kỳ: tuyến dọc (đọc nhanh + thay thế bản đồ cho trình đọc màn hình) ---- */}
        {mode === "student" && plan.ok && plan.plan.length > 0 && (
          <section
            aria-labelledby="ke-hoach"
            className="space-y-4 lg:border-l lg:pl-8"
          >
            <h2 id="ke-hoach" className="border-b-2 border-foreground pb-2 text-xl font-semibold">
              Kế hoạch đề xuất từng học kỳ
            </h2>
            <RouteLine
              vertical
              line={2}
              label="Kế hoạch học tập tới tốt nghiệp"
              stations={plan.plan.map((t, i) => ({
                key: String(t.index),
                label: `${label(t.index)} — ${t.credits} tín chỉ`,
                detail: t.courses
                  .map((code) => `${code} ${byCode.get(code)?.name ?? ""}`)
                  .join(" · "),
                state: (i === 0 && t.index === currentIndex ? "current" : "next") as StationState,
              }))}
            />
            <p className="text-xs text-muted-foreground">
              Giả định: mọi học phần mở ở mọi học kỳ chính, không tính học kỳ hè, môn đang học coi
              như sẽ đạt. Kế hoạch chỉ để tham khảo — Phòng Đào tạo mở lớp theo thực tế.
            </p>
          </section>
        )}
      </div>
    </div>
  );
}

function Legend({ dot, label }: { dot: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg width="14" height="14" aria-hidden="true">
        <circle cx="7" cy="7" r="5" strokeWidth="2" className={dot} />
      </svg>
      {label}
    </span>
  );
}

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2 py-2">
      <dt className="text-muted-foreground">{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function CodeList({
  codes,
  onPick,
  empty,
}: {
  codes: string[];
  onPick: (c: string) => void;
  empty: string;
}) {
  if (codes.length === 0) return <span className="text-muted-foreground">{empty}</span>;
  return (
    <span className="flex flex-wrap gap-1.5">
      {codes.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onPick(c)}
          className="rounded-sm font-mono text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {c}
        </button>
      ))}
    </span>
  );
}
