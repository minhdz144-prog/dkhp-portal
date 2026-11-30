"use client";

import { Check, CircleAlert, Hourglass, Lock, Plus, X } from "lucide-react";
import { SeatMeter } from "@/components/features/admin/class-section/seat-meter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { courseColorClass } from "@/lib/course-color";
import { cn } from "@/lib/utils";
import { dayLabel, formatWeeks, type RuleViolation, type RuleViolationCode } from "@/server/rules";
import type { BoardCourse, BoardSection } from "@/server/services/registration-board.service";

/** Nhãn ngắn của vi phạm (chip trên thẻ); câu đầy đủ nằm trong `title` / danh sách đã chọn. */
export const VIOLATION_LABEL: Partial<Record<RuleViolationCode, string>> = {
  PREREQUISITE_NOT_MET: "Thiếu tiên quyết",
  SCHEDULE_CONFLICT: "Trùng lịch",
  CREDIT_LIMIT_EXCEEDED: "Vượt tín chỉ",
  DUPLICATE_COURSE: "Đã có lớp khác",
  CLASS_FULL: "Hết chỗ",
  CLASS_NOT_AVAILABLE: "Lớp đã hủy",
};

/** Vi phạm SV không tự khắc phục được bằng cách đổi lựa chọn → khóa nút "Chọn". */
export const BLOCKING: RuleViolationCode[] = ["PREREQUISITE_NOT_MET", "CLASS_FULL", "CLASS_NOT_AVAILABLE", "DUPLICATE_COURSE"];

export type SectionView = BoardSection & { state: "enrolled" | "planned" | "available"; violations: RuleViolation[] };

