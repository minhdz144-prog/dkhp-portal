import { ListOrdered } from "lucide-react";
import Link from "next/link";
import { bentoCell } from "@/components/features/shell/area-overview";
import { formatDateTimeVN } from "@/lib/datetime";
import { getPreferenceState, type PreferenceState } from "@/server/services/preference.service";

const HREF = "/sinh-vien/nguyen-vong";
const at = (iso: string) => formatDateTimeVN(new Date(iso));

/** Nội dung ngắn theo vòng đời đợt nguyện vọng — null = không có gì đáng nhắc (vd. đợt đã đóng mà SV không nộp). */
function summary(s: PreferenceState): { title: string; text: string; link: string } | null {
  const { period, wish, run, result } = s;
  if (run?.status === "applied" && result) {
    return { title: "Đã có kết quả nguyện vọng", text: `Bạn nhận ${result.received}/${result.wanted} học phần (lượt ${result.position}/${result.total}).`, link: "Xem kết quả →" };
  }
  if (run && wish) {
    if (run.status === "stopped") return { title: "Đợt nguyện vọng đã dừng ghi", text: "Phòng Đào tạo đã dừng ghi kết quả — xem các lớp đã ghi.", link: "Xem chi tiết →" };
    if (run.status === "applying" || run.status === "computed")
      return { title: "Đang ghi kết quả nguyện vọng", text: `Đã ghi ${run.progress.applied}/${run.progress.total} sinh viên.`, link: "Xem tiến độ →" };
    return { title: "Đã chốt danh sách nguyện vọng", text: `${run.participants} người tham gia — chờ phân bổ.`, link: "Xem chi tiết →" };
  }
  if (period.status === "open") {
    return wish
      ? { title: "Bạn đã nộp nguyện vọng", text: `${wish.courses.length} học phần · sửa được đến ${at(period.closeAt)}.`, link: "Xem / sửa nguyện vọng →" }
      : { title: "Đợt nguyện vọng đang mở", text: `Nộp trước ${at(period.closeAt)} để được xếp lớp bằng bốc thăm công bằng.`, link: "Nộp nguyện vọng →" };
  }
  if (period.status === "upcoming") return { title: "Sắp mở đợt nguyện vọng", text: `Mở lúc ${at(period.openAt)}.`, link: "Xem đợt →" };
  return wish ? { title: "Đã đóng nhận nguyện vọng", text: "Chờ Phòng Đào tạo chốt danh sách.", link: "Xem nguyện vọng →" } : null;
}

async function safeState(): Promise<PreferenceState | null> {
  try {
    return await getPreferenceState();
  } catch {
    return null; // ô phụ ở Tổng quan: máy chủ lỗi thì ẩn, không làm hỏng cả trang
  }
}

/** Ô "Đợt nguyện vọng" ở Tổng quan SV (khe `alert`, việc gấp lên đầu). Không có đợt cho mình → không hiện gì. */
export async function PreferencePeriodCard() {
  const s = await safeState();
  const info = s && summary(s);
  if (!info) return null;
  return (
    <section aria-labelledby="dot-nguyen-vong-card" className={bentoCell}>
      <h2 id="dot-nguyen-vong-card" className="flex items-center gap-2 text-base font-semibold">
        <ListOrdered className="size-5 text-primary" aria-hidden="true" /> {info.title}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{info.text}</p>
      <Link href={HREF} className="mt-2 inline-block text-sm font-medium text-primary underline-offset-4 hover:underline">
        {info.link}
      </Link>
    </section>
  );
}

/** Lời nhắc trên trang Đăng ký học phần khi có đợt nguyện vọng ĐANG MỞ cho SV (liên kết — không thêm nút chính). */
export function PreferenceReminder({ state }: { state: PreferenceState | null }) {
  if (!state || state.period.status !== "open") return null;
  return (
    <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-info/30 bg-info/10 p-4 text-sm">
      <ListOrdered className="size-5 shrink-0 text-info" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        Đang mở <span className="font-semibold">{state.period.name}</span> cho bạn (đến {at(state.period.closeAt)}).{" "}
        {state.wish ? "Bạn đã nộp nguyện vọng." : "Bạn chưa nộp nguyện vọng."}
      </span>
      <Link href={HREF} className="font-medium text-primary underline-offset-4 hover:underline">
        {state.wish ? "Xem nguyện vọng →" : "Nộp nguyện vọng →"}
      </Link>
    </div>
  );
}
