import { CircleAlert, CircleCheck, CircleX } from "lucide-react";
import Link from "next/link";
import { formatDateTimeVN } from "@/lib/datetime";
import { dayLabel } from "@/server/rules";
import type { PreferencePeriod, PreferenceResult, PublicRun, SavedWish } from "@/server/services/preference.service";
import type { RegistrationBoard } from "@/server/services/registration-board.service";
import { ReceiptPanel } from "./receipt-panel";
import { randomnessText, scheduleText, tierLabel } from "./shared";

/** Các khối CHỈ ĐỌC của trang Nguyện vọng theo vòng đời (Server Component — hiện đủ khi tắt JavaScript). */

const at = (iso: string) => formatDateTimeVN(new Date(iso));

/** Thời gian, đối tượng, mã cam kết + 2 câu giải thích. */
export function PeriodFacts({ period }: { period: PreferencePeriod }) {
  return (
    <section aria-labelledby="dot-nguyen-vong" className="space-y-2 rounded-2xl border bg-surface p-4">
      <h2 id="dot-nguyen-vong" className="text-base font-semibold">
        {period.name}
      </h2>
      <p className="text-sm">
        Nhận nguyện vọng từ {at(period.openAt)} đến {at(period.closeAt)} · {period.targetCohorts.length ? `Khóa ${period.targetCohorts.join(", ")}` : "Mọi khóa"} ·
        tối đa {period.maxCourses} học phần ·{" "}
        {period.priority === "cohort" ? "ưu tiên khóa trên (khóa nhỏ bốc thăm trước)" : "cả đợt bốc thăm chung"}
      </p>
      <p className="text-sm">
        Mã cam kết{" "}
        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs" title={period.commitment}>
          {period.commitment.slice(0, 16)}…
        </code>
      </p>
      <p className="text-xs text-muted-foreground">
        Mã cam kết là “dấu niêm phong” của bí mật bốc thăm, công bố ngay khi tạo đợt — trước khi ai nộp nguyện vọng. Sau khi có kết
        quả, bí mật được công bố để bạn tự kiểm: nếu bí mật bị đổi, mã cam kết sẽ không khớp.
      </p>
    </section>
  );
}

const PREF_LABELS: [keyof SavedWish["prefs"], string][] = [
  ["avoidEarly", "tránh tiết 1–3"],
  ["avoidEvening", "tránh buổi tối"],
  ["compactDays", "gom vào ít ngày"],
  ["minimizeGaps", "hạn chế giờ trống"],
];

function prefsText(p: SavedWish["prefs"]): string {
  const parts = PREF_LABELS.filter(([k]) => p[k]).map(([, label]) => label);
  if (p.freeDay) parts.push(`muốn trống ${dayLabel(p.freeDay)}`);
  return parts.length ? parts.join(", ") : "không có";
}

