import { ListOrdered } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { EmptyState } from "@/components/features/common/empty-state";
import { LotteryVerify } from "@/components/features/preference/lottery-verify";
import { PreferenceBuilder } from "@/components/features/preference/preference-builder";
import {
  FrozenStatus,
  PeriodFacts,
  PreferenceResultView,
  PreferenceSummary,
  RunProgress,
} from "@/components/features/preference/preference-status";
import { PageHeader } from "@/components/features/shell/page-header";
import { PageTransition } from "@/components/features/shell/page-transition";
import { requirePageUser } from "@/lib/auth-guard";
import { getPreferenceResult, getPreferenceState } from "@/server/services/preference.service";
import { getRegistrationBoard } from "@/server/services/registration-board.service";

export const metadata: Metadata = { title: "Nguyện vọng đăng ký" };

const DONE = new Set(["applied", "stopped"]);
const IN_PROGRESS = new Set(["frozen", "computing", "computed", "applying"]);

/**
 * ĐĂNG KÝ THEO NGUYỆN VỌNG (Gđ 12) — trang theo VÒNG ĐỜI đợt: chưa có đợt · sắp mở · đang mở (bộ soạn) · đã đóng chờ chốt ·
 * đã chốt · đang ghi (CHƯA có kết quả từng người) · đã xong (kết quả + tự kiểm 6 bước) · đã dừng.
 * Lớp/học phần đọc theo ĐÚNG học kỳ của đợt (`semesterId`), không theo "học kỳ hiện tại" lúc xem.
 */
export default async function PreferencePage() {
  const user = await requirePageUser("student"); // BẮT BUỘC dòng đầu (CLAUDE.md mục 5)
  await connection(); // trạng thái đợt + đếm ngược phụ thuộc giờ hiện tại
  const state = await getPreferenceState();

  if (!state) {
    return (
      <PageTransition>
        <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
          <PageHeader icon={ListOrdered} title="Nguyện vọng đăng ký" />
          <EmptyState
            icon={ListOrdered}
            title="Chưa có đợt nguyện vọng cho bạn"
            description="Ở đợt nguyện vọng, bạn xếp học phần theo thứ tự ưu tiên và chọn lớp chấp nhận; khi đợt đóng, hệ thống bốc thăm thứ tự công khai rồi lần lượt xếp cho từng người gói lớp tốt nhất còn chỗ. Phòng Đào tạo sẽ thông báo khi mở đợt."
          />
        </div>
      </PageTransition>
    );
  }

  const { period, wish, run, semester } = state;
  const [board, result] = await Promise.all([
    getRegistrationBoard(user, new Date(), semester.id),
    run && DONE.has(run.status) ? getPreferenceResult(period.id) : Promise.resolve(null),
  ]);
  const open = period.status === "open" && !run;

  return (
    <PageTransition>
      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6">
        <PageHeader icon={ListOrdered}
          title="Nguyện vọng đăng ký"
          description={`${semester.name} · xếp học phần theo thứ tự ưu tiên — bốc thăm công khai, ai cũng tự kiểm được`}
        />
        {!board ? (
          <EmptyState icon={ListOrdered} title="Không tải được danh sách lớp" description="Vui lòng tải lại trang sau ít phút." />
        ) : open ? (
          <>
            <PeriodFacts period={period} />
            <PreferenceBuilder period={period} board={board} wish={wish} serverNow={state.serverNow} />
          </>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
            <div className="min-w-0 space-y-6">
              {period.status === "upcoming" && (
                <p role="status" className="rounded-xl border border-info/30 bg-info/10 p-4 text-sm">
                  Đợt chưa mở — bạn sẽ nộp được nguyện vọng khi đợt mở.
                </p>
              )}
              {period.status === "closed" && !run && (
                <p role="status" className="rounded-2xl border bg-surface-muted p-4 text-sm">
                  Đã đóng nhận nguyện vọng — chờ Phòng Đào tạo chốt danh sách.
                </p>
              )}
              {run?.status === "stopped" && (
                <p role="status" className="rounded-xl border border-warning/40 bg-warning-subtle p-4 text-sm">
                  Phòng Đào tạo đã dừng ghi kết quả. Các lớp đã ghi (nếu có) vẫn giữ nguyên; học phần chưa ghi, bạn đăng ký ở đợt điều
                  chỉnh.
                </p>
              )}
              {run && IN_PROGRESS.has(run.status) && <RunProgress run={run} />}
              {result && <PreferenceResultView result={result} />}
              {run?.status === "applied" && result && <LotteryVerify periodId={period.id} />}
              {wish ? (
                <PreferenceSummary period={period} wish={wish} board={board} />
              ) : (
                period.status !== "upcoming" && (
                  <p className="text-sm text-muted-foreground">Bạn không nộp nguyện vọng ở đợt này.</p>
                )
              )}
            </div>
            <div className="min-w-0 space-y-6">
              {run && <FrozenStatus run={run} />}
              <PeriodFacts period={period} />
            </div>
          </div>
        )}
      </div>
    </PageTransition>
  );
}