export function OfferingCard({
  course,
  sections,
  prereqMet,
  onToggle,
  onCancel,
  canCancel,
  waitlist = {},
  onJoinWaitlist,
  onLeaveWaitlist,
  canWaitlist = false,
}: {
  course: BoardCourse;
  sections: SectionView[];
  /** courseId tiên quyết → đã đạt? */
  prereqMet: Record<string, boolean>;
  onToggle: (sectionId: string) => void;
  onCancel: (section: BoardSection) => void;
  canCancel: boolean;
  /** lớp SV đang chờ → vị trí (T5.05) */
  waitlist?: Record<string, { position: number; total: number }>;
  onJoinWaitlist?: (section: BoardSection) => void;
  onLeaveWaitlist?: (section: BoardSection) => void;
  /** đợt đang mở → được vào hàng chờ */
  canWaitlist?: boolean;
}) {
  return (
    <article className="relative overflow-hidden rounded-2xl border bg-surface shadow-xs transition-shadow hover:shadow-sm" aria-labelledby={`course-${course.id}`}>
      {/* v4: dải màu học phần bên trái (cùng màu ô TKB) — trang trí */}
      <span className={cn("absolute inset-y-0 left-0 w-1.5", courseColorClass(course.code))} aria-hidden="true" />
      <header className="flex flex-wrap items-start gap-3 border-b py-3.5 pr-4 pl-5">
        <div className="min-w-0 flex-1">
          <h3 id={`course-${course.id}`} className="text-base font-semibold sm:text-lg">
            <span className="font-mono text-sm text-muted-foreground">{course.code}</span> {course.name}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
            <Badge variant="secondary" className="tabular-nums">{course.credits} tín chỉ</Badge>
            {course.inPlan && <Badge variant="secondary">Kế hoạch học kỳ này</Badge>}
            {course.type === "tu-chon" && <Badge variant="outline">Tự chọn</Badge>}
            {course.bestScore !== null && course.bestScore >= 4 && <Badge variant="outline">Đã đạt · {course.bestScore} (học cải thiện)</Badge>}
            {course.bestScore !== null && course.bestScore < 4 && <Badge variant="warning">Học lại · lần trước {course.bestScore}</Badge>}
          </div>
          {course.prerequisites.length > 0 && (
            <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              Tiên quyết:
              {course.prerequisites.map((p) => (
                <span
                  key={p.courseId}
                  className={cn("inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 font-mono", prereqMet[p.courseId] ? "bg-success-subtle text-success" : "bg-danger-subtle text-destructive")}
                  title={`${p.code} ${p.name} — cần ≥ ${p.minScore}`}
                >
                  {prereqMet[p.courseId] ? <Check className="size-3" aria-hidden="true" /> : <X className="size-3" aria-hidden="true" />}
                  {p.code}
                  <span className="sr-only">{prereqMet[p.courseId] ? "đã đạt" : "chưa đạt"}</span>
                </span>
              ))}
            </p>
          )}
        </div>
      </header>

      <ul className="divide-y">
        {sections.map((s) => {
          const blocking = s.violations.filter((v) => BLOCKING.includes(v.code));
          const warnings = s.violations.filter((v) => !BLOCKING.includes(v.code));
          const myWait = waitlist[s.id];
          // Chỉ vướng "hết chỗ" (các luật khác đều đạt) → được vào danh sách chờ
          const onlyFull = blocking.length > 0 && blocking.every((v) => v.code === "CLASS_FULL");
          return (
            <li key={s.id} className={cn("grid gap-3 py-3 pr-4 pl-5 transition-colors sm:grid-cols-[1fr_7rem_auto] sm:items-center", s.state === "planned" && "bg-primary-subtle/60", s.state === "enrolled" && "bg-success-subtle/50")}>
              <div className="min-w-0 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold">{s.code}</span>
                  {s.state === "enrolled" && <Badge variant="success">Đã đăng ký</Badge>}
                  {s.state === "planned" && <Badge className="bg-primary text-primary-foreground">Đang chọn</Badge>}
                  {myWait && (
                    <Badge variant="info">
                      Đang chờ · vị trí {myWait.position}/{myWait.total}
                    </Badge>
                  )}
                  {!myWait && s.waitingCount > 0 && <span className="text-xs text-muted-foreground tabular-nums">{s.waitingCount} người chờ</span>}
                  {s.state !== "enrolled" &&
                    s.violations.map((v) => (
                      <Badge key={v.code} title={v.message} variant={BLOCKING.includes(v.code) ? "destructive" : "warning"}>
                        {VIOLATION_LABEL[v.code] ?? v.code}
                      </Badge>
                    ))}
                </p>
                <ul className="mt-1 space-y-0.5 text-muted-foreground">
                  {s.schedule.map((slot, i) => (
                    <li key={i} className="tabular-nums">
                      {dayLabel(slot.dayOfWeek)} · tiết {slot.startPeriod}–{slot.endPeriod}
                      {slot.room && ` · ${slot.room}`} · tuần {formatWeeks(slot.weeks)}
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">{s.lecturerName ?? "Chưa phân công giảng viên"}</p>
                {s.state !== "enrolled" && onlyFull && (myWait || canWaitlist) ? (
                  // Lớp chỉ vướng "hết chỗ" → gợi ý hàng chờ thay vì "chọn lớp khác" (tránh lời nhắn mâu thuẫn khi đang chờ)
                  <p className="mt-1 flex gap-1 text-xs text-info">
                    <Hourglass className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                    {myWait ? "Có người hủy là bạn được đăng ký tự động và nhận thông báo." : "Lớp đã đầy — vào hàng chờ để được đăng ký tự động khi có người hủy."}
                  </p>
                ) : s.state !== "enrolled" && (warnings[0] ?? blocking[0]) && (
                  <p className={cn("mt-1 flex gap-1 text-xs", blocking.length ? "text-destructive" : "text-warning")}>
                    <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                    {(blocking[0] ?? warnings[0]).message}
                  </p>
                )}
              </div>
              <SeatMeter enrolled={s.enrolledCount} capacity={s.capacity} />
              <div className="flex justify-end">
                {s.state === "enrolled" ? (
                  <Button variant="outline" size="sm" onClick={() => onCancel(s)} disabled={!canCancel} title={canCancel ? undefined : "Đã hết hạn hủy"}>
                    Hủy đăng ký
                  </Button>
                ) : s.state === "planned" ? (
                  // Gđ 15 (red team #20): "Chọn"/"Bỏ chọn" là 2 nút thay chỗ nhau (không phải 1 nút bật/tắt) → không aria-pressed; tên nói rõ lớp
                  <Button variant="outline" size="sm" onClick={() => onToggle(s.id)} aria-label={`Bỏ chọn lớp ${s.code}`}>
                    <X className="size-4" aria-hidden="true" /> Bỏ chọn
                  </Button>
                ) : myWait ? (
                  <Button variant="outline" size="sm" onClick={() => onLeaveWaitlist?.(s)} aria-label={`Rời danh sách chờ lớp ${s.code}`}>
                    <X className="size-4" aria-hidden="true" /> Rời hàng chờ
                  </Button>
                ) : onlyFull && canWaitlist && onJoinWaitlist ? (
                  <Button variant="outline" size="sm" onClick={() => onJoinWaitlist(s)} aria-label={`Vào danh sách chờ lớp ${s.code}`}>
                    <Hourglass className="size-4" aria-hidden="true" /> Vào hàng chờ
                  </Button>
                ) : (
                  // v3 (T7.03): "Chọn" là hành động PHỤ (secondary) — nút chính duy nhất của màn là "Đăng ký N lớp"
                  <Button variant="secondary" size="sm" data-guide="dang-ky.chon" onClick={() => onToggle(s.id)} disabled={blocking.length > 0} aria-label={`Chọn lớp ${s.code}`}>
                    {blocking.length > 0 ? <Lock className="size-4" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
                    Chọn
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </article>
  );
}