/** Nguyện vọng đã nộp (chỉ đọc) + biên nhận. */
export function PreferenceSummary({ period, wish, board }: { period: PreferencePeriod; wish: SavedWish; board: RegistrationBoard }) {
  const course = new Map(board.courses.map((c) => [c.id, c]));
  const section = new Map(board.courses.flatMap((c) => c.sections.map((s) => [s.id, s.code] as const)));
  return (
    <section aria-labelledby="nv-da-nop" className="space-y-3">
      <h2 id="nv-da-nop" className="text-lg font-semibold">
        Nguyện vọng đã nộp
      </h2>
      <ol className="space-y-2">
        {wish.courses.map((w, i) => {
          const c = course.get(w.courseId);
          return (
            <li key={w.courseId} className="flex gap-3 rounded-2xl border bg-surface p-3 text-sm">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-subtle font-semibold text-primary">{i + 1}</span>
              <span className="min-w-0">
                <span className="font-medium">
                  <span className="font-mono text-xs">{c?.code ?? "?"}</span> {c?.name ?? "Học phần không còn mở"}
                </span>
                <span className="block text-xs text-muted-foreground">
                  Lớp chấp nhận: {w.sectionIds.length ? w.sectionIds.map((id) => section.get(id) ?? "?").join(", ") : "lớp nào cũng được"}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="text-sm text-muted-foreground">Sở thích lịch: {prefsText(wish.prefs)}.</p>
      <ReceiptPanel periodId={period.id} periodName={period.name} wish={wish} />
    </section>
  );
}

/** Đã chốt: danh sách, dấu vân tay, vòng số công cộng, biên nhận của bạn có trong danh sách không. */
export function FrozenStatus({ run }: { run: PublicRun }) {
  const r = run.randomness;
  return (
    <section aria-labelledby="da-chot" className="space-y-2 rounded-2xl border bg-surface p-4">
      <h2 id="da-chot" className="text-base font-semibold">
        Danh sách đã chốt
      </h2>
      <p className="text-sm">
        Chốt lúc {at(run.frozenAt)} · {run.participants} người tham gia · dấu vân tay{" "}
        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs" title={run.beacon ?? ""}>
          {(run.beacon ?? "").slice(0, 12)}…
        </code>
      </p>
      <p className="text-sm">
        Số ngẫu nhiên công cộng: {randomnessText(r, at)}
        {r.link && (
          <>
            {" "}
            ·{" "}
            <a href={r.link} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline-offset-4 hover:underline">
              xem trên trang drand
            </a>
          </>
        )}
      </p>
      <p className="flex items-center gap-1.5 text-sm font-medium">
        {run.included ? (
          <>
            <CircleCheck className="size-4 text-success" aria-hidden="true" /> Biên nhận của bạn có trong danh sách đã chốt
          </>
        ) : (
          <>
            <CircleX className="size-4 text-destructive" aria-hidden="true" /> Biên nhận của bạn KHÔNG có trong danh sách đã chốt
          </>
        )}
      </p>
      <p className="text-xs text-muted-foreground">
        Dấu vân tay = mã băm của mọi biên nhận đã chốt: danh sách không thể thêm/bớt ai mà không đổi dấu vân tay. Khóa bốc thăm trộn
        bí mật đã cam kết với số ngẫu nhiên công cộng ra SAU lúc chốt — không ai biết trước thứ tự.
      </p>
    </section>
  );
}

/** Chờ phân bổ / đang ghi — KHÔNG lộ kết quả từng người trước khi ghi xong. */
export function RunProgress({ run }: { run: PublicRun }) {
  const { applied, total } = run.progress;
  if (run.status === "applying" || run.status === "computed") {
    const pct = total ? Math.round((applied / total) * 100) : 0;
    return (
      <section aria-labelledby="dang-ghi" className="space-y-2 rounded-xl border border-info/30 bg-info/10 p-4">
        <h2 id="dang-ghi" className="text-base font-semibold">
          Phòng Đào tạo đang ghi kết quả ({applied}/{total} sinh viên)
        </h2>
        <div role="progressbar" aria-label="Tiến độ ghi kết quả" aria-valuemin={0} aria-valuemax={total} aria-valuenow={applied} className="h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-sm text-muted-foreground">Kết quả của từng người chỉ hiện khi ghi xong cho cả đợt.</p>
      </section>
    );
  }
  return (
    <p role="status" className="rounded-xl border border-info/30 bg-info/10 p-4 text-sm">
      Đang chờ Phòng Đào tạo phân bổ — cần đợi tới vòng số ngẫu nhiên công cộng đã định lúc chốt.
    </p>
  );
}

const APPLY_TEXT: Record<string, string> = {
  done: "Đã ghi vào đăng ký học phần",
  already: "Đã ghi vào đăng ký học phần",
  already_direct: "Bạn đã có lớp này từ trước",
  released: "Chưa ghi — Phòng Đào tạo đã dừng ghi",
  stopped: "Chưa ghi — Phòng Đào tạo đã dừng ghi",
};

/** Kết quả của SV: lượt, nhóm, từng học phần theo thứ tự nguyện vọng. */
export function PreferenceResultView({ result }: { result: PreferenceResult }) {
  return (
    <section aria-labelledby="ket-qua" className="space-y-3">
      <h2 id="ket-qua" className="text-lg font-semibold">
        Kết quả phân bổ
      </h2>
      <p className="text-base font-semibold">
        Lượt {result.position}/{result.total} · Nhóm ưu tiên: {tierLabel(result.tier)} · Nhận {result.received}/{result.wanted} học phần
      </p>
      <ol className="space-y-2">
        {result.courses.map((c) => (
          <li key={c.courseId} className="flex gap-3 rounded-2xl border bg-surface p-3 text-sm">
            {c.status === "received" ? (
              c.apply === "failed" ? (
                <CircleAlert className="mt-0.5 size-5 shrink-0 text-warning" aria-label="Được chia nhưng không ghi được" />
              ) : (
                <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-label="Được chia lớp" />
              )
            ) : (
              <CircleX className="mt-0.5 size-5 shrink-0 text-destructive" aria-label="Không được chia lớp" />
            )}
            <span className="min-w-0">
              <span className="font-medium">
                <span className="font-mono text-xs">{c.code}</span> {c.name} · {c.credits} tín chỉ
              </span>
              {c.status === "received" ? (
                <span className="block text-muted-foreground">
                  Lớp <span className="font-mono text-xs">{c.section.code}</span> · {scheduleText(c.section.schedule)} ·{" "}
                  {c.apply === "failed" ? `Không ghi được: ${c.applyMessage ?? ""}` : (APPLY_TEXT[c.apply ?? ""] ?? "Chưa ghi")}
                </span>
              ) : (
                <span className="block text-muted-foreground">
                  {c.message}
                  {c.seatsAtTurn.length > 0 && (
                    <span className="block text-xs">
                      Chỗ còn tại lượt của bạn: {c.seatsAtTurn.map((s) => `${s.code}: ${s.seats}`).join(" · ")}
                    </span>
                  )}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
      <p className="text-sm">
        <Link href="/sinh-vien/thoi-khoa-bieu" className="font-medium text-primary underline-offset-4 hover:underline">
          Xem thời khóa biểu →
        </Link>
      </p>
      {result.resultDigest && (
        <p className="text-xs text-muted-foreground">
          Mã kết quả{" "}
          <code className="font-mono" title={result.resultDigest}>
            {result.resultDigest.slice(0, 16)}…
          </code>{" "}
          · thuật toán {result.algorithm}
        </p>
      )}
    </section>
  );
}
