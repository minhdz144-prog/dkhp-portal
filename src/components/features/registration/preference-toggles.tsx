"use client";

import { dayLabel } from "@/server/rules";

/**
 * Sở thích lịch học — DÙNG CHUNG cho "Xếp lịch tự động" (T5.04) và bộ soạn nguyện vọng (Gđ 12): cùng 5 tiêu chí, cùng câu chữ,
 * cùng cách chấm (`timetable-score` / `score_timetable`) → SV thấy 1 khái niệm duy nhất.
 */
export type TogglePrefs = {
  avoidEarly: boolean;
  avoidEvening: boolean;
  compactDays: boolean;
  freeDay: number | null;
  minimizeGaps: boolean;
};

export function PreferenceToggles({
  value,
  onChange,
  legend = "Sở thích",
  disabled = false,
}: {
  value: TogglePrefs;
  onChange: (patch: Partial<TogglePrefs>) => void;
  legend?: string;
  disabled?: boolean;
}) {
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="mb-2 text-sm font-semibold">{legend}</legend>
      <Toggle checked={value.avoidEarly} onChange={(v) => onChange({ avoidEarly: v })} label="Tránh tiết 1–3 (7:00)" />
      <Toggle checked={value.avoidEvening} onChange={(v) => onChange({ avoidEvening: v })} label="Tránh buổi tối (tiết 13–16)" />
      <Toggle checked={value.compactDays} onChange={(v) => onChange({ compactDays: v })} label="Gom vào ít ngày nhất" />
      <Toggle checked={value.minimizeGaps} onChange={(v) => onChange({ minimizeGaps: v })} label="Hạn chế giờ trống giữa 2 buổi" />
      <label className="flex items-center gap-2 pt-1 text-sm">
        Muốn trống
        <select
          value={value.freeDay ?? ""}
          onChange={(e) => onChange({ freeDay: e.target.value ? Number(e.target.value) : null })}
          className="h-8 rounded-sm border border-input bg-surface px-2 text-sm"
          aria-label="Thứ muốn để trống"
        >
          <option value="">(không)</option>
          {[2, 3, 4, 5, 6, 7].map((d) => (
            <option key={d} value={d}>
              {dayLabel(d)}
            </option>
          ))}
        </select>
      </label>
    </fieldset>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
