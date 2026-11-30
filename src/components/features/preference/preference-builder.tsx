"use client";

import { ArrowDown, ArrowUp, Plus, Save, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useReducer, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { formatRemaining, useCountdown } from "@/components/features/registration/period-banner";
import { PreferenceToggles } from "@/components/features/registration/preference-toggles";
import { WeekTimetable } from "@/components/features/timetable/week-timetable";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { addBlockReason, builderReducer, initialBuilder, MAX_SECTIONS, NO_PREFS, toPayload } from "@/lib/preference/builder-model";
import { cn } from "@/lib/utils";
import { savePreferenceAction, withdrawPreferenceAction } from "@/server/actions/preference";
import { checkPrerequisites } from "@/server/rules";
import type { PreferencePeriod, SavedWish, SaveResult } from "@/server/services/preference.service";
import type { BoardCourse, RegistrationBoard } from "@/server/services/registration-board.service";
import { ReceiptPanel } from "./receipt-panel";
import { fold, scheduleText, toTimetableItems } from "./shared";

/**
 * BỘ SOẠN NGUYỆN VỌNG (Gđ 12) — danh sách học phần THEO THỨ TỰ ƯU TIÊN + lớp chấp nhận + sở thích lịch, 1 nút chính "Lưu".
 * Trạng thái soạn là reducer thuần (`builder-model.ts`, vitest); mọi luật (đợt mở, đối tượng, tiên quyết, lớp hợp lệ, giới hạn lưu)
 * máy chủ kiểm LẠI khi lưu. Lưu xong: biên nhận mới (nonce mới) + tải tệp + "nếu bạn bốc thăm lượt đầu".
 * Không tự làm mới định kỳ (khác bảng đăng ký): nguyện vọng không phụ thuộc chỗ còn từng giây. Không lưu gì ở trình duyệt.
 */
export function PreferenceBuilder({
  period,
  board,
  wish,
  serverNow,
}: {
  period: PreferencePeriod;
  board: RegistrationBoard;
  wish: SavedWish | null;
  serverNow: string;
}) {
  const router = useRouter();
  const [state, dispatch] = useReducer(builderReducer, undefined, () =>
    initialBuilder(wish?.courses ?? [], wish?.prefs ?? NO_PREFS, period.maxCourses),
  );
  const [saved, setSaved] = useState<SaveResult | null>(null);
  const [withdrawn, setWithdrawn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [onlyPlan, setOnlyPlan] = useState(() => board.courses.some((c) => c.inPlan));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const focusRef = useRef<string | null>(null);
  const remaining = useCountdown(period.closeAt, serverNow);

  const courseById = useMemo(() => new Map(board.courses.map((c) => [c.id, c])), [board.courses]);
  const scores = useMemo(() => new Map(Object.entries(board.prerequisiteScores)), [board.prerequisiteScores]);
  const enrolledCode = useMemo(() => {
    const ids = new Set(board.enrolledSectionIds);
    const out = new Map<string, string>();
    for (const c of board.courses) for (const s of c.sections) if (ids.has(s.id)) out.set(c.id, s.code);
    return out;
  }, [board]);
  const enrolledCredits = board.courses.filter((c) => enrolledCode.has(c.id)).reduce((n, c) => n + c.credits, 0);
  const wishCredits = state.courses.reduce((n, w) => n + (courseById.get(w.courseId)?.credits ?? 0), 0);
  const current = withdrawn ? null : (saved ?? wish);

  // Giữ focus trên nút vừa bấm khi mục đổi chỗ (React chuyển nút DOM → trình duyệt có thể bỏ focus)
  useEffect(() => {
    if (!focusRef.current) return;
    document.getElementById(focusRef.current)?.focus();
    focusRef.current = null;
  }, [state.courses]);

  const visible = useMemo(() => {
    const q = fold(query.trim());
    return board.courses.filter((c) => (!onlyPlan || c.inPlan) && (!q || fold(`${c.code} ${c.name}`).includes(q)));
  }, [board.courses, onlyPlan, query]);

  const blockReason = (c: BoardCourse): string | null => {
    if (!c.sections.some((s) => s.status === "open")) return "Học phần chưa có lớp mở.";
    const pre = checkPrerequisites(c.prerequisites, scores);
    return addBlockReason(state, {
      id: c.id,
      prerequisitesMet: pre.ok,
      prerequisiteText: pre.ok ? "" : pre.message,
      enrolledClassCode: enrolledCode.get(c.id) ?? null,
    });
  };

  const move = (type: "moveUp" | "moveDown", courseId: string) => {
    focusRef.current = `${type === "moveUp" ? "pref-up" : "pref-down"}-${courseId}`;
    dispatch({ type, courseId });
  };

  const save = () =>
    startTransition(async () => {
      setError(null);
      const payload = toPayload(state);
      const res = await savePreferenceAction(period.id, payload);
      if (!res.ok) {
        setError(res.code === "PREFERENCE_LIMIT" ? "Bạn đã lưu quá nhiều lần trong 1 giờ — thử lại sau." : res.error);
        return;
      }
      setSaved(res.data);
      setWithdrawn(false);
      dispatch({ type: "reset", courses: payload.courses, prefs: payload.prefs });
      toast.success(`Đã lưu nguyện vọng · biên nhận ${res.data.receipt.slice(0, 12)}`);
      router.refresh();
    });

  const withdraw = () =>
    startTransition(async () => {
      setError(null);
      const res = await withdrawPreferenceAction(period.id);
      setConfirmOpen(false);
      if (!res.ok && res.code !== "NOT_FOUND") {
        setError(res.error);
        return;
      }
      setSaved(null);
      setWithdrawn(true);
      dispatch({ type: "reset", courses: [], prefs: NO_PREFS });
      toast.success("Đã rút nguyện vọng.");
      router.refresh();
    });

  const preview = saved?.preview;

  return (
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
      {/* ---- Nguyện vọng của bạn (điện thoại: hiện TRƯỚC danh sách học phần) ---- */}
      <section aria-labelledby="nguyen-vong-cua-ban" className="min-w-0 space-y-4 lg:order-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="nguyen-vong-cua-ban" className="text-lg font-semibold">
            Nguyện vọng của bạn
          </h2>
          <p className="text-sm text-muted-foreground">
            {state.courses.length}/{period.maxCourses} học phần · {wishCredits} tín chỉ
          </p>
        </div>
        <noscript>
          <p className="rounded-lg border border-warning/40 bg-warning-subtle p-3 text-sm">
            Cần bật JavaScript để soạn hoặc sửa nguyện vọng. Nguyện vọng đã nộp (nếu có) vẫn hiện bên dưới.
          </p>
        </noscript>

        {state.courses.length === 0 ? (
          <p className="rounded-2xl border border-dashed bg-card p-6 text-center text-sm text-muted-foreground">
            Chưa có học phần nào. Bấm “Thêm” ở danh sách học phần mở — học phần thêm trước được ƯU TIÊN trước.
          </p>
        ) : (
          <ol className="space-y-3">
            {state.courses.map((w, i) => {
              const c = courseById.get(w.courseId);
              if (!c) return null;
              const open = c.sections.filter((s) => s.status === "open");
              const first = i === 0;
              const last = i === state.courses.length - 1;
              return (
                <li key={w.courseId} className="rounded-2xl border bg-surface p-3">
                  <div className="flex items-start gap-2">
                    <span className="mt-2 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-sm font-semibold text-primary">
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1 pt-1">
                      <p className="text-sm font-medium">
                        <span className="font-mono text-xs">{c.code}</span> {c.name}
                      </p>
                      <p className="text-xs text-muted-foreground">{c.credits} tín chỉ</p>
                    </div>
                    <div className="flex shrink-0">
                      <Button
                        id={`pref-up-${c.id}`}
                        type="button"
                        variant="ghost"
                        size="icon-lg"
                        aria-label={`Đưa ${c.code} lên`}
                        aria-disabled={first}
                        className={cn(first && "opacity-40")}
                        onClick={() => move("moveUp", c.id)}
                      >
                        <ArrowUp aria-hidden="true" />
                      </Button>
                      <Button
                        id={`pref-down-${c.id}`}
                        type="button"
                        variant="ghost"
                        size="icon-lg"
                        aria-label={`Đưa ${c.code} xuống`}
                        aria-disabled={last}
                        className={cn(last && "opacity-40")}
                        onClick={() => move("moveDown", c.id)}
                      >
                        <ArrowDown aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-lg"
                        aria-label={`Bỏ ${c.code} khỏi nguyện vọng`}
                        onClick={() => dispatch({ type: "remove", courseId: c.id })}
                      >
                        <X aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                  <fieldset className="mt-2 space-y-1.5 border-t pt-2">
                    <legend className="sr-only">Lớp chấp nhận của {c.code}</legend>
                    <p className="text-xs font-semibold" aria-hidden="true">
                      Lớp chấp nhận: {w.sectionIds.length === 0 ? "lớp nào cũng được" : `${w.sectionIds.length}/${MAX_SECTIONS} lớp đã chọn`}
                    </p>
                    {open.map((s) => {
                      const checked = w.sectionIds.includes(s.id);
                      const left = Math.max(0, s.capacity - s.enrolledCount);
                      return (
                        <label key={s.id} className="flex cursor-pointer items-start gap-2 text-sm">
                          <input
                            type="checkbox"
                            className="mt-1 size-4 accent-[var(--primary)]"
                            checked={checked}
                            disabled={!checked && w.sectionIds.length >= MAX_SECTIONS}
                            onChange={() => dispatch({ type: "toggleSection", courseId: c.id, sectionId: s.id })}
                          />
                          <span>
                            <span className="font-mono text-xs">{s.code}</span> · {scheduleText(s.schedule)}
                            <span className="block text-xs text-muted-foreground">
                              còn {left}/{s.capacity} chỗ{s.waitingCount ? ` · ${s.waitingCount} người đang chờ` : ""}
                              {s.lecturerName ? ` · ${s.lecturerName}` : ""}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                    <p className="text-xs text-muted-foreground">Không chọn lớp nào = lớp nào cũng được (hệ thống chọn lớp hợp lịch nhất).</p>
                  </fieldset>
                </li>
              );
            })}
          </ol>
        )}

        <div className="rounded-2xl border bg-surface p-4">
          <PreferenceToggles legend="Sở thích lịch học" value={state.prefs} onChange={(patch) => dispatch({ type: "setPrefs", prefs: patch })} />
        </div>

        <p className="text-xs text-muted-foreground">
          Tối đa {board.semester.maxCredits} tín chỉ/học kỳ
          {enrolledCredits ? `, bạn đã có ${enrolledCredits} tín chỉ đăng ký` : ""}. Vượt mức thì học phần ưu tiên THẤP sẽ không được nhận.
        </p>

        <div className="space-y-3 rounded-2xl border bg-surface p-4">
          <p className="text-sm">
            Đóng nhận nguyện vọng sau <span className="font-semibold tabular-nums">{formatRemaining(remaining)}</span>
          </p>
          {state.dirty && (
            <p role="status" className="text-sm font-medium text-warning">
              Bạn có thay đổi chưa lưu.
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={save} disabled={pending || state.courses.length === 0}>
              <Save aria-hidden="true" /> {pending ? "Đang lưu…" : "Lưu nguyện vọng"}
            </Button>
            {current && (
              <Button type="button" variant="outline" onClick={() => setConfirmOpen(true)} disabled={pending}>
                Rút nguyện vọng
              </Button>
            )}
          </div>
        </div>

        {current && <ReceiptPanel periodId={period.id} periodName={period.name} wish={current} />}

        {preview && (
          <section aria-labelledby="xem-truoc" className="space-y-3 rounded-2xl border bg-surface p-4">
            <h3 id="xem-truoc" className="text-sm font-semibold">
              Nếu bạn bốc thăm lượt đầu
            </h3>
            <p className="text-xs text-muted-foreground">
              Gói lớp tốt nhất theo nguyện vọng của bạn trên số chỗ còn HIỆN TẠI — chỉ để bạn hiểu nguyện vọng; kết quả thật tùy lượt
              bốc thăm và lựa chọn của những người đến lượt trước.
            </p>
            <WeekTimetable
              density="compact"
              emptyText="Không xếp được học phần nào."
              items={toTimetableItems(
                preview.picks.map((p) => ({
                  ...p,
                  courseCode: courseById.get(p.courseId)?.code ?? "?",
                  courseName: courseById.get(p.courseId)?.name ?? "",
                })),
              )}
            />
            {preview.unassigned.length > 0 && (
              <ul className="space-y-1 text-sm">
                {preview.unassigned.map((u) => (
                  <li key={u.courseId}>
                    <span className="font-mono text-xs">{courseById.get(u.courseId)?.code ?? "?"}</span>: {u.message}
                  </li>
                ))}
              </ul>
            )}
            {preview.truncated && (
              <p className="text-xs text-muted-foreground">Hệ thống chưa kịp thử hết mọi cách xếp lớp — kết quả thật có thể tốt hơn.</p>
            )}
          </section>
        )}
      </section>

      {/* ---- Học phần mở trong học kỳ ---- */}
      <section aria-labelledby="hoc-phan-mo" className="min-w-0 space-y-3 lg:order-1">
        <h2 id="hoc-phan-mo" className="text-lg font-semibold">
          Học phần mở trong học kỳ
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Lọc học phần" className="flex gap-1">
            <Button type="button" size="sm" variant={onlyPlan ? "secondary" : "ghost"} aria-pressed={onlyPlan} onClick={() => setOnlyPlan(true)}>
              Trong kế hoạch
            </Button>
            <Button type="button" size="sm" variant={onlyPlan ? "ghost" : "secondary"} aria-pressed={!onlyPlan} onClick={() => setOnlyPlan(false)}>
              Tất cả
            </Button>
          </div>
          <label className="relative min-w-48 flex-1">
            <span className="sr-only">Tìm mã hoặc tên học phần</span>
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm mã hoặc tên học phần" className="pl-8" />
          </label>
        </div>
        {visible.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">Không có học phần phù hợp.</p>
        ) : (
          <ul className="space-y-2">
            {visible.map((c) => {
              const reason = blockReason(c);
              const reasonId = `ly-do-${c.id}`;
              const openCount = c.sections.filter((s) => s.status === "open").length;
              return (
                <li key={c.id} className="flex items-start gap-3 rounded-2xl border bg-surface p-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      <span className="font-mono text-xs">{c.code}</span> {c.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {c.credits} tín chỉ · {openCount} lớp mở{c.type === "tu-chon" ? " · tự chọn" : ""}
                      {c.inPlan ? " · trong kế hoạch" : ""}
                    </p>
                    {reason && (
                      <p id={reasonId} className="mt-1 text-xs text-muted-foreground">
                        {reason}
                      </p>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={reason !== null}
                    aria-describedby={reason ? reasonId : undefined}
                    aria-label={`Thêm ${c.code} vào nguyện vọng`}
                    onClick={() => dispatch({ type: "add", courseId: c.id })}
                  >
                    <Plus aria-hidden="true" /> Thêm
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rút nguyện vọng?</DialogTitle>
            <DialogDescription>
              Nguyện vọng đã nộp ở đợt “{period.name}” sẽ bị xóa — bạn không tham gia bốc thăm nữa (vẫn nộp lại được khi đợt còn mở).
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Giữ nguyện vọng</DialogClose>
            <Button type="button" variant="destructive" onClick={withdraw} disabled={pending}>
              Rút nguyện vọng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
